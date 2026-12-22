'use strict';
{
const $ = (s, r = document) => r.querySelector(s), $$ = (s, r = document) => [...r.querySelectorAll(s)];
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
const css = v => getComputedStyle(document.documentElement).getPropertyValue(v).trim();
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

// ---------- numbers and dates ----------
const none = '<span class="mute">n/a</span>';
const num = (v, d = 0) => v == null ? 'n/a' : v.toLocaleString('en-US', {minimumFractionDigits: d, maximumFractionDigits: d});
const price = v => num(v, 2);
const sign = (v, d = 1) => { const r = +v.toFixed(d) || 0; return (r > 0 ? '+' : r < 0 ? '−' : '') + Math.abs(r).toFixed(d) };
const pct = (v, d = 1) => { if (v == null) return none; const r = +v.toFixed(d); return `<span class="${r > 0 ? 'up' : r < 0 ? 'dn' : 'mute'}">${sign(v, d)}%</span>` };
const money = v => v == null ? 'n/a' : v >= 1e9 ? '$' + (v / 1e9).toFixed(1) + 'B' : '$' + num(Math.round(v / 1e6)) + 'M';
const at = s => new Date(s + 'T12:00');
const day = s => at(s).toLocaleDateString('en-GB', {day: 'numeric', month: 'short'});
const plural = (n, w) => `${num(n)} ${w}${n === 1 ? '' : 's'}`;

// ---------- data ----------
const AVGS = ['10 EMA', '21 EMA', '50 SMA', '200 SMA'];
const STYLE = {'10 EMA': ['--ma10', 1, 0, ''], '21 EMA': ['--ma21', 2, 0, ''], '50 SMA': ['--ma50', 2, 2, '6 4'], '200 SMA': ['--ma200', 2, 1, '2 3']};   // colour, width, chart line style, dashes
const LEVELS = Array.from({length: 92}, (_, i) => String.fromCharCode(35 + i)).filter(c => !'\\<&'.includes(c)).join('');
const rung = Object.fromEntries([...LEVELS].map((c, i) => [c, i]));
let P, S = new Map(), files = {}, seen = new Map();

async function json(url) { const r = await fetch(url, {cache: 'no-cache'}); if (!r.ok) throw Error(`${url}: ${r.status}`); return r.json() }
function take(page) {
  seen = new Map([...S].map(([t, s]) => [t, s.last])); P = page; S = new Map(); files = {};
  for (const r of P.stocks.rows) { const o = {kind: 'stock'}; P.stocks.cols.forEach((c, i) => o[c] = r[i]); S.set(o.t, o) }
  for (const [t, r] of Object.entries(P.sectors)) S.set(t, {...r, kind: 'fund', group: r.fund});
  for (const r of P.env.indexes) S.set(r.t, {t: r.t, name: r.name, last: r.last, day: r.day, from_high: r.from_high, kind: 'index', ...Object.fromEntries(r.avgs.map(a => [a.label, a.gap]))});
  for (const [t, d] of Object.entries(P.earnings)) if (S.has(t)) S.get(t).earnings = d;
}
// Two years of daily bars for one ticker, loaded when a chart needs them.
async function bars(t) {
  const i = P.charts.list.indexOf(t); if (i < 0) throw Error('No chart for ' + t);
  const f = Math.floor(i / P.charts.per_file), dates = P.charts.dates;
  const file = files[f] ??= json(`charts/${f}.json?v=${P.meta.built.replaceAll(':', '')}`).catch(e => { delete files[f]; throw e });
  const d = (await file)[t]; let c = 0;
  return d.c.map((x, j) => { c += x; return {time: dates[j + d.skip], open: (c + d.o[j]) / 100, high: (c + d.h[j]) / 100, low: (c + d.l[j]) / 100, close: c / 100, volume: d.v[j] * 1000} });
}
function average(d, kind, n) {
  const out = []; let e = null, sum = 0;
  d.forEach((b, i) => { if (kind === 'ema') e = e == null ? b.close : e + (b.close - e) * 2 / (n + 1); else { sum += b.close - (i >= n ? d[i - n].close : 0); e = sum / n } if (i >= n - 1) out.push({time: b.time, value: e}) });
  return out;
}

// ---------- small pieces ----------
const icon = p => `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="${p}"/></svg>`;
const flash = s => { const was = seen.get(s.t); return was && was !== s.last ? 'fl' : '' };
const chip = s => s ? `<span class="st ${s}${s === 'Leading' || s === 'Lagging' ? ' f' : ''}"><span>${s}</span></span>` : none;
const meter = flags => `<span class="meter" aria-hidden="true">${flags.map(f => `<i class="${f ? 'y' : ''}"></i>`).join('')}</span>`;
const dots = s => `<span class="dots">${AVGS.map(k => `<i class="${s[k] > 0 ? 'y' : ''}" title="${s[k] == null ? 'No' : sign(s[k]) + '% from the'} ${k}"></i>`).join('')}</span><span class="sr">Above ${AVGS.filter(k => s[k] > 0).join(', ') || 'none'}</span>`;
const tag = s => `<span class="tag ${{'Breaking out': 'hot', 'At buy point': 'warm'}[s] || ''}">${s}</span>`;
const buyGap = s => s.to_buy >= 0 ? `${s.to_buy.toFixed(1)}% away` : `${(-s.to_buy).toFixed(1)}% past`;
function mini(m) {
  if (!m) return '';
  const n = m.length / 4, w = 112, h = 34, step = w / n, y = c => 1.5 + (1 - rung[c] / (LEVELS.length - 1)) * (h - 3), p = {up: ['', ''], dn: ['', '']};
  for (let i = 0; i < n; i++) {
    const [o, hi, lo, c] = [m[i], m[i + n], m[i + 2 * n], m[i + 3 * n]]; if (c === ' ' || o === ' ') continue;
    const k = rung[c] >= rung[o] ? 'up' : 'dn', x = (i + .5) * step, a = Math.min(y(o), y(c)), b = Math.max(y(o), y(c), a + 1);
    p[k][0] += `M${x.toFixed(1)} ${y(hi).toFixed(1)}V${y(lo).toFixed(1)}`; p[k][1] += `M${(x - 1).toFixed(1)} ${a.toFixed(1)}h2V${b.toFixed(1)}h-2z`;
  }
  return `<svg class="mini" viewBox="0 0 ${w} ${h}" preserveAspectRatio="none" aria-hidden="true">` + Object.entries(p).map(([k, [a, b]]) => `<path d="${a}" stroke="var(--candle-${k})" stroke-width=".9" vector-effect="non-scaling-stroke"/><path d="${b}" fill="var(--candle-${k})"/>`).join('') + '</svg>';
}
function seg(el, names, now, pick) {
  el.innerHTML = names.map(n => `<button type="button" aria-pressed="${n === now}">${esc(n)}</button>`).join('');
  el.onclick = e => { const b = e.target.closest('button'); if (!b) return; $$('button', el).forEach(x => x.setAttribute('aria-pressed', x === b)); pick(b.textContent) };
}
const tip = $('#tip');
function showTip(e, s) {
  tip.textContent = s; tip.hidden = false; ($('#card').open ? $('#card') : document.body).append(tip);
  const w = tip.offsetWidth; tip.style.left = Math.max(4, e.clientX + 14 + w > innerWidth ? e.clientX - w - 14 : e.clientX + 14) + 'px'; tip.style.top = Math.max(4, e.clientY - tip.offsetHeight - 10) + 'px';
}
let toasting; function toast(s) { const t = $('#toast'); t.textContent = s; t.hidden = false; clearTimeout(toasting); toasting = setTimeout(() => t.hidden = true, 3200) }

// ---------- tables: `m` columns stay on a phone, `s` columns drop out on a small laptop ----------
const C = {
  rank: {h: '#', m: 1, cls: 'n rk', c: (s, i) => i + 1},
  name: {h: 'Name', k: 't', asc: 1, m: 1, cls: 'nm-c', c: s => `<button data-open="${esc(s.t)}"><b>${esc(s.t)}</b><span>${esc(s.name)}</span></button>${s.kind === 'fund' ? '' : `<small>${s.new ? 'New today. ' : ''}${esc(s.group)}</small>`}`},
  spark: {h: '40 days', m: 1, cls: '', c: s => mini(s.mini)},
  price: {h: 'Price', k: 'day', m: 1, cls: 'n', tip: 'Sorts by the change on the day', c: s => `<span class="${flash(s)}">${price(s.last)}</span><small>${pct(s.day)}</small>`},
  score: {h: 'Score', k: 'score', cls: 'n big', c: s => num(s.score)},
  rs: {h: 'RS rating', k: 'rs', cls: 'n', tip: '12-month strength against every stock scanned, 1 to 99', c: s => s.rs ?? none},
  m1: {h: '1 month', k: 'm1', cls: 'n', tip: 'Against SPY, in percentage points', c: s => pct(s.m1)}, m3: {h: '3 months', k: 'm3', cls: 'n', tip: 'Against SPY, in percentage points', c: s => pct(s.m3)},
  g1: {h: '1 month', k: 'g1', cls: 'n', c: s => pct(s.g1, 0)}, g3: {h: '3 months', k: 'g3', cls: 'n', c: s => pct(s.g3, 0)},
  state: {h: 'Against SPY', k: 'state', cls: '', v: s => ['Lagging', 'Improving', 'Weakening', 'Leading'].indexOf(s.state), c: s => chip(s.state)},
  adr: {h: 'ADR%', k: 'adr', cls: 'n md', tip: 'Average daily range over 20 days', c: s => s.adr == null ? none : s.adr.toFixed(1)},
  avgs: {h: '<span class="dots"><span>10</span><span>21</span><span>50</span><span>200</span></span>', label: 'Averages', k: 'avgs', cls: '', tip: 'Filled: above the 10 EMA, 21 EMA, 50 SMA or 200 SMA', v: s => AVGS.reduce((a, k) => a + (s[k] > 0), 0), c: dots},
  status: {h: 'Status', k: 'dist', asc: 1, cls: '', c: s => tag(s.status)},
  buy: {h: 'Buy point', k: 'to_buy', asc: 1, cls: 'n', tip: 'High of the tight range or base. Sorts by distance', c: s => s.buy == null ? none : `${price(s.buy)}<small>${buyGap(s)}</small>`},
};
const tables = {};
function table(id, cols, rows, opt = {}) {
  const old = tables[id]; tables[id] = {cols, rows, opt, sort: old?.sort, asc: old?.asc, limit: opt.limit && (opt.keep && old?.limit || opt.limit)}; drawTable(id);
}
function sorted(t) {
  if (!t.sort) return t.rows; const c = C[t.sort], v = c.v || (s => s[c.k]), dir = t.asc ? 1 : -1;
  return [...t.rows].sort((a, b) => { const x = v(a), y = v(b); return x == null ? (y == null ? 0 : 1) : y == null ? -1 : (x < y ? -1 : x > y ? 1 : 0) * dir });
}
function drawTable(id, move) {
  const t = tables[id], el = $('#' + id), before = move && !calm ? new Map($$('tr[data-t]', el).map(r => [r.dataset.t, r.offsetTop])) : null, all = sorted(t), rows = t.limit ? all.slice(0, t.limit) : all;
  if (!all.length) { el.innerHTML = `<p class="empty">${t.opt.empty || 'Nothing to show.'}</p>`; return }
  const cls = k => `${C[k].cls.replace(' big', '')}${C[k].m ? '' : ' xs'}`;
  el.innerHTML = `<div class="wrap"><table><thead><tr>${t.cols.map(k => { const c = C[k]; return `<th class="${cls(k)}"${t.sort === k ? ` aria-sort="${t.asc ? 'ascending' : 'descending'}"` : ''}>${c.k ? `<button data-sort="${k}"${c.tip ? ` title="${c.tip}"` : ''}>${c.h}${c.label ? `<span class="sr">${c.label}</span>` : ''}${t.sort === k ? '<i></i>' : ''}</button>` : c.h}</th>` }).join('')}</tr></thead><tbody>`
    + rows.map((s, i) => `<tr data-t="${esc(s.t)}">${t.cols.map(k => k === 'name' ? `<th scope="row" class="nm-c">${C[k].c(s)}</th>` : `<td class="${C[k].cls}${C[k].m ? '' : ' xs'}">${C[k].c(s, i)}</td>`).join('')}</tr>`).join('')
    + `</tbody></table></div><div class="more"><span>${all.length > rows.length ? `${rows.length} of ${num(all.length)}` : plural(all.length, all[0].kind === 'fund' ? 'sector' : 'stock')}</span><div>${all.length > rows.length ? '<button data-more>Show 25 more</button>' : ''}<button data-copy>Copy tickers</button></div></div>`;
  if (before) $$('tr[data-t]', el).forEach(r => { const by = (before.get(r.dataset.t) ?? r.offsetTop) - r.offsetTop; if (by) r.animate([{transform: `translateY(${by}px)`}, {transform: 'none'}], {duration: 420, easing: 'cubic-bezier(.2,.8,.2,1)'}) });
}

// ---------- drawn line charts ----------
const RANGES = {'3M': 63, '6M': 126, '1Y': 252, '2Y': 600};
function svg(el, w, h, body, label) { el.innerHTML = `<svg viewBox="0 0 ${w} ${h}" width="${w}" height="${h}" role="img" aria-label="${esc(label)}">${body}</svg>`; return el.firstChild }
const path = pts => pts.map((p, i) => (i ? 'L' : 'M') + p[0].toFixed(1) + ' ' + p[1].toFixed(1)).join('');
function hover(s, n, x, top, bottom, say, y) {
  const g = document.createElementNS(s.namespaceURI, 'g'); g.innerHTML = `<path stroke="#6a6a74"/>${y ? '<circle r="4.5" fill="#fff" stroke="#000" stroke-width="2"/>' : ''}`; g.style.display = 'none'; s.append(g);
  s.onpointermove = e => { const i = clamp(Math.round((e.clientX - s.getBoundingClientRect().left - x(0)) / (x(1) - x(0))), 0, n - 1); g.style.display = ''; g.firstChild.setAttribute('d', `M${x(i)} ${top}V${bottom}`); if (y) { g.lastChild.setAttribute('cx', x(i)); g.lastChild.setAttribute('cy', y(i)) } showTip(e, say(i)) };
  s.onpointerleave = () => { tip.hidden = true; g.style.display = 'none' };
}
function ticks(dates, x, y, w) { let g = ''; const n = dates.length, every = Math.ceil(n / Math.max(2, w / 130)); for (let i = n - 1 - Math.floor(every / 2); i >= 0; i -= every) if (x(i) > 26) g += `<text x="${x(i)}" y="${y}" text-anchor="middle">${day(dates[i])}</text>`; return g }
// End labels sit at the end of their line and are pushed apart when they would touch.
function labels(list, x, gap = 17) { list.sort((a, b) => a.y - b.y); for (let i = 1; i < list.length; i++) list[i].y = Math.max(list[i].y, list[i - 1].y + gap); return list.map(l => `<text x="${x}" y="${l.y + 5}"${l.strong ? ' style="fill:#fff;font-weight:600"' : ''}>${l.s}</text>`).join('') }

function shares(el, dates, series, label) {
  const n = dates.length, W = el.clientWidth, H = 210, L = 42, R = 98, T = 8, B = 26, x = i => L + i * (W - L - R) / (n - 1), y = v => T + (100 - v) / 100 * (H - T - B); let g = '';
  for (const v of [0, 50, 100]) g += `<path d="M${L} ${y(v)}H${W - R}" stroke="var(--line)"/><text x="${L - 8}" y="${y(v) + 5}" text-anchor="end">${v}%</text>`;
  g += ticks(dates, x, H - 5, W - L - R);
  for (const s of series) { const [c, , , dash] = STYLE[s.name]; g += `<path ${dash ? `class="fade" stroke-dasharray="${dash}"` : 'class="draw" pathLength="1"'} d="${path(s.v.map((v, i) => [x(i), y(v)]))}" stroke="var(${s.name === '21 EMA' ? '--ink' : c})" stroke-width="2" stroke-linejoin="round" fill="none"/>` }
  g += labels(series.map(s => ({y: y(s.v[n - 1]), s: `<tspan style="fill:#fff;font-weight:600">${Math.round(s.v[n - 1])}%</tspan> ${s.name}`})), W - R + 8);
  hover(svg(el, W, H, g, label), n, x, T, H - B, i => day(dates[i]) + series.map(s => `\n${Math.round(s.v[i])}%  above ${s.name}`).join(''));
}

// ---------- candle charts (TradingView Lightweight Charts) ----------
const LW = window.LightweightCharts, off = new Set();
function weekly(d) {
  const out = []; let key;
  for (const b of d) { const t = at(b.time); t.setDate(t.getDate() - (t.getDay() + 6) % 7); const k = t.toDateString(), w = out.at(-1);
    if (k !== key) { out.push({...b}); key = k } else { w.high = Math.max(w.high, b.high); w.low = Math.min(w.low, b.low); w.close = b.close; w.volume += b.volume } }
  return out;
}
class Candles {
  constructor(el, card) { this.el = el; this.card = card; this.range = '6M'; this.frame = 'Daily';
    el.addEventListener('click', e => { const b = e.target.closest('[data-line]'); if (!b) return; const k = b.dataset.line; off.has(k) ? off.delete(k) : off.add(k); const l = this.lines.find(q => q.name === k); l.s.applyOptions({visible: !off.has(k)}); this.say() }) }
  async show(t, buy) {
    this.t = t; this.buy = buy; let d, spy;
    try { [d, spy] = await Promise.all([bars(t), this.card ? bars('SPY') : null]) }
    catch { if (this.t === t) { this.drop(); this.el.innerHTML = '<p class="empty">This chart could not be loaded. Check your connection, then select it again.</p>' } return }
    if (this.t !== t) return; this.daily = d; this.spy = spy; this.draw();
  }
  drop() { this.chart?.remove(); this.chart = null; this.el.innerHTML = '' }
  draw() {
    if (!this.daily || !this.el.clientWidth) return; this.drop();
    const w = this.frame === 'Weekly', d = this.d = w ? weekly(this.daily) : this.daily, up = css('--candle-up'), dn = css('--candle-dn'), wheel = !!this.card;
    const read = this.read = document.createElement('div'), plot = document.createElement('div'); read.className = 'read'; plot.className = 'plot'; this.el.append(read, plot);
    const ch = this.chart = LW.createChart(plot, {autoSize: true, layout: {background: {color: '#000'}, attributionLogo: false, textColor: css('--mute'), fontSize: 12, fontFamily: 'Geist, system-ui, sans-serif', panes: {separatorColor: css('--line'), enableResize: false}},
      grid: {vertLines: {visible: false}, horzLines: {color: '#121214'}}, rightPriceScale: {borderVisible: false}, timeScale: {borderVisible: false, rightOffset: 4, minBarSpacing: 1},
      crosshair: {mode: 0, vertLine: {color: '#5c5c66', labelBackgroundColor: '#34343a'}, horzLine: {color: '#5c5c66', labelBackgroundColor: '#34343a'}}, handleScroll: {mouseWheel: wheel, vertTouchDrag: false}, handleScale: {mouseWheel: wheel}});
    const k = this.k = ch.addSeries(LW.CandlestickSeries, {upColor: up, wickUpColor: up, borderVisible: false, downColor: dn, wickDownColor: dn, priceLineVisible: false}); k.setData(d); k.priceScale().applyOptions({scaleMargins: {top: .06, bottom: .2}});
    if (d.some(b => b.volume)) { const v = ch.addSeries(LW.HistogramSeries, {priceScaleId: '', priceFormat: {type: 'volume'}, lastValueVisible: false, priceLineVisible: false}); v.priceScale().applyOptions({scaleMargins: {top: .86, bottom: 0}}); v.setData(d.map(b => ({time: b.time, value: b.volume, color: b.close >= b.open ? '#4a4a52' : '#2b2b30'}))) }
    const set = w ? [['10-week', 'sma', 10, ...STYLE['50 SMA']], ['40-week', 'sma', 40, ...STYLE['200 SMA']]] : P.meta.averages.map(a => [...a, ...STYLE[a[0]]]);
    this.lines = set.map(([name, kind, n, c, width, style, dash]) => { const data = average(d, kind, n), s = ch.addSeries(LW.LineSeries, {color: css(c), lineWidth: width, lineStyle: style, visible: !off.has(name), lastValueVisible: false, priceLineVisible: false, crosshairMarkerVisible: false, ...(kind === 'sma' && {autoscaleInfoProvider: () => null})}); s.setData(data); return {name, c, dash, width, s, last: data.at(-1)?.value} });
    if (this.buy) k.createPriceLine({price: this.buy, color: '#fff', lineWidth: 1, lineStyle: 3, axisLabelVisible: true, axisLabelColor: '#fff', axisLabelTextColor: '#000', title: 'Buy point'});
    if (this.spy) {
      const m = new Map((w ? weekly(this.spy) : this.spy).map(b => [b.time, b.close])), line = d.filter(b => m.has(b.time)), base = line.length && line[0].close / m.get(line[0].time);
      const r = ch.addSeries(LW.LineSeries, {color: css('--soft'), lineWidth: 2, priceLineVisible: false, lastValueVisible: false, title: '', priceFormat: {type: 'price', precision: 0, minMove: 1}}, 1); r.setData(line.map(b => ({time: b.time, value: b.close / m.get(b.time) / base * 100}))); ch.panes()[1].setHeight(86);
    }
    ch.subscribeCrosshairMove(p => this.say(p)); this.say(); this.zoom();
  }
  say(p) {
    const d = this.d, b = p?.time && p.seriesData.get(this.k) || d.at(-1), i = p?.time ? d.findIndex(z => z.time === p.time) : d.length - 1, prev = d[i - 1];
    this.read.innerHTML = `<span class="ohlc">${day(d[i < 0 ? d.length - 1 : i].time)}&ensp;<span style="color:#fff">${price(b.close)}</span> ${prev ? pct((b.close / prev.close - 1) * 100) : ''}&ensp;<span class="mute">${price(b.low)} to ${price(b.high)}</span></span>`
      + this.lines.map(l => { const v = p?.time ? p.seriesData.get(l.s)?.value : l.last; return `<button data-line="${l.name}" aria-pressed="${!off.has(l.name)}" title="Show or hide"><svg width="20" height="6"><path d="M0 3H20" stroke="var(${l.c})" stroke-width="${l.width}" stroke-dasharray="${l.dash}"/></svg>${l.name}${!this.card || v == null || off.has(l.name) ? '' : ' ' + price(v)}</button>` }).join('') + (this.spy ? '<span class="mute">Lower line: price ÷ SPY</span>' : '');
  }
  zoom() { const n = Math.min(this.d.length, Math.ceil(RANGES[this.range] / (this.frame === 'Weekly' ? 5 : 1))); this.chart?.timeScale().setVisibleLogicalRange({from: this.d.length - n, to: this.d.length + 3}) }
}

// ---------- home ----------
let index = '^GSPC', homeRange = '6M', homeKey;
seg($('#h-range'), ['3M', '6M', '1Y'], homeRange, r => { homeRange = r; homeChart(true) });
const counts = k => P.env.indexes.filter(i => i.avgs.find(a => a.label === k).above).length;
function verdict() { const all = P.env.indexes.length, full = P.env.indexes.filter(i => i.above === 4).length; return full === all ? 'Every index is above all four averages' : full ? `${full} of ${all} indexes ${full === 1 ? 'is' : 'are'} above all four averages` : 'No index is above all four averages' }
function spelled() { const w = ['none', 'one', 'two', 'three', 'four', 'all five'], [a, b, c, d] = AVGS.map(k => w[counts(k)]); return `${a[0].toUpperCase() + a.slice(1)} ${a === 'one' ? 'is' : 'are'} above the 10 EMA, ${b} above the 21 EMA, ${c === 'none' && d === 'none' ? 'and none above the 50 or 200 SMA' : `${c} above the 50 SMA and ${d} above the 200 SMA`}.` }
function home() {
  $('#h-verdict').textContent = verdict(); $('#h-why').textContent = spelled();
  $('#h-tiles').innerHTML = P.env.indexes.map(i => `<button data-ix="${esc(i.t)}" aria-pressed="${i.t === index}"><span class="nm">${esc(i.name)}</span><span class="vl">${num(i.last)}<small>${pct(i.day, 2)}</small></span>${meter(i.avgs.map(a => a.above))}<span class="sr">Above ${i.above} of 4 averages</span></button>`).join('');
  $('#h-swing').className = 'lines'; const top = P.lists.swing.slice(0, 5).map(r => ({...S.get(r.t), ...r}));
  $('#h-swing').innerHTML = top.length ? top.map(s => `<button data-open="${esc(s.t)}"><span class="nm"><b>${esc(s.t)}</b>${esc(s.name)}<small>${s.status}, ${buyGap(s)}</small></span>${mini(s.mini)}<span class="r" style="width:74px">${price(s.buy)}<small>buy point</small></span></button>`).join('') : '<p class="empty">No stock passes every rule today. That is common in a weak market.</p>';
  const rows = Object.values(P.sectors).filter(s => s.t.startsWith('XL')).sort((a, b) => b.m3 - a.m3), hi = Math.max(0, ...rows.map(s => s.m3)), lo = Math.min(0, ...rows.map(s => s.m3)), w = hi - lo || 1, z = -lo / w * 100;
  $('#h-sectors').innerHTML = rows.map(s => { const len = Math.abs(s.m3) / w * 100; return `<button data-open="${s.t}"><span class="nm">${esc(s.name)}</span><span class="ax" style="--z:${z}%"><i style="left:${s.m3 >= 0 ? z : z - len}%;width:${Math.max(.8, len)}%;background:var(--${s.m3 >= 0 ? 'pink' : 'purple'})"></i></span><span class="r">${pct(s.m3)}</span></button>` }).join('');
  homeKey = null;
}
async function homeChart(force) {
  const el = $('#h-chart'), key = [index, homeRange, el.clientWidth, P.meta.built].join(); if (key === homeKey && !force || !el.clientWidth) return; homeKey = key;
  const ix = S.get(index); $('#h-name').innerHTML = `${esc(ix.name)}`; let d; try { d = await bars(index) } catch { el.innerHTML = '<p class="empty">This chart could not be loaded. Reload the page to try again.</p>'; return } if (key !== homeKey) return;
  const n = RANGES[homeRange], cut = a => new Map(a.map(p => [p.time, p.value])), m50 = cut(average(d, 'sma', 50)), m200 = cut(average(d, 'sma', 200)), v = d.slice(-n), W = el.clientWidth, H = el.clientHeight, R = W < 560 ? 74 : 92, T = 12, B = 26;
  const vals = v.flatMap(b => [b.close, m50.get(b.time), m200.get(b.time)]).filter(q => q != null), lo = Math.min(...vals), hi = Math.max(...vals), x = i => i * (W - R) / (v.length - 1), y = q => T + (hi - q) / (hi - lo || 1) * (H - T - B - 8);
  const p = path(v.map((b, i) => [x(i), y(b.close)])), avg = (m, k) => `<path class="fade" d="${path(v.map((b, i) => [x(i), m.get(b.time)]).filter(q => q[1] != null).map(q => [q[0], y(q[1])]))}" stroke="var(${STYLE[k][0]})" stroke-dasharray="${STYLE[k][3]}" stroke-width="1.6" fill="none"/>`;
  const last = v.at(-1), g = `<defs><linearGradient id="fill" x1="0" x2="0" y1="0" y2="1"><stop offset="0" stop-color="#fff" stop-opacity=".2"/><stop offset="1" stop-color="#fff" stop-opacity="0"/></linearGradient></defs><path class="fade" d="${p}L${x(v.length - 1)} ${H - B}L0 ${H - B}z" fill="url(#fill)"/>${avg(m200, '200 SMA')}${avg(m50, '50 SMA')}<path class="draw" pathLength="1" d="${p}" stroke="#fff" stroke-width="2.2" stroke-linejoin="round" fill="none"/><circle class="fade" cx="${x(v.length - 1)}" cy="${y(last.close)}" r="4.5" fill="#fff"/>`
    + ticks(v.map(b => b.time), x, H - 4, W - R) + labels([{y: y(last.close), s: num(last.close), strong: 1}, {y: y(m50.get(last.time)), s: '50 SMA'}, {y: y(m200.get(last.time)), s: '200 SMA'}], W - R + 11);
  hover(svg(el, W, H, g, `${ix.name}, last ${v.length} trading days, with its 50 and 200-day averages`), v.length, x, T, H - B, i => `${day(v[i].time)}\n${price(v[i].close)}  ${i ? sign((v[i].close / v[i - 1].close - 1) * 100, 2) + '%' : ''}`, i => y(v[i].close));
}

// ---------- market environment ----------
let span = '60 days';
const indexChart = new Candles($('#m-chart'));
seg($('#m-range'), Object.keys(RANGES), '6M', r => { indexChart.range = r; indexChart.zoom() });
seg($('#m-span'), ['20 days', '60 days'], span, r => { span = r; breadth() });
function market() {
  const E = P.env; $('#m-verdict').textContent = verdict() + '.';
  $('#m-facts').innerHTML = [['Stocks above 50 SMA', Math.round(E.breadth['50 SMA'].at(-1)) + '%'], ['Distribution days', E.selling.map(s => s.days.length).join(' / ')], E.vix && ['VIX', E.vix.last.toFixed(1)]].filter(Boolean).map(([k, v]) => `<div><dt>${k}</dt><dd>${v}</dd></div>`).join('');
  $('#m-table').innerHTML = `<div class="wrap"><table><thead><tr><th>Index</th><th class="n">Last</th><th class="n xs">Day</th><th>Above all four?</th>${AVGS.map(k => `<th class="n xs">${k}</th>`).join('')}<th class="xs md">Averages above, ${E.dates.length} days</th></tr></thead><tbody>`
    + E.indexes.map(i => `<tr data-ix="${esc(i.t)}" aria-current="${i.t === index}"><td><button class="ix">${esc(i.name)}</button></td><td class="n">${num(i.last)}</td><td class="n xs">${pct(i.day, 2)}</td><td><span class="ans">${meter(i.avgs.map(a => a.above))}<b>${i.above === 4 ? 'Yes' : `No, ${i.above || 'none'} of 4`}</b></span></td>`
      + i.avgs.map(a => `<td class="n xs" title="${i.name} is ${a.above ? 'above' : 'below'} its ${a.label}, which is ${a.rising ? 'rising' : 'falling'}">${pct(a.gap)}<span class="dir" aria-label="${a.rising ? 'rising' : 'falling'}">${a.rising ? '↗' : '↘'}</span></td>`).join('')
      + `<td class="xs md"><span class="days" role="img" aria-label="Above all four on ${i.history.filter(n => n === 4).length} of ${i.history.length} days">${i.history.map((n, j) => `<i data-n="${n}" data-d="${E.dates[j]}"></i>`).join('')}</span></td></tr>`).join('') + '</tbody></table></div>';
  $('#m-selling').innerHTML = E.selling.map(s => { const r = s.rally, low = r.low && day(r.low), fell = r.fall && Math.abs(r.fall).toFixed(1);
    const story = {none: 'No 5% correction in the last 60 sessions, so no follow-through day is needed.', falling: `Down ${fell}% to the ${low} low, with no higher close since.`, attempt: `Day ${r.day} of a rally from the ${low} low, after a ${fell}% fall. No follow-through day yet.`,
      confirmed: `Follow-through day on ${r.date && day(r.date)}, up ${r.gain?.toFixed(1)}%.` + (r.lost ? ` It has since closed below that day's low, on ${day(r.lost)}, so the rally probably failed.` : ' Its low has held since.')}[r.state];
    return `<div class="sell"><div class="cap"><h2>${esc(s.name)}</h2><span><b class="big" style="color:#fff">${s.days.length}</b> distribution day${s.days.length === 1 ? '' : 's'}</span></div><div class="dist" role="img" aria-label="${s.days.length} distribution days in ${s.window.length} sessions">${s.window.map(d => `<i class="${s.days.includes(d) ? 'hit' : ''}" title="${day(d)}"></i>`).join('')}</div><p>${story}</p></div>` }).join('')
    + '<div class="sell"><p style="margin:0">A distribution day is a fall of 0.2% or more on higher volume than the day before. Five or six in 25 sessions is O’Neil’s warning that big funds are selling.</p></div>';
}
function breadth() {
  const n = parseInt(span), E = P.env, cut = a => a.slice(-n), pick = (o, ks) => ks.map(k => ({name: k, v: cut(o[k])}));
  $('#m-stocks').textContent = plural(P.meta.stocks, 'stock'); $('#m-sectors').textContent = plural(P.meta.sectors, 'sector');
  shares($('#m-b1'), cut(E.dates), pick(E.breadth, ['21 EMA', '50 SMA', '200 SMA']), 'Share of stocks above their averages'); shares($('#m-b2'), cut(E.dates), pick(E.sectors, ['21 EMA', '50 SMA']), 'Share of sectors above their averages');
}
function chooseIndex(t) {
  index = t; $$('#h-tiles [data-ix]').forEach(b => b.setAttribute('aria-pressed', b.dataset.ix === t)); $$('#m-table [data-ix]').forEach(r => r.setAttribute('aria-current', r.dataset.ix === t)); visible();
}

// ---------- lists ----------
const join = rows => rows.map(r => ({...S.get(r.t), ...r}));
const LISTS = {'Nasdaq-100': 'ndx', 'S&P 500': 'sp500'}; let list = 'Nasdaq-100';
let allGroups = false; $('#x-more').onclick = () => { allGroups = !allGroups; lists() };
const drawSeg = () => seg($('#l-index'), Object.keys(LISTS), list, n => { list = n; history.replaceState(null, '', '#' + (n === 'Nasdaq-100' ? 'nasdaq-100' : 'sp-500')); tops() });
function tops() { const rows = P.lists[LISTS[list]]; $('#l-title').textContent = `Top ${rows.length}, ${list}`; table('t-top', ['rank', 'name', 'spark', 'price', 'score', 'm1', 'm3', 'state', 'avgs'], join(rows)) }
function lists() {
  const R = P.meta.rules, L = P.lists.swing;
  $('#s-note').textContent = `Leaders in an uptrend, close to a buy point. ${P.meta.passed} of ${num(P.meta.stocks)} stocks passed every rule${P.meta.passed > L.length ? `, and these ${L.length} score highest` : ''}.` + (Object.keys(P.earnings).length ? '' : ' Yahoo gave no earnings dates, so check them before you enter.');
  table('t-swing', ['rank', 'name', 'spark', 'price', 'status', 'buy', 'score', 'rs', 'adr', 'state'], join(L), {empty: 'No stock passes every rule today. That is common in a weak market.'});
  $('#s-how').innerHTML = `<p>A stock must pass all of these:</p><ul><li>RS rating of ${R.MIN_RS} or more, and a 1, 3 or 6-month gain in the top ${100 - R.MIN_MOMENTUM}%</li><li>Above its 50 and 200 SMA, with the 50 rising and above the 200, and holding near or above the 21 EMA</li><li>Within ${R.MAX_FROM_HIGH}% of its 52-week high, and less than ${R.EXTENDED_ADR} average daily ranges (ADRs) above the 50 SMA</li><li>ADR of at least ${R.MIN_ADR}%, price of at least $${R.MIN_PRICE}, and ${money(R.MIN_DOLLAR_VOLUME)} traded a day</li><li>No more than ${R.MAX_TO_BUY} ADRs below its buy point</li></ul><p>The buy point is the high of the current tight range (5 to 15 days inside 2 ADRs). Without one, it is the high of the last 50 days, once that is at least 5 days old.</p><p>Score: strength 40 points, closeness to the buy point 20, tightness 20, quiet volume 10, industry group 10. It has not been tested for profit, so use the list to find charts, not as signals.</p>`;
  tops();
  $('#x-note').textContent = `${P.meta.sectors} sector ETFs, ranked by average 1 and 3-month performance against SPY.`; $('#x-top').textContent = `Top ${P.top_sectors.length}`;
  table('t-sectors', ['rank', 'name', 'spark', 'm1', 'm3', 'state'], P.top_sectors.map(t => S.get(t)));
  $('#x-emerging').innerHTML = P.emerging.map(t => S.get(t)).map(s => `<button data-open="${s.t}"><span class="nm"><b>${s.t}</b>${esc(s.name)}<small>${chip(s.state)}</small></span>${mini(s.mini)}<span class="r" style="width:74px">Rank ${s.rank}<small>was ${s.was}</small></span></button>`).join('') || '<p class="empty">No sector outside the top 10 is rising.</p>';
  $('#x-more').textContent = allGroups ? 'Show 5' : `Show ${P.groups.length}`; $('#x-groups').innerHTML = P.groups.slice(0, allGroups ? 99 : 5).map(g => `<button data-group="${esc(g.name)}"><span class="nm"><b style="font-weight:500">${esc(g.name)}</b><small>${esc(g.best.join(', '))}</small></span><span class="r" style="width:74px"><b class="big">${num(g.rs)}</b><small>${g.rank_was === g.rank ? 'same rank' : `was #${g.rank_was}`}</small></span></button>`).join('');
}

// ---------- scanner ----------
const SCANS = {
  all: ['All stocks', () => 'Every S&P 1500 and Nasdaq-100 stock, strongest first.'],
  breakout: ['Breakouts', R => `Closed above a tight range or base in the last 3 days on at least ${R.BREAKOUT_VOLUME}× average volume, and still above it.`],
  gap: ['Episodic pivots', R => `Gapped up ${R.GAP_PCT}% or more in the last 5 days on at least ${R.GAP_VOLUME}× average volume, and still above that day's low.`],
  momentum: ['Momentum', R => `Top ${100 - R.MOMENTUM_TOP}% by 1, 3 or 6-month gain, and above the 50 SMA.`],
  pullback: ['Pullbacks', R => `RS rating of ${R.MIN_RS} or more. Dipped to the 10 or 21 EMA today and closed above it.`],
  inside: ['Inside days', R => `RS rating of ${R.MIN_RS} or more, with today's whole range inside yesterday's, above the 21 EMA and 50 SMA.`],
  rsline: ['RS line highs', () => 'Price ÷ SPY is at a 52-week high before the price is, an early sign of strength.'],
};
let scan = 'all', group = '';
function scanner(keep) {
  const all = [...S.values()].filter(s => s.kind === 'stock'), has = k => k === 'all' ? all : all.filter(s => k in s.scans);
  $('#f-scans').innerHTML = Object.entries(SCANS).map(([k, [n]]) => `<button data-scan="${k}" aria-pressed="${k === scan}">${n}<small>${num(has(k).length)}</small></button>`).join('') + (group ? `<button data-ungroup aria-pressed="true" aria-label="Remove the ${esc(group)} filter">${esc(group)}<small>×</small></button>` : '');
  $('#f-note').textContent = SCANS[scan][1](P.meta.rules);
  const f = $('#f-sector'), was = f.value, names = [...new Set(all.map(s => s.sector).filter(Boolean))].sort(); f.innerHTML = '<option value="">All sectors</option>' + names.map(n => `<option>${esc(n)}</option>`).join(''); f.value = names.includes(was) ? was : '';
  const q = $('#f-q').value.trim().toLowerCase(), st = $('#f-state').value, rs = +$('#f-rs').value || 0, adr = +$('#f-adr').value || 0, max = +$('#f-max').value || Infinity;
  const rows = has(scan).filter(s => (!q || s.t.toLowerCase().startsWith(q) || s.name.toLowerCase().includes(q)) && (!group || s.group === group) && (!f.value || s.sector === f.value) && (!st || s.state === st) && (!rs || s.rs >= rs) && (!adr || s.adr >= adr) && s.last <= max).sort((a, b) => (b.rs ?? 0) - (a.rs ?? 0) || (b.mom ?? 0) - (a.mom ?? 0));
  table('t-scanner', ['name', 'spark', 'price', 'rs', 'g1', 'g3', 'adr', 'buy', 'state'], rows, {limit: 25, keep, empty: 'No stock matches. Loosen a filter or pick another scan.'});
}
$('#filters').oninput = () => scanner();
$('#f-clear').onclick = () => { $('#filters').reset(); group = ''; scanner() };
$('#f-scans').onclick = e => { const b = e.target.closest('button'); if (!b) return; if ('ungroup' in b.dataset) group = ''; else scan = b.dataset.scan; scanner() };

// ---------- the race against SPY ----------
const RACERS = {'Main sectors': ['sectors', () => Object.keys(P.sectors).filter(t => t.startsWith('XL'))], 'Industries': ['industries', () => Object.keys(P.sectors).filter(t => !t.startsWith('XL'))],
  'Top swing': ['swing stocks', () => P.lists.swing.map(r => r.t)], 'Nasdaq-100': ['Nasdaq-100 leaders', () => P.lists.ndx.map(r => r.t)], 'S&P 500': ['S&P 500 leaders', () => P.lists.sp500.map(r => r.t)]};
const STATES = {Leading: 'Ahead of SPY and pulling away', Weakening: 'Ahead of SPY but slipping back', Improving: 'Behind SPY but catching up', Lagging: 'Behind SPY and falling further back'};
const race = {who: 'Main sectors', t: 0, playing: false, ran: false, SECONDS: 10};
seg($('#r-group'), Object.keys(RACERS), race.who, g => { race.who = g; setRace(true) });
const PLAY = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 4.5v15l13-7.5z"/></svg>', PAUSE = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 4.5h4.5v15H6zM13.5 4.5H18v15h-4.5z"/></svg>';
function setRace(start) {
  const R = P.race, box = $('#r-race'); race.end = R.dates.length - 1; race.names = RACERS[race.who][1]().filter(t => R.paths[t]); box.className = 'race' + (race.names[0] in P.sectors ? ' funds' : '') + (race.names.length <= 11 ? ' tall' : ''); $('#r-day').max = race.end;
  race.rowH = race.names.length <= 11 ? 42 : race.names.length <= 15 ? 36 : race.names.length <= 20 ? 32 : 27;
  box.style.height = (race.names.length + 1) * race.rowH + 26 + 'px';
  const row = (t, name, spy) => `<${spy ? 'div' : 'button'} class="run${spy ? ' spy' : ''}" data-r="${esc(t)}" ${spy ? '' : `data-open="${esc(t)}"`} style="height:${race.rowH}px"><span class="nm"><b>${esc(t)}</b><span>${esc(name)}</span></span><span class="ln"><i class="br"></i><i class="hd"></i><span class="vl"></span></span><span class="sc"></span></${spy ? 'div' : 'button'}>`;
  box.innerHTML = '<div class="ends"><span></span><span></span></div><div class="lane0"></div>' + row('SPY', 'the market', 1) + race.names.map(t => row(t, S.get(t).name)).join('');
  race.rows = $$('.run', box).map(el => ({el, t: el.dataset.r, br: $('.br', el), hd: $('.hd', el), vl: $('.vl', el), sc: $('.sc', el), y: null, path: el.dataset.r === 'SPY' ? null : R.paths[el.dataset.r]}));
  const flat = race.names.flatMap(t => R.paths[t]); race.lo = Math.min(-1, ...flat); race.hi = Math.max(1, ...flat);
  $('#r-note').textContent = `Everyone starts level with SPY on ${day(R.dates[0])}. Right of the line is beating it, left is trailing it.`;
  race.playing = false; race.t = start && !calm ? 0 : race.end; race.frame = 0; paint(true); if (start && !calm) play(true);
}
const value = (p, t) => { const i = Math.floor(t), j = Math.min(race.end, i + 1); return p[i] + (p[j] - p[i]) * (t - i) };
function paint(jump, dt = 0) {
  const R = P.race, box = $('#r-race'), lane = $('.ln', box), W = lane.clientWidth, left = lane.offsetLeft, end = W < 300 ? 58 : 72, L = race.lo < -1 ? end : 14, x = v => L + (v - race.lo) / (race.hi - race.lo) * (W - L - end), x0 = x(0);
  for (const r of race.rows) { r.v = r.path ? value(r.path, race.t) : 0; r.go = r.path ? r.v - value(r.path, Math.max(0, race.t - R.change)) : 0 }
  const order = [...race.rows].sort((a, b) => b.v - a.v || (a.path ? 1 : -1)), tally = Object.fromEntries(Object.keys(STATES).map(k => [k, 0]));
  order.forEach((r, i) => {
    const goal = 26 + i * race.rowH; r.y = jump || r.y == null ? goal : r.y + (goal - r.y) * (1 - Math.exp(-dt * 12)); r.moving = Math.abs(goal - r.y) > .4;
    r.el.style.transform = `translateY(${r.y.toFixed(1)}px)`; r.hd.style.left = r.vl.style.left = '0';
    if (!r.path) { r.hd.style.transform = `translateX(${x0}px)`; r.vl.style.left = x0 + 12 + 'px'; r.vl.innerHTML = pct(value(R.spy, race.t)); return }
    const a = x(r.v), ahead = r.v >= 0, c = `var(--${ahead ? 'pink' : 'purple'})`; r.br.style.left = Math.min(a, x0) + 'px'; r.br.style.width = Math.abs(a - x0) + 'px'; r.br.style.background = `linear-gradient(${ahead ? 90 : 270}deg,transparent,${c})`;
    r.hd.style.transform = `translateX(${a}px)`; r.hd.style.background = c; r.vl.textContent = sign(r.v) + '%'; r.vl.style.cssText = ahead ? `left:${a + 13}px` : `left:auto;right:${W - a + 13}px`;
    const s = ahead ? r.go >= 0 ? 'Leading' : 'Weakening' : r.go >= 0 ? 'Improving' : 'Lagging'; tally[s]++; if (r.s !== s) { r.s = s; r.sc.innerHTML = chip(s) }
  });
  $('.lane0', box).style.left = left + x0 + 'px'; const [e1, e2] = $$('.ends span', box); e1.textContent = x0 > 130 ? '← Behind SPY' : ''; e1.style.right = $('.ends', box).clientWidth - x0 + 12 + 'px'; e2.textContent = 'Ahead of SPY →'; e2.style.left = x0 + 12 + 'px';
  const n = tally.Leading + tally.Weakening; $('#r-title').textContent = `${n || 'None'} of ${race.names.length} ${RACERS[race.who][0]} ${n === 1 ? 'is' : 'are'} ahead of SPY`;
  $('#r-states').innerHTML = Object.entries(STATES).map(([k, d]) => `<div><dt>${chip(k)}<span>${tally[k]}</span></dt><dd>${d}</dd></div>`).join('');
  $('#r-day').value = race.t; $('#r-day').style.setProperty('--at', race.t / race.end * 100 + '%'); $('#r-date').textContent = day(R.dates[Math.round(race.t)]);
  const b = $('#r-play'); if (b.dataset.on !== String(race.playing)) { b.dataset.on = race.playing; b.innerHTML = race.playing ? PAUSE : PLAY; b.setAttribute('aria-label', race.playing ? 'Pause' : 'Play') }
}
function run(now) {
  if ($('#v-leading').hidden) { race.playing = false; race.frame = 0; return }
  const dt = Math.min(.05, (now - (race.was || now)) / 1000); race.was = now;
  if (race.playing) { race.t = Math.min(race.end, race.t + dt * race.end / race.SECONDS); if (race.t >= race.end) race.playing = false }
  paint(false, dt); race.frame = race.playing || race.rows.some(r => r.moving) ? requestAnimationFrame(run) : 0;
}
const wake = () => { if (!race.frame) { race.was = 0; race.frame = requestAnimationFrame(run) } };
function play(on) { race.playing = on; if (on && race.t >= race.end) race.t = 0; wake() }
$('#r-play').onclick = () => play(!race.playing);
$('#r-day').oninput = e => { race.playing = false; race.t = +e.target.value; wake() };

// ---------- stock card ----------
let card = null, deck = [];
const cardChart = new Candles($('#c-chart'), true);
$('#c-prev').innerHTML = icon('M15 5l-7 7 7 7'); $('#c-next').innerHTML = icon('M9 5l7 7-7 7'); $('#c-close').innerHTML = icon('M6 6l12 12M18 6L6 18');
seg($('#c-frame'), ['Daily', 'Weekly'], 'Daily', f => { cardChart.frame = f; cardChart.draw() }); seg($('#c-range'), Object.keys(RANGES), '6M', r => { cardChart.range = r; cardChart.zoom() });
const ago = n => n ? `, ${plural(n, 'day')} ago` : ', today';
function openCard(t, list) {
  const s = S.get(t); if (!s) return; if (list) deck = list; card = t; const pick = P.lists.swing.find(r => r.t === t), stock = s.kind === 'stock', i = deck.indexOf(t), many = deck.length > 1 && i >= 0;
  $('#c-name').innerHTML = s.kind === 'index' ? esc(s.name) : `${esc(t)}<span>${esc(s.name)}</span>`; $('#c-sub').innerHTML = `${price(s.last)}&ensp;${pct(s.day, 2)}${many ? `&ensp;<span class="mute">${i + 1} of ${deck.length}<span class="xs">.</span><span class="xs"> Use the arrow keys to flip through.</span></span>` : ''}`;
  $('#c-prev').hidden = $('#c-next').hidden = !many;
  const names = {breakout: 'Breakout', gap: 'Episodic pivot', pullback: 'Pullback', inside: 'Inside day', rsline: 'RS line high', momentum: 'Momentum'};
  $('#c-tags').innerHTML = (pick ? tag(pick.status) : '') + (stock ? Object.entries(s.scans).map(([k, n]) => `<span class="tag">${names[k]}${['breakout', 'gap'].includes(k) ? ago(n) : ''}</span>`).join('') + (s.extended >= P.meta.rules.EXTENDED_ADR ? '<span class="tag">Extended</span>' : '') : '');
  const rows = s.state ? [['Against SPY', chip(s.state)]] : [];
  if (stock) rows.push(['Buy point', s.buy == null ? 'None yet' : price(s.buy)], ...(s.buy == null ? [] : [['Distance', buyGap(s)], ['Set by', s.buy_kind === 'range' ? `${s.buy_days}-day tight range` : `Base, ${s.buy_days} days`]]), ['RS rating', s.rs ?? 'n/a'], ['1 month', pct(s.g1, 0)], ['3 months', pct(s.g3, 0)], ['6 months', pct(s.g6, 0)], ['From 52-week high', pct(s.from_high)],
    ['ADR', s.adr == null ? 'n/a' : s.adr.toFixed(1) + '%'], ['5-day range', s.range5 == null ? 'n/a' : s.range5.toFixed(1) + ' ADR'], [P.meta.live ? 'Volume today, est.' : 'Volume today', s.volx == null ? 'n/a' : s.volx.toFixed(1) + '× average'], ['Traded a day', money(s.dollars)], ['Earnings', s.earnings ? day(s.earnings) : 'Not checked'], ...(s.group ? [['Group', `<button data-group="${esc(s.group)}">${esc(s.group)}</button>`]] : []));
  else rows.push(...AVGS.filter(k => s[k] != null).map(k => ['From ' + k, pct(s[k])]), ...(s.m1 == null ? [] : [['1 month vs SPY', pct(s.m1)], ['3 months vs SPY', pct(s.m3)]]));
  $('#c-stats').innerHTML = rows.map(([k, v]) => `<dt>${k}</dt><dd>${v}</dd>`).join('');
  $('#c-why').innerHTML = pick ? `<h3>Swing score ${Math.round(pick.score)}</h3><div class="why">${[['Strength', 'p_strength', 40], ['Near buy point', 'p_close', 20], ['Tightness', 'p_tight', 20], ['Quiet volume', 'p_volume', 10], ['Group', 'p_group', 10]].map(([l, k, m]) => `<span>${l}</span><i style="--w:${pick[k] / m * 100}%"></i><span>${Math.round(pick[k])}/${m}</span>`).join('')}</div>` : '';
  if (!$('#card').open) $('#card').showModal(); cardChart.show(t, s.buy); if (many) for (const n of [deck[i + 1], deck[i - 1]]) if (n) bars(n).catch(() => {});
}
const step = by => { const i = deck.indexOf(card); if (deck.length > 1) openCard(deck[(i + by + deck.length) % deck.length]) };
$('#c-prev').onclick = () => step(-1); $('#c-next').onclick = () => step(1); $('#c-close').onclick = () => $('#card').close();
$('#card').onclick = e => { if (e.target === e.currentTarget) e.target.close() };
$('#card').onclose = () => { tip.hidden = true; document.body.append(tip); card = null; cardChart.t = cardChart.daily = null; cardChart.drop() };

// ---------- search ----------
const find = $('#find'), found = $('#found'); let hits = [], on = 0;
function look() {
  const q = find.value.trim().toLowerCase(), all = P ? [...S.values()] : [], starts = s => s.t.toLowerCase().startsWith(q);
  hits = q ? [...all.filter(starts).sort((a, b) => a.t.length - b.t.length), ...all.filter(s => !starts(s) && s.name.toLowerCase().includes(q))].slice(0, 8) : []; on = 0;
  found.hidden = !q; find.setAttribute('aria-expanded', !!q); found.innerHTML = hits.map((s, i) => `<li role="option" id="hit-${i}" data-i="${i}" aria-selected="${!i}"><b>${s.kind === 'index' ? 'Index' : esc(s.t)}</b>${esc(s.name)}</li>`).join('') || '<li>No match in the S&amp;P 1500 or Nasdaq-100</li>'; find.setAttribute('aria-activedescendant', hits.length ? 'hit-0' : '');
}
const choose = i => { const s = hits[i]; if (!s) return; find.value = ''; look(); find.blur(); openCard(s.t, [s.t]) };
find.oninput = find.onfocus = look; find.onblur = () => setTimeout(() => { found.hidden = true }, 150);
find.onkeydown = e => { if (e.key === 'Enter') { e.preventDefault(); choose(on) } else if (e.key === 'Escape') { find.value = ''; look(); find.blur() } else if (/Arrow(Up|Down)/.test(e.key) && hits.length) { e.preventDefault(); on = (on + (e.key === 'ArrowDown' ? 1 : -1) + hits.length) % hits.length; $$('li', found).forEach((l, i) => l.setAttribute('aria-selected', i === on)); find.setAttribute('aria-activedescendant', 'hit-' + on) } };
found.onpointerdown = e => { const l = e.target.closest('li[data-i]'); if (l) { e.preventDefault(); choose(+l.dataset.i) } };

// ---------- pages, on the right ----------
const PAGES = [['home', 'Home', 'M4 10.5L12 4l8 6.5V20h-5.5v-5.5h-5V20H4z'], ['market', 'Market', 'M3 12.5h4L10 5l4 14 3-6.5h4'], ['swing', 'Swing stocks', 'M12 4a8 8 0 1 0 8 8M12 8a4 4 0 1 0 4 4M12 12l8-8M16.5 4.2V7.5H20', 'Swing'], ['leading', 'Leading & lagging', 'M4 7h11M4 12h16M4 17h7M17 4.5L19.5 7 17 9.5', 'Race'],
  ['sectors', 'Sectors', 'M4 4h6.5v6.5H4zM13.5 4H20v6.5h-6.5zM4 13.5h6.5V20H4zM13.5 13.5H20V20h-6.5z'], ['top', 'Top 15', 'M5 20v-7M12 20V4M19 20v-11'], ['scanner', 'Scanner', 'M4 5h16l-6.2 7.5V19l-3.6-2v-4.5z']];
const OLD = {'breadth-history': 'market', indexes: 'market', 'sector-ranking': 'sectors', rotation: 'leading', watchlist: 'home'};
$('#nav').innerHTML = '<span id="glide"></span>' + PAGES.map(([id, name, d, brief]) => `<a href="#${id === 'top' ? 'nasdaq-100' : id}" data-page="${id}">${icon(d)}<span class="long">${name}</span></a>`).join('');
const brief = matchMedia('(max-width:1180px)'), relabel = () => PAGES.forEach(([id, name, , b]) => $(`[data-page="${id}"] span`).textContent = brief.matches && b || name) || ($('#find').placeholder = brief.matches && innerWidth > 680 ? 'Search' : 'Search stocks'); relabel(); brief.onchange = () => { relabel(); glide() };
let page = -1;
const glide = () => { const a = $('#nav [aria-current]'); if (a) $('#glide').style.transform = `translateY(${a.offsetTop}px)` };
function route() {
  let h = location.hash.slice(1); h = OLD[h] || h; if (h === 'nasdaq-100' || h === 'sp-500') { const n = h === 'sp-500' ? 'S&P 500' : 'Nasdaq-100'; if (n !== list) { list = n; if (P) tops() } drawSeg(); h = 'top' }
  const i = Math.max(0, PAGES.findIndex(p => p[0] === h)), changed = i !== page; document.documentElement.style.setProperty('--from', i < page ? '-14px' : '14px'); page = i;
  PAGES.forEach(([id], j) => { $('#v-' + id).hidden = i !== j; const a = $(`[data-page="${id}"]`); i === j ? a.setAttribute('aria-current', 'page') : a.removeAttribute('aria-current') }); glide(); if (changed) scrollTo(0, 0); if (P) visible();
}
const go = i => { if (i >= 0 && i < PAGES.length && i !== page) location.hash = $(`[data-page="${PAGES[i][0]}"]`).hash };
addEventListener('hashchange', route);
// Scrolling over the menu steps through the pages.
let rolled = 0; $('#rail').addEventListener('wheel', e => { if (e.target.closest('#found') || Math.abs(e.deltaY) < 8) return; e.preventDefault(); const now = Date.now(); if (now - rolled < 320) return; rolled = now; go(page + Math.sign(e.deltaY)) }, {passive: false});
// Charts are drawn when their page is showing, because they need its real width.
function visible() {
  const id = PAGES[page][0]; if (id === 'home') homeChart(); if (id === 'market') { $('#m-name').textContent = S.get(index).name; if (indexChart.t !== index || indexChart.built !== P.meta.built) { indexChart.built = P.meta.built; indexChart.show(index) } breadth() }
  if (id === 'leading') { if (!race.ran || race.built !== P.meta.built) { const first = !race.ran; race.ran = true; race.built = P.meta.built; setRace(first) } else { paint(true); wake() } }
}

// ---------- clicks and keys anywhere ----------
document.addEventListener('click', async e => {
  const b = e.target.closest('button,a,[data-ix],tr[data-t]'); if (!b) return; const box = b.closest('[id^="t-"]'), t = box && tables[box.id];
  if (b.dataset.ix || b.closest('[data-ix]')) return chooseIndex(b.closest('[data-ix]').dataset.ix);
  if (b.dataset.group) { if ($('#card').open) $('#card').close(); $('#filters').reset(); group = b.dataset.group; scan = 'all'; scanner(); return go(6) }
  if (b.dataset.sort) { const k = b.dataset.sort; if (t.sort === k) t.asc = !t.asc; else { t.sort = k; t.asc = !!C[k].asc } return drawTable(box.id, true) }
  if ('more' in b.dataset) { t.limit += 25; return drawTable(box.id) }
  if ('copy' in b.dataset) { const l = sorted(t).slice(0, t.limit || 999).map(s => s.t); try { await navigator.clipboard.writeText(l.join(',')); toast(`Copied ${plural(l.length, 'ticker')}, ready to paste into TradingView`) } catch { toast('This browser blocked copying') } return }
  const open = b.dataset.open || b.closest('tr')?.dataset.t; if (!open || b.tagName === 'A') return;
  openCard(open, t ? sorted(t).map(s => s.t) : b.closest('.race') ? [...race.rows].filter(r => r.path).sort((a, c) => c.v - a.v).map(r => r.t) : $$('[data-open]', b.parentElement).map(x => x.dataset.open));
});
document.addEventListener('pointerover', e => { const i = e.target.closest?.('.days i'); if (i) showTip(e, `${day(i.dataset.d)}\nAbove ${i.dataset.n} of 4`); else if (!e.target.closest?.('svg')) tip.hidden = true });
addEventListener('keydown', e => {
  if (/INPUT|SELECT|TEXTAREA/.test(e.target.tagName) && e.target.type !== 'range' || e.metaKey || e.ctrlKey || e.altKey) return;
  if ($('#card').open) { if (e.key === 'ArrowRight') step(1); else if (e.key === 'ArrowLeft') step(-1); else return; e.preventDefault() }
  else if (e.key === '/') { e.preventDefault(); find.focus() } else if (e.key === ' ' && page === 3 && e.target.tagName !== 'BUTTON') { e.preventDefault(); play(!race.playing) }
});

// ---------- start, and pick up new prices without a reload ----------
function render(fresh) {
  const M = P.meta, built = new Date(M.built), clock = built.toLocaleTimeString([], {hour: '2-digit', minute: '2-digit'}), today = built.toDateString() === new Date().toDateString();
  $('#stamp').innerHTML = M.live ? `<span class="live"></span>Market open.<br> Updated ${clock}` : `${day(M.through)} close.<br> Updated ${today ? clock : day(M.built.slice(0, 10))}`;
  home(); market(); lists(); scanner(fresh); drawSeg();
  $('#foot').innerHTML = `<p>${num(M.stocks)} of ${num(M.wanted)} stocks loaded. Prices from Yahoo Finance, adjusted for splits but not dividends, and may be delayed. Index members from Wikipedia. For research only, not advice.</p><p>Charts by <a href="https://www.tradingview.com/">TradingView</a> Lightweight Charts™, Copyright © 2026 TradingView, Inc.</p>`;
  visible(); if (card) openCard(card);
}
async function load(fresh) { take(await json('data.json')); render(fresh) }
async function check() { if (document.hidden || !P) return; try { const v = await json('version.json'); if (v.built !== P.meta.built) { await load(true); toast('Prices updated') } } catch { /* offline: try again next time */ } }
route();
load().catch(e => { console.error(e); $('#h-verdict').textContent = 'The prices could not be loaded'; $('#h-why').textContent = 'Reload the page to try again.'; $('#stamp').textContent = 'Not loaded' });
setInterval(check, 120000); document.addEventListener('visibilitychange', check);
let width = innerWidth, wait; addEventListener('resize', () => { if (innerWidth !== width) { width = innerWidth; clearTimeout(wait); wait = setTimeout(() => { glide(); if (P) visible() }, 120) } });
document.fonts?.ready.then(glide);
}
