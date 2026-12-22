'use strict';
{
const $ = (s, r = document) => r.querySelector(s), $$ = (s, r = document) => [...r.querySelectorAll(s)];
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
const tip = $('#tip');

// ---------- numbers and dates ----------
const none = '<span class="stamp">n/a</span>';
const num = (v, d = 0) => v == null ? 'n/a' : v.toLocaleString('en-US', {minimumFractionDigits: d, maximumFractionDigits: d});
const price = v => num(v, 2);
const sign = (v, d = 1) => v == null ? 'n/a' : (+v.toFixed(d) > 0 ? '+' : '') + (+v.toFixed(d) || 0).toFixed(d);
const tone = v => v > 0.004 ? 'up' : v < -0.004 ? 'dn' : '';
const pct = (v, d = 1) => v == null ? none : `<span class="${tone(+v.toFixed(d))}">${sign(v, d)}%</span>`;
const money = v => v == null ? 'n/a' : v >= 1e9 ? '$' + (v / 1e9).toFixed(1) + 'B' : v >= 1e6 ? '$' + Math.round(v / 1e6) + 'M' : '$' + num(v);
const at = s => new Date(s + 'T12:00');
const day = s => at(s).toLocaleDateString('en-GB', {day: 'numeric', month: 'short'});
const plural = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;

// ---------- what this browser remembers ----------
const memory = {
  get(k, or) { try { return JSON.parse(localStorage.getItem('mm-' + k)) ?? or } catch { return or } },
  set(k, v) { try { localStorage.setItem('mm-' + k, JSON.stringify(v)) } catch { /* private window: nothing is kept */ } }
};
let watch = memory.get('watch', []);

// ---------- data ----------
let P, S = new Map(), files = {}, seen = new Map();
const LEVELS = Array.from({length: 92}, (_, i) => String.fromCharCode(35 + i)).filter(c => !'\\<&'.includes(c)).join('');
const at4 = Object.fromEntries([...LEVELS].map((c, i) => [c, i]));
const AVGS = ['10 EMA', '21 EMA', '50 SMA', '200 SMA'];
const AVG_COLOR = {'10 EMA': '--s1', '21 EMA': '--s2', '50 SMA': '--s3', '200 SMA': '--s4'};
const css = v => getComputedStyle(document.documentElement).getPropertyValue(v).trim();

async function json(url) {
  const r = await fetch(url, {cache: 'no-cache'});
  if (!r.ok) throw Error(`${url}: ${r.status}`);
  return r.json();
}

function take(page) {
  seen = new Map([...S].map(([t, s]) => [t, s.last]));
  P = page; S = new Map(); files = {};
  for (const r of P.stocks.rows) { const o = {kind: 'stock'}; P.stocks.cols.forEach((c, i) => o[c] = r[i]); S.set(o.t, o) }
  for (const [t, r] of Object.entries(P.sectors)) S.set(t, {...r, kind: 'fund', group: r.fund});
  for (const r of P.env.indexes) S.set(r.t, {t: r.t, name: r.name, last: r.last, day: r.day, from_high: r.from_high, kind: 'index', ...Object.fromEntries(r.avgs.map(a => [a.label, a.gap]))});
  for (const [t, d] of Object.entries(P.earnings)) if (S.has(t)) S.get(t).earnings = d;
}
const short = t => S.get(t)?.kind === 'index' ? S.get(t).name : t;

// Two years of daily bars for one ticker, loaded when a chart opens.
async function bars(t) {
  const i = P.charts.list.indexOf(t);
  if (i < 0) throw Error('No chart for ' + t);
  const f = Math.floor(i / P.charts.per_file);
  const file = files[f] ??= json(`charts/${f}.json?v=${P.meta.built.replaceAll(':', '')}`).catch(e => { delete files[f]; throw e });
  const d = (await file)[t]; let c = 0;
  return d.c.map((x, j) => { c += x; return {time: P.charts.dates[j + d.skip], open: (c + d.o[j]) / 100, high: (c + d.h[j]) / 100, low: (c + d.l[j]) / 100, close: c / 100, volume: d.v[j] * 1000} });
}

// ---------- small pieces ----------
const starIcon = '<svg viewBox="0 0 20 20" aria-hidden="true"><path d="M10 2.2l2.4 5 5.4.7-4 3.8 1 5.4-4.8-2.7-4.8 2.7 1-5.4-4-3.8 5.4-.7z"/></svg>';
const star = t => `<button class="star" data-star="${esc(t)}" aria-pressed="${watch.includes(t)}" aria-label="Watch ${esc(t)}">${starIcon}</button>`;
const chip = s => s ? `<span class="state" style="--c:var(--${s.toLowerCase()})">${s}</span>` : none;
const bar = v => `<span class="bar"><i style="width:${Math.max(0, Math.min(100, v))}%"></i></span>`;
const chips = s => AVGS.map(k => { const v = s[k], n = k.split(' ')[0]; return v == null ? '' :
  `<span class="chip ${v > 0 ? 'on' : 'off'}" title="${sign(v)}% from the ${k}"><span class="sr">${v > 0 ? 'above' : 'below'} the </span>${n}</span>` }).join('');
const flash = s => { const was = seen.get(s.t); return was && was !== s.last ? (s.last > was ? 'fl-up' : 'fl-dn') : '' };
const buyText = s => s.buy == null ? none : `${price(s.buy)}<small>${s.to_buy >= 0 ? sign(s.to_buy) + '% away' : (-s.to_buy).toFixed(1) + '% past'}</small>`;

function mini(m) {
  if (!m) return '';
  const n = m.length / 4, w = 150, h = 44, step = w / n, bw = 2.4, y = c => (2 + (1 - at4[c] / (LEVELS.length - 1)) * (h - 4));
  const p = {up: ['', ''], dn: ['', '']};
  for (let i = 0; i < n; i++) {
    const [o, hi, lo, c] = [m[i], m[i + n], m[i + 2 * n], m[i + 3 * n]]; if (c === ' ' || o === ' ') continue;
    const k = at4[c] >= at4[o] ? 'up' : 'dn', x = (i + .5) * step, a = Math.min(y(o), y(c)), b = Math.max(y(o), y(c), a + 1);
    p[k][0] += `M${x.toFixed(1)} ${y(hi).toFixed(1)}V${y(lo).toFixed(1)}`; p[k][1] += `M${(x - bw / 2).toFixed(1)} ${a.toFixed(1)}h${bw}V${b.toFixed(1)}h${-bw}z`;
  }
  return `<svg viewBox="0 0 ${w} ${h}" preserveAspectRatio="none" aria-hidden="true">` + Object.entries(p).map(([k, [a, b]]) => `<path d="${a}" stroke="var(--candle-${k})" vector-effect="non-scaling-stroke"/><path d="${b}" fill="var(--candle-${k})"/>`).join('') + '</svg>';
}

// ---------- tables ----------
const C = {
  rank: {h: '#', cls: 'n rank', c: (s, i) => i + 1},
  who: {h: 'Name', k: 't', asc: 1, cls: 'who', c: s => `<div>${s.kind === 'stock' ? star(s.t) : ''}<button class="open" data-open="${esc(s.t)}"><b>${esc(s.t)}</b><span>${esc(s.name)}</span><small>${s.new ? '<span class="tag new">New today</span>' : ''}${esc(s.group)}</small></button></div>`},
  spark: {h: 'Last 40 days', cls: 'spark', c: s => `<button class="mini" data-open="${esc(s.t)}" tabindex="-1" aria-label="Open the ${esc(s.t)} chart">${mini(s.mini)}</button>`},
  price: {h: 'Price', k: 'day', cls: 'n', tip: 'Sorts by the change on the day', c: s => `<span class="${flash(s)}">${price(s.last)}</span><small>${pct(s.day)}</small>`},
  score: {h: 'RS score', k: 'score', cls: 'n score', tip: '1 and 3-month performance against SPY, ranked within this list’s index', c: s => `<b>${num(s.score)}</b>${bar(s.score)}`},
  setup: {h: 'Score', k: 'score', cls: 'n score', tip: 'Out of 100. See “How this list is made”', c: s => `<b>${num(s.score)}</b>${bar(s.score)}`},
  gain: {h: 'Score change', k: 'gain', cls: 'n', c: s => `<b class="up">${sign(s.gain, 0)}</b><small>rank ${s.was} to ${s.rank}</small>`},
  m1: {h: '1m vs SPY', k: 'm1', cls: 'n', c: s => pct(s.m1)}, m3: {h: '3m vs SPY', k: 'm3', cls: 'n', c: s => pct(s.m3)},
  g1: {h: '1 month', k: 'g1', cls: 'n', c: s => pct(s.g1, 0)}, g3: {h: '3 months', k: 'g3', cls: 'n', c: s => pct(s.g3, 0)}, g6: {h: '6 months', k: 'g6', cls: 'n', c: s => pct(s.g6, 0)},
  rs: {h: 'RS rating', k: 'rs', cls: 'n score', tip: '12-month strength against every stock scanned, 1 to 99', c: s => s.rs == null ? none : `<b>${s.rs}</b>${bar(s.rs)}`},
  state: {h: 'Against SPY', k: 'state', cls: '', v: s => ['Lagging', 'Improving', 'Weakening', 'Leading'].indexOf(s.state), c: s => chip(s.state)},
  adr: {h: 'ADR%', k: 'adr', cls: 'n', tip: 'Average daily range over 20 days', c: s => s.adr == null ? none : s.adr.toFixed(1)},
  vol: {h: 'Volume', k: 'volx', cls: 'n', tip: 'Today against the 50-day average', c: s => s.volx == null ? none : s.volx.toFixed(1) + 'x'},
  high: {h: 'From high', k: 'from_high', cls: 'n', tip: 'Distance from the 52-week high', c: s => s.from_high == null ? none : sign(s.from_high) + '%'},
  avgs: {h: 'Above averages', cls: 'chips', v: s => AVGS.reduce((a, k) => a + (s[k] > 0), 0), k: 'avgs', c: chips},
  status: {h: 'Status', k: 'dist', asc: 1, cls: '', c: s => `<span class="tag ${{'Breaking out': 'hot', 'At buy point': 'warm'}[s.status] || ''}">${s.status}</span>`},
  buy: {h: 'Buy point', k: 'to_buy', asc: 1, cls: 'n', tip: 'The high of the tight range or base. Sorts by distance', c: buyText},
  tight: {h: '5-day range', k: 'range5', asc: 1, cls: 'n hide-m', tip: 'High to low over 5 days, in average daily ranges. Smaller is tighter', c: s => s.range5 == null ? none : s.range5.toFixed(1) + ' ADR'},
  earn: {h: 'Earnings', k: 'earnings', asc: 1, cls: 'n hide-m', c: s => { if (!s.earnings) return none; const d = Math.round((at(s.earnings) - at(P.meta.through)) / 864e5); return `<span class="${d <= 7 ? 'dn' : ''}">${day(s.earnings)}</span>` }},
};

const tables = {};
function table(id, cols, rows, opt = {}) {
  const old = tables[id], t = tables[id] = {cols, rows, opt, sort: old?.sort, asc: old?.asc, limit: opt.limit && (opt.keep ? old?.limit : 0) || opt.limit};
  drawTable(id, t);
}
function sorted(t) {
  if (!t.sort) return t.rows;
  const c = C[t.sort], v = c.v || (s => s[c.k]), dir = t.asc ? 1 : -1;
  return [...t.rows].sort((a, b) => { const x = v(a), y = v(b); return x == null ? (y == null ? 0 : 1) : y == null ? -1 : (x < y ? -1 : x > y ? 1 : 0) * dir });
}
function drawTable(id, t, move) {
  const el = $('#' + id), before = move && !calm ? new Map($$('tr[data-t]', el).map(r => [r.dataset.t, r.getBoundingClientRect().top])) : null;
  const all = sorted(t), rows = t.limit ? all.slice(0, t.limit) : all;
  if (!all.length) { el.innerHTML = `<p class="empty">${t.opt.empty || 'Nothing to show.'}</p>`; return }
  const arrow = k => t.sort === k ? `<i>${t.asc ? '▲' : '▼'}</i>` : '<i></i>';
  const heads = t.cols.map(k => { const c = C[k]; return `<th class="${c.cls.replace('score', '').replace('chips', '').replace('spark', '')}"${t.sort === k ? ` aria-sort="${t.asc ? 'ascending' : 'descending'}"` : ''}>` + (c.k ? `<button data-sort="${k}"${c.tip ? ` title="${c.tip}"` : ''}>${c.h}${arrow(k)}</button>` : c.h) + '</th>' }).join('');
  const body = rows.map((s, i) => `<tr data-t="${esc(s.t)}">` + t.cols.map(k => { const c = C[k], tag = k === 'who' ? 'th' : 'td';
    return `<${tag} class="${c.cls}"${k === 'who' ? ' scope="row"' : ['rank', 'spark', 'avgs'].includes(k) ? '' : ` data-l="${c.h}"`}>${c.c(s, i)}</${tag}>` }).join('') + '</tr>').join('');
  const options = t.cols.filter(k => C[k].k).map(k => `<option value="${k}"${t.sort === k ? ' selected' : ''}>${C[k].h}</option>`).join('');
  el.innerHTML = `<div class="t-sort"><span>Sort by</span><select data-pick aria-label="Sort by"><option value="">Default order</option>${options}</select></div><div class="wide"><table class="stocks"><thead><tr>${heads}</tr></thead><tbody>${body}</tbody></table></div>`
    + `<div class="t-foot"><span>${all.length > rows.length ? `Showing ${rows.length} of ${num(all.length)}` : t.opt.foot || plural(all.length, all[0].kind === 'fund' ? 'sector' : 'stock')}</span><span>${all.length > rows.length ? '<button class="btn" data-more>Show 50 more</button> ' : ''}<button class="btn" data-copy>Copy tickers</button></span></div>`;
  if (before) $$('tr[data-t]', el).forEach(r => { const was = before.get(r.dataset.t); if (was == null) return; const by = was - r.getBoundingClientRect().top; if (by) r.animate([{transform: `translateY(${by}px)`}, {transform: 'none'}], {duration: 380, easing: 'cubic-bezier(.2,.8,.2,1)'}) });
}
const owner = el => { const box = el.closest('.block[id]'); return box && tables[box.id] ? [box.id, tables[box.id]] : [] };
function sortBy(id, t, k) {
  if (!k) t.sort = null; else if (t.sort === k) t.asc = !t.asc; else { t.sort = k; t.asc = !!C[k].asc }
  drawTable(id, t, true);
}

// ---------- drawn charts ----------
const line = (x1, y1, x2, y2, c = '--line') => `<path d="M${x1} ${y1}L${x2} ${y2}" stroke="var(${c})" fill="none"/>`;
const text = (x, y, s, a = 'start', c = '') => `<text x="${x}" y="${y}" text-anchor="${a}" class="${c}">${s}</text>`;
function svg(el, w, h, body, label) { el.innerHTML = `<svg viewBox="0 0 ${w} ${h}" width="${w}" height="${h}" role="img" aria-label="${esc(label)}">${body}</svg>`; return el.firstChild }
function showTip(e, s) {
  tip.textContent = s; tip.hidden = false; ($('#card').open ? $('#card') : document.body).append(tip);
  const w = tip.offsetWidth, x = e.clientX + 14 + w > innerWidth ? e.clientX - w - 14 : e.clientX + 14;
  tip.style.left = Math.max(4, x) + 'px'; tip.style.top = Math.max(4, e.clientY - tip.offsetHeight - 10) + 'px';
}
function hover(s, n, x, top, bottom, say) {
  const c = document.createElementNS(s.namespaceURI, 'path'); c.setAttribute('stroke', 'var(--mute)'); s.append(c);
  s.onpointermove = e => { const i = Math.max(0, Math.min(n - 1, Math.round((e.clientX - s.getBoundingClientRect().left - x(0)) / (x(1) - x(0))))); c.setAttribute('d', `M${x(i)} ${top}V${bottom}`); showTip(e, say(i)) };
  s.onpointerleave = () => { tip.hidden = true; c.setAttribute('d', '') };
}
function dateMarks(dates, x, y, w) { let g = ''; const n = dates.length, every = Math.ceil(n / Math.max(3, w / 95)); for (let i = n - 1; i >= 0; i -= every) if (x(i) > 24) g += text(x(i), y, day(dates[i]), i === n - 1 ? 'end' : 'middle'); return g }

function shareLines(el, dates, series, label) {
  const n = dates.length, W = el.clientWidth, H = 280, L = 42, R = 48, T = 10, B = 28, x = i => L + i * (W - L - R) / (n - 1), y = v => T + (100 - v) / 100 * (H - T - B);
  let g = ''; for (const v of [0, 25, 50, 75, 100]) g += line(L, y(v), W - R, y(v)) + text(L - 8, y(v) + 5, v + '%', 'end');
  g += dateMarks(dates, x, H - 6, W - L - R);
  const ends = series.map(s => ({s, y: y(s.v[n - 1])})).sort((a, b) => a.y - b.y); for (let i = 1; i < ends.length; i++) ends[i].y = Math.max(ends[i].y, ends[i - 1].y + 16);
  for (const e of ends) g += `<path class="draw" pathLength="1" d="${e.s.v.map((v, i) => (i ? 'L' : 'M') + x(i).toFixed(1) + ' ' + y(v).toFixed(1)).join('')}" stroke="var(${e.s.c})" stroke-width="2" stroke-linejoin="round" fill="none"/><circle cx="${x(n - 1)}" cy="${y(e.s.v[n - 1])}" r="4.5" fill="var(${e.s.c})" stroke="#000" stroke-width="2"/>` + text(x(n - 1) + 9, e.y + 5, Math.round(e.s.v[n - 1]) + '%', 'start', 'end');
  hover(svg(el, W, H, g, label), n, x, T, H - B, i => day(dates[i]) + series.map(s => `\n${Math.round(s.v[i])}%  above ${s.name}`).join(''));
}
function bars2(el, dates, v, say, label) {
  const n = v.length, W = el.clientWidth, H = 190, L = 44, R = 4, T = 10, B = 28, raw = Math.max(5, ...v.map(Math.abs)), mag = 10 ** Math.floor(Math.log10(raw)), m = [1, 2, 5, 10].find(k => k * mag >= raw) * mag;
  const sl = (W - L - R) / n, x = i => L + (i + .5) * sl, y = z => T + (m - z) / (2 * m) * (H - T - B), w = Math.max(1.5, Math.min(16, sl - 2)); let g = '';
  for (const z of [m, 0, -m]) g += line(L, y(z), W - R, y(z), z ? '--line' : '--mute') + text(L - 8, y(z) + 5, sign(z, 0), 'end');
  v.forEach((z, i) => { const h = Math.abs(y(z) - y(0)), r = Math.min(3, h, w / 2), q = z > 0 ? -1 : 1; if (h > .3) g += `<path fill="var(--${z > 0 ? 'up' : 'dn'})" d="M${x(i) - w / 2} ${y(0)}v${q * (h - r)}q0 ${q * r} ${r} ${q * r}h${w - 2 * r}q${r} 0 ${r} ${-q * r}v${-q * (h - r)}z"/>` });
  g += dateMarks(dates, x, H - 6, W - L - R);
  hover(svg(el, W, H, g, label), n, x, T, H - B, say);
}

// ---------- candle charts (TradingView Lightweight Charts) ----------
const LW = window.LightweightCharts, RANGES = {'3M': 63, '6M': 126, '1Y': 252, '2Y': 600};
function weekly(d) {
  const out = []; let key;
  for (const b of d) { const t = at(b.time); t.setDate(t.getDate() - (t.getDay() + 6) % 7); const k = t.toDateString(), w = out.at(-1);
    if (k !== key) { out.push({...b}); key = k } else { w.high = Math.max(w.high, b.high); w.low = Math.min(w.low, b.low); w.close = b.close; w.volume += b.volume } }
  return out;
}
function avgLine(d, kind, n) {
  const out = []; let e = null, sum = 0;
  d.forEach((b, i) => { if (kind === 'ema') e = e == null ? b.close : e + (b.close - e) * 2 / (n + 1); else { sum += b.close - (i >= n ? d[i - n].close : 0); e = sum / n } if (i >= n - 1) out.push({time: b.time, value: e}) });
  return out;
}
class Candles {
  constructor(el, {wheel = true, rs = false} = {}) { this.el = el; this.wheel = wheel; this.rs = rs; this.range = '6M'; this.frame = 'Daily' }
  async show(t, buy) {
    this.t = t; this.buy = buy; let d, spy;
    try { [d, spy] = await Promise.all([bars(t), this.rs && t !== 'SPY' ? bars('SPY') : null]) }
    catch { if (this.t === t) { this.drop(); this.el.innerHTML = '<p class="empty">This chart could not be loaded. Check your connection, then select it again.</p>' } return }
    if (this.t !== t) return;
    this.daily = d; this.spy = spy; this.draw();
  }
  drop() { this.chart?.remove(); this.chart = null; this.el.innerHTML = '' }
  draw() {
    if (!this.daily || !this.el.clientWidth) return;
    this.drop();
    const w = this.frame === 'Weekly', d = w ? weekly(this.daily) : this.daily, up = css('--candle-up'), dn = css('--candle-dn');
    const read = document.createElement('div'), plot = document.createElement('div'); read.className = 'read'; plot.className = 'plot'; this.el.append(read, plot);
    const ch = this.chart = LW.createChart(plot, {autoSize: true, layout: {background: {color: '#000'}, textColor: css('--mute'), fontSize: 13, fontFamily: getComputedStyle(document.body).fontFamily, panes: {separatorColor: css('--line'), enableResize: false}},
      grid: {vertLines: {visible: false}, horzLines: {color: '#1c1c1c'}}, rightPriceScale: {borderVisible: false}, timeScale: {borderColor: css('--line'), rightOffset: 4, minBarSpacing: 1}, crosshair: {mode: 0},
      handleScroll: {mouseWheel: this.wheel, vertTouchDrag: false}, handleScale: {mouseWheel: this.wheel}});
    const k = ch.addSeries(LW.CandlestickSeries, {upColor: up, wickUpColor: up, borderVisible: false, downColor: dn, wickDownColor: dn, priceLineVisible: false}); k.setData(d);
    k.priceScale().applyOptions({scaleMargins: {top: .1, bottom: .22}});
    if (d.some(b => b.volume)) { const v = ch.addSeries(LW.HistogramSeries, {priceScaleId: '', priceFormat: {type: 'volume'}, lastValueVisible: false, priceLineVisible: false}); v.priceScale().applyOptions({scaleMargins: {top: .84, bottom: 0}}); v.setData(d.map(b => ({time: b.time, value: b.volume, color: b.close >= b.open ? '#5c5c5c' : '#353535'}))) }
    const lines = (w ? [['10-week', 'sma', 10, '--s3'], ['40-week', 'sma', 40, '--s4']] : P.meta.averages.map(a => [...a, AVG_COLOR[a[0]]])).map(([name, kind, n, c]) => {
      const data = avgLine(d, kind, n), s = ch.addSeries(LW.LineSeries, {color: css(c), lineWidth: 2, lastValueVisible: false, priceLineVisible: false, crosshairMarkerVisible: false, ...(kind === 'sma' && {autoscaleInfoProvider: () => null})}); s.setData(data); return {name, c, s, last: data.at(-1)?.value} });
    if (this.buy) k.createPriceLine({price: this.buy, color: css('--up'), lineWidth: 1, lineStyle: 2, axisLabelVisible: true, title: 'Buy point'});
    if (this.spy) {
      const m = new Map((w ? weekly(this.spy) : this.spy).map(b => [b.time, b.close])), first = d.find(b => m.has(b.time)), base = first && first.close / m.get(first.time);
      const r = ch.addSeries(LW.LineSeries, {color: css('--improving'), lineWidth: 2, priceLineVisible: false, lastValueVisible: false, priceFormat: {type: 'price', precision: 0, minMove: 1}}, 1);
      r.setData(d.filter(b => m.has(b.time)).map(b => ({time: b.time, value: b.close / m.get(b.time) / base * 100}))); ch.panes()[1].setHeight(90);
    }
    const say = p => { const b = p?.time && p.seriesData.get(k) || d.at(-1), i = d.findIndex(z => z.time === (p?.time || d.at(-1).time)), prev = d[i - 1];
      read.innerHTML = `<span>${day(d[i]?.time || d.at(-1).time)}</span><span>O ${price(b.open)}  H ${price(b.high)}  L ${price(b.low)}  C ${price(b.close)}</span>${prev ? `<span>${pct((b.close / prev.close - 1) * 100)}</span>` : ''}`
        + lines.map(l => { const v = p?.time ? p.seriesData.get(l.s)?.value : l.last; return v == null ? '' : `<span><i style="background:var(${l.c})"></i>${l.name} ${price(v)}</span>` }).join('') + (this.spy ? `<span><i style="background:var(--improving)"></i>RS line, lower pane</span>` : '') };
    ch.subscribeCrosshairMove(say); say(); this.count = d.length; this.zoom();
  }
  zoom() { const n = Math.min(this.count, Math.ceil(RANGES[this.range] / (this.frame === 'Weekly' ? 5 : 1))); this.chart?.timeScale().setVisibleLogicalRange({from: this.count - n, to: this.count + 3}) }
}
function seg(el, names, now, pick) {
  el.innerHTML = names.map(n => `<button type="button" aria-pressed="${n === now}">${esc(n)}</button>`).join('');
  el.onclick = e => { const b = e.target.closest('button'); if (!b) return; $$('button', el).forEach(x => x.setAttribute('aria-pressed', x === b)); pick(b.textContent) };
}

// ---------- market environment ----------
let index = '^GSPC', span = memory.get('span', '60 days');
const indexChart = new Candles($('#ix-chart'), {wheel: false});
seg($('#ix-range'), Object.keys(RANGES), '6M', r => { indexChart.range = r; indexChart.zoom() });
seg($('#br-range'), ['20 days', '60 days'], span, r => { span = r; memory.set('span', r); breadth() });

function environment() {
  const E = P.env, all = E.indexes.length, full = E.indexes.filter(i => i.above === 4).length, over = k => E.indexes.filter(i => i.avgs.find(a => a.label === k).above).length;
  $('#verdict').textContent = full === all ? `All ${all} indexes are above every moving average` : full ? `${full} of ${all} indexes ${full === 1 ? 'is' : 'are'} above every moving average` : 'No index is above all four moving averages';
  $('#verdict-why').textContent = `${over('10 EMA') || 'None'} of ${all} ${over('10 EMA') === 1 ? 'is' : 'are'} above the 10 EMA, ${over('21 EMA') || 'none'} above the 21 EMA, ${over('50 SMA') || 'none'} above the 50 SMA and ${over('200 SMA') || 'none'} above the 200 SMA.`;
  const b = E.breadth, last = k => b[k].at(-1), week = k => last(k) - b[k].at(-6);
  $('#facts').innerHTML = [
    ['Stocks above their 50 SMA', `${Math.round(last('50 SMA'))}%`, `${sign(week('50 SMA'), 0)} points in a week`],
    ['New 52-week highs and lows', `${last('highs')} / ${last('lows')}`, `of ${num(P.meta.stocks)} stocks`],
    ['Distribution days', E.selling.map(s => s.days.length).join(' / '), E.selling.map(s => s.name).join(' / ') + ', 25 sessions'],
    E.vix && ['VIX', E.vix.last.toFixed(1), `${sign(E.vix.day)}% on the day`]
  ].filter(Boolean).map(([k, v, s]) => `<div><dt>${k}</dt><dd>${v}<small>${s}</small></dd></div>`).join('');

  $('#matrix').innerHTML = `<table class="matrix"><thead><tr><th>Index</th><th class="n">Last</th><th>Above all four?</th>${AVGS.map(k => `<th class="n">${k}</th>`).join('')}<th>Last ${E.dates.length} days</th></tr></thead><tbody>`
    + E.indexes.map(i => `<tr data-ix="${esc(i.t)}" aria-current="${i.t === index}"><th scope="row"><button>${esc(i.name)}</button></th><td class="n">${num(i.last)}<small>${pct(i.day, 2)}</small></td>`
      + `<td><span class="${i.above === 4 ? 'yes' : 'no'}">${i.above === 4 ? 'Yes, all four' : `No, ${i.above || 'none'} of 4`}</span></td>`
      + i.avgs.map(a => `<td class="n cell" data-l="${a.label}"><span class="${a.above ? 'up' : 'dn'}">${a.above ? '▲ Above' : '▽ Below'}</span><small>${sign(a.gap)}%<i>, </i><span>${a.rising ? 'rising' : 'falling'}</span></small></td>`).join('')
      + `<td class="hist"><div class="days" role="img" aria-label="${esc(i.name)}: above all four averages on ${i.history.filter(n => n === 4).length} of the last ${i.history.length} days">${i.history.map((n, j) => `<i data-n="${n}" data-d="${E.dates[j]}"></i>`).join('')}</div></td></tr>`).join('')
    + `</tbody></table><div class="keyrow"><span>Averages the index was above:</span>${[0, 1, 2, 3, 4].map(n => `<span><i style="background:var(--h${n})"></i>${n}</span>`).join('')}</div>`;

  $('#selling').innerHTML = E.selling.map(s => { const n = s.days.length, r = s.rally;
    const story = {none: `No correction of 5% or more in the last ${E.dates.length} sessions, so no follow-through day is needed.`,
      falling: `Down ${Math.abs(r.fall)?.toFixed(1)}% to its ${r.low && day(r.low)} low, with no higher close since.`,
      attempt: `Rally attempt, day ${r.day}. No follow-through day yet since the ${r.low && day(r.low)} low, which was ${Math.abs(r.fall)?.toFixed(1)}% down.`,
      confirmed: `Follow-through day on ${r.date && day(r.date)}: up ${r.gain?.toFixed(1)}% on higher volume, day ${r.day} of the rally.` + (r.lost ? ` It closed below that day's low on ${day(r.lost)}, which usually means the rally failed.` : ' Its low has held since.')}[r.state];
    return `<div class="sell"><h4>${esc(s.name)}</h4><p><b class="big">${n}</b>${n === 1 ? 'distribution day' : 'distribution days'} in ${s.window.length} sessions, to ${day(s.through)}</p>`
      + `<div class="dist">${s.window.map(d => `<i class="${s.days.includes(d) ? 'hit' : ''}" title="${day(d)}${s.days.includes(d) ? ', distribution day' : ''}"></i>`).join('')}</div><div class="ends"><span>${day(s.window[0])}</span><span>${day(s.through)}</span></div><p>${story}</p></div>` }).join('');
}
function drawIndex() { $('#ix-title').textContent = S.get(index).name; indexChart.show(index) }
function breadth() {
  if ($('#p-market').hidden) return;
  const n = parseInt(span), E = P.env, b = E.breadth, cut = a => a.slice(-n), dates = cut(E.dates);
  const diff = (a, c) => a.map((v, i) => v - c[i]);
  const legend = series => series.map(s => `<span><i style="background:var(${s.c})"></i>Above ${s.name}<b>${Math.round(s.v.at(-1))}%</b><span class="${tone(s.v.at(-1) - s.v.at(-6))}">${sign(s.v.at(-1) - s.v.at(-6), 0)} points in a week</span></span>`).join('');
  const stocks = ['21 EMA', '50 SMA', '200 SMA'].map(k => ({name: k, c: AVG_COLOR[k], v: cut(b[k])})), secs = ['21 EMA', '50 SMA'].map(k => ({name: k, c: AVG_COLOR[k], v: cut(E.sectors[k])}));
  $('#br-title').textContent = `Share of ${num(P.meta.stocks)} stocks above their averages`; $('#se-title').textContent = `Share of ${P.meta.sectors} sectors above their averages`;
  $('#br-legend').innerHTML = legend(stocks); shareLines($('#br-lines'), dates, stocks, 'Share of stocks above their moving averages');
  $('#se-legend').innerHTML = legend(secs); shareLines($('#se-lines'), dates, secs, 'Share of sectors above their moving averages');
  const hl = cut(diff(b.highs, b.lows)), four = cut(diff(b.up4, b.down4)), h = cut(b.highs), l = cut(b.lows), u = cut(b.up4), d = cut(b.down4);
  bars2($('#br-hl'), dates, hl, i => `${day(dates[i])}\n${h[i]} new highs\n${l[i]} new lows`, 'New highs minus new lows per day');
  bars2($('#br-four'), dates, four, i => `${day(dates[i])}\n${u[i]} up 4% or more\n${d[i]} down 4% or more`, 'Stocks up 4% minus stocks down 4% per day');
  const step = k => cut(E.sectors[k].map((v, i, a) => i ? v - a[i - 1] : 0)), c21 = step('21 EMA'), c50 = step('50 SMA');
  bars2($('#se-c21'), dates, c21, i => `${day(dates[i])}\n${sign(c21[i], 0)} points`, 'Daily change in sectors above the 21 EMA');
  bars2($('#se-c50'), dates, c50, i => `${day(dates[i])}\n${sign(c50[i], 0)} points`, 'Daily change in sectors above the 50 SMA');
  const cols = [['Stocks > 21', stocks[0].v], ['> 50', stocks[1].v], ['> 200', stocks[2].v], ['Highs', h], ['Lows', l], ['Up 4%', u], ['Down 4%', d], ['Sectors > 21', secs[0].v], ['> 50', secs[1].v]];
  $('#br-table').innerHTML = `<table><thead><tr><th>Date</th>${cols.map(c => `<th class="n">${c[0]}</th>`).join('')}</tr></thead><tbody>` + dates.map((d, i) => `<tr><td>${day(d)}</td>${cols.map((c, j) => `<td class="n">${Math.round(c[1][i])}${j < 3 || j > 6 ? '%' : ''}</td>`).join('')}</tr>`).reverse().join('') + '</tbody></table>';
}

// ---------- lists ----------
const join = rows => rows.map(r => ({...S.get(r.t), ...r}));
function lists() {
  const R = P.meta.rules, E = Object.keys(P.earnings).length;
  $('#swing-note').textContent = `Leading stocks in an uptrend, close to a buy point. ${P.meta.passed} of ${num(P.meta.stocks)} stocks passed every rule; ${P.meta.passed > P.lists.swing.length ? `these are the ${P.lists.swing.length} highest scores` : 'all are shown'}.` + (E ? '' : ' Yahoo gave no earnings dates for this update, so check them before you enter.');
  table('t-swing', ['rank', 'who', 'spark', 'setup', 'status', 'price', 'buy', 'rs', 'adr', 'vol', 'tight', ...(E ? ['earn'] : []), 'state'], join(P.lists.swing), {empty: 'No stock passes every rule right now. That is common in a weak market.'});
  $('#swing-how').innerHTML = `<p>A stock must pass all of these:</p><ul><li>RS rating of ${R.MIN_RS} or more, and a 1, 3 or 6-month gain in the top ${100 - R.MIN_MOMENTUM}%</li><li>Above its 50 and 200 SMA, with the 50 rising and above the 200, and holding near or above the 21 EMA</li><li>Within ${R.MAX_FROM_HIGH}% of its 52-week high, and less than ${R.EXTENDED_ADR} average daily ranges (ADRs) above the 50 SMA</li><li>ADR of at least ${R.MIN_ADR}%, price of at least $${R.MIN_PRICE}, and ${money(R.MIN_DOLLAR_VOLUME)} traded a day</li><li>No more than ${R.MAX_TO_BUY} ADRs below its buy point</li></ul>`
    + '<p>The buy point is the high of the current tight range (5 to 15 days inside 2 ADRs). Without one, it is the high of the last 50 days, once that is at least 5 days old.</p><p>The score sets the order: strength 40 points, closeness to the buy point 20, tightness 20, quiet volume 10, industry group 10. The rules and weights are a starting point and have not been tested for profit, so treat the list as charts to look at, not signals.</p>';
  const top = ['rank', 'who', 'spark', 'score', 'm1', 'm3', 'rs', 'state', 'adr', 'high', 'avgs'];
  table('t-ndx', top, join(P.lists.ndx)); table('t-sp500', top, join(P.lists.sp500));
  const sec = ['rank', 'who', 'spark', 'score', 'm1', 'm3', 'state', 'avgs'];
  $('#sec-title').textContent = `Top ${P.top_sectors.length} sectors`; $('#sec-note').textContent = `The strongest of ${P.meta.sectors} sector ETFs over the last 1 and 3 months against SPY.`;
  $('#em-note').textContent = `Outside the top ${P.top_sectors.length}, with the biggest rise in RS score over 10 trading days. Those above their 21 EMA come first.`;
  table('t-sectors', sec, P.top_sectors.map(t => S.get(t))); table('t-emerging', ['who', 'spark', 'gain', 'score', 'm1', 'm3', 'state', 'avgs'], P.emerging.map(t => S.get(t)), {empty: 'No sector outside the top is gaining right now.'});
  $('#groups').innerHTML = '<table class="stocks"><thead><tr><th class="n">#</th><th>Group</th><th class="n">Average RS rating</th><th class="n">Rank 10 days ago</th><th class="n">Stocks above 50 SMA</th><th>Strongest stocks</th></tr></thead><tbody>'
    + P.groups.map(g => { const by = g.rank_was - g.rank; return `<tr><td class="n rank">${g.rank}</td><th class="who" scope="row"><button class="open" data-group="${esc(g.name)}"><b>${esc(g.name)}</b><small>${esc(g.sector)}, ${g.n} stocks</small></button></th><td class="n score" data-l="Average RS rating"><b>${num(g.rs)}</b>${bar(g.rs)}</td><td class="n" data-l="Rank 10 days ago">${g.rank_was}<small class="${tone(by)}">${by > 0 ? `up ${by}` : by < 0 ? `down ${-by}` : 'no change'}</small></td><td class="n" data-l="Above 50 SMA">${num(g.above50)}%</td><td class="chips">${g.best.map(t => `<button class="tag" style="background:none" data-open="${esc(t)}">${esc(t)}</button>`).join(' ')}</td></tr>` }).join('') + '</tbody></table>';
}

// ---------- scanner ----------
const SCANS = {
  all: ['All stocks', () => 'Every S&P 1500 and Nasdaq-100 stock, strongest first. Filter it below.'],
  breakout: ['Breakouts', R => `Closed above a tight range or base in the last 3 days on at least ${R.BREAKOUT_VOLUME}x average volume, and still above it. RS rating of 70 or more.`],
  gap: ['Episodic pivots', R => `Gapped up ${R.GAP_PCT}% or more in the last 5 days on at least ${R.GAP_VOLUME}x average volume, and still above that day's low. Check the news behind each one.`],
  momentum: ['Momentum leaders', R => `In the top ${100 - R.MOMENTUM_TOP}% of stocks by 1, 3 or 6-month gain, and above the 50 SMA.`],
  pullback: ['Pullbacks to 10 or 21 EMA', R => `RS rating of ${R.MIN_RS} or more. Dipped to within a quarter of an ADR of the 10 or 21 EMA today and closed above it.`],
  inside: ['Inside days', R => `RS rating of ${R.MIN_RS} or more, with today's whole range inside yesterday's and the price above the 21 EMA and 50 SMA.`],
  rsline: ['RS line leads', () => 'The RS line is at a 52-week high before the price is. O’Neil treats this as an early sign of strength.'],
  high: ['New 52-week highs', () => 'Traded at a new 52-week high today.'],
};
let scan = 'all', group = '';
function scanner(keep) {
  const all = [...S.values()].filter(s => s.kind === 'stock'), has = k => k === 'all' ? all : all.filter(s => k in s.scans);
  $('#scans').innerHTML = Object.entries(SCANS).map(([k, [n]]) => `<button data-scan="${k}" aria-pressed="${k === scan}">${n}<small>${num(has(k).length)}</small></button>`).join('') + (group ? `<button data-ungroup aria-pressed="true">${esc(group)}<small>Remove</small></button>` : '');
  $('#scan-note').textContent = SCANS[scan][1](P.meta.rules);
  const f = $('#f-sector'), was = f.value, names = [...new Set(all.map(s => s.sector).filter(Boolean))].sort();
  f.innerHTML = '<option value="">All</option>' + names.map(n => `<option>${esc(n)}</option>`).join(''); f.value = names.includes(was) ? was : '';
  const q = $('#f-q').value.trim().toLowerCase(), st = $('#f-state').value, rs = +$('#f-rs').value || 0, adr = +$('#f-adr').value || 0, max = +$('#f-max').value || Infinity;
  const rows = has(scan).filter(s => (!q || s.t.toLowerCase().startsWith(q) || s.name.toLowerCase().includes(q)) && (!group || s.group === group) && (!f.value || s.sector === f.value) && (!st || s.state === st) && (!rs || s.rs >= rs) && (!adr || s.adr >= adr) && s.last <= max);
  rows.sort((a, b) => (b.rs ?? 0) - (a.rs ?? 0) || (b.mom ?? 0) - (a.mom ?? 0));
  table('t-scanner', ['who', 'spark', 'price', 'rs', 'g1', 'g3', 'g6', 'adr', 'vol', 'high', 'buy', 'state'], rows, {limit: 50, keep, empty: 'No stock matches. Loosen a filter or pick another scan.', foot: plural(rows.length, 'stock')});
}
$('#filters').oninput = () => scanner();
$('#f-clear').onclick = () => { $('#filters').reset(); group = ''; scanner() };
$('#scans').onclick = e => { const b = e.target.closest('button'); if (!b) return; if ('ungroup' in b.dataset) group = ''; else scan = b.dataset.scan; scanner() };

// ---------- leading and lagging ----------
const ORDER = ['Leading', 'Weakening', 'Improving', 'Lagging'];
const map = {group: 'Main sectors', at: 0, playing: false};
const GROUPS = {'Main sectors': () => Object.keys(P.sectors).filter(t => t.startsWith('XL')), 'All sectors': () => Object.keys(P.sectors), 'Top swing': () => P.lists.swing.map(r => r.t), 'Nasdaq-100 top 15': () => P.lists.ndx.map(r => r.t), 'S&P 500 top 15': () => P.lists.sp500.map(r => r.t)};
seg($('#ro-group'), Object.keys(GROUPS), map.group, g => { map.group = g; map.hot = null; rotation() });
function rotation() {
  if ($('#p-rotation').hidden) return;
  const R = P.rotation; map.last = R.dates.length - 1; map.names = GROUPS[map.group]().filter(t => R.paths[t]);
  $('#ro-day').max = map.last; if (!map.playing) map.at = map.last;
  const flat = i => map.names.flatMap(t => R.paths[t][i].map(Math.abs)); map.mx = Math.max(1, ...flat(0)) * 1.08; map.my = Math.max(1, ...flat(1)) * 1.08;
  frame();
  $('#ro-lists').innerHTML = ORDER.map(q => { const rows = map.names.map(t => S.get(t)).filter(s => s.state === q).sort((a, b) => R.paths[b.t][0].at(-1) - R.paths[a.t][0].at(-1));
    return `<div><h3>${chip(q)}<span class="stamp">${rows.length}</span></h3>${rows.map(s => `<button data-open="${esc(s.t)}"><span><b>${esc(s.t)}</b>${esc(s.name)}</span><em class="${tone(R.paths[s.t][0].at(-1))}">${sign(R.paths[s.t][0].at(-1))}%</em></button>`).join('')}</div>` }).join('');
}
function frame() {
  const el = $('#ro-map'), W = el.clientWidth, H = el.clientHeight, pad = 26, R = P.rotation, x = v => W / 2 + v / map.mx * (W / 2 - pad), y = v => H / 2 - v / map.my * (H / 2 - pad);
  const pos = (t, a) => { const [X, Y] = R.paths[t], i = Math.floor(a), j = Math.min(map.last, i + 1), f = a - i; return [X[i] + (X[j] - X[i]) * f, Y[i] + (Y[j] - Y[i]) * f] };
  const corner = [['Leading', W - 12, 24, 'end'], ['Weakening', W - 12, H - 14, 'end'], ['Lagging', 12, H - 14, 'start'], ['Improving', 12, 24, 'start']];
  const box = {Leading: [W / 2, 0], Weakening: [W / 2, H / 2], Lagging: [0, H / 2], Improving: [0, 0]};
  let g = ORDER.map(q => `<rect x="${box[q][0]}" y="${box[q][1]}" width="${W / 2}" height="${H / 2}" fill="var(--${q.toLowerCase()})" opacity=".07"/>`).join('') + line(W / 2, 0, W / 2, H, '--edge') + line(0, H / 2, W, H / 2, '--edge');
  g += corner.map(([q, a, b, c]) => `<text class="q" x="${a}" y="${b}" text-anchor="${c}" style="fill:var(--${q.toLowerCase()})">${q}</text>`).join('') + (W > 560 ? text(W - 12, H / 2 - 8, 'Stronger than SPY →', 'end') + text(W / 2 + 8, 16, '↑ Gaining on SPY') : '');
  const placed = [], many = map.names.length > 24;
  const dots = map.names.map(t => { const [a, b] = pos(t, map.at); return {t, a, b, px: x(a), py: y(b)} });
  for (const d of dots) {
    const c = `var(--${(d.a >= 0 ? d.b >= 0 ? 'leading' : 'weakening' : d.b >= 0 ? 'improving' : 'lagging')})`; let trail = '';
    for (let k = many ? 4 : 8; k > 0; k -= .5) if (map.at - k >= 0) { const [u, v] = pos(d.t, map.at - k); trail += (trail ? 'L' : 'M') + x(u).toFixed(1) + ' ' + y(v).toFixed(1) } if (trail) trail += `L${d.px.toFixed(1)} ${d.py.toFixed(1)}`;
    const w = d.t.length * 8.5, right = d.px + 11 + w < W, bx = right ? d.px + 10 : d.px - 10 - w, clash = placed.some(p => Math.abs(p[0] - bx) < Math.max(w, p[2]) && Math.abs(p[1] - d.py) < 14), show = !clash || map.hot === d.t; if (show) placed.push([bx, d.py, w]);
    g += `<g class="dot${map.hot === d.t ? ' hot' : ''}" data-open="${esc(d.t)}"><path d="${trail}" stroke="${c}" stroke-width="2" opacity=".45" fill="none" stroke-linejoin="round"/><circle cx="${d.px}" cy="${d.py}" r="5.5" fill="${c}" stroke="#000" stroke-width="1.5"/>${show ? `<text x="${right ? d.px + 10 : d.px - 10}" y="${d.py + 5}" text-anchor="${right ? 'start' : 'end'}">${esc(d.t)}</text>` : ''}</g>`;
  }
  svg(el, W, H, g, `Map of ${map.group} against SPY on ${day(R.dates[Math.round(map.at)])}. The lists below give the same positions.`); el.classList.toggle('focus', !!map.hot); map.dots = dots;
  $('#ro-day').value = map.at; $('#ro-date').textContent = day(R.dates[Math.round(map.at)]); $('#ro-play').textContent = map.playing ? 'Pause' : 'Play';
}
function tick(now) {
  if (!map.playing || $('#p-rotation').hidden) { map.playing = false; return }
  map.at = Math.min(map.last, map.at + (now - (map.was || now)) / 1000 * (calm ? 3 : 5)); map.was = now;
  if (map.at >= map.last) map.playing = false; frame(); if (map.playing) requestAnimationFrame(tick);
}
$('#ro-play').onclick = () => { map.playing = !map.playing; map.was = 0; if (map.playing) { if (map.at >= map.last) map.at = 8; requestAnimationFrame(tick) } else frame() };
$('#ro-day').oninput = e => { map.playing = false; map.at = +e.target.value; frame() };
const nearest = e => { const r = $('#ro-map').getBoundingClientRect(), a = e.clientX - r.left, b = e.clientY - r.top; let best, m = 26; for (const d of map.dots || []) { const k = Math.hypot(d.px - a, d.py - b); if (k < m) { m = k; best = d } } return best };
$('#ro-map').onpointermove = e => { const d = nearest(e); if (d) showTip(e, `${d.t}  ${S.get(d.t).name}\n${sign(d.a)}% from its RS average\n${sign(d.b)} points in 10 days`); else tip.hidden = true; if (map.hot !== (d?.t ?? null)) { map.hot = d?.t ?? null; if (!map.playing) frame() } };
$('#ro-map').onpointerleave = () => { tip.hidden = true; map.hot = null; if (!map.playing && map.dots) frame() };
$('#ro-map').onclick = e => { e.stopPropagation(); const d = nearest(e); if (d) { tip.hidden = true; openCard(d.t, map.names) } };

// ---------- watchlist ----------
function watchlist() {
  const known = watch.filter(t => S.has(t)), gone = watch.filter(t => !S.has(t));
  table('t-watch', ['who', 'spark', 'price', 'rs', 'state', 'adr', 'vol', 'high', 'buy', 'avgs'], known.map(t => S.get(t)), {empty: 'Your watchlist is empty. Star a stock in any list, or add tickers above.', foot: gone.length ? `Not in the current scan: ${esc(gone.join(', '))}` : plural(known.length, 'stock')});
  const n = $('#tab-watchlist small'); if (n) n.textContent = watch.length || '';
}
function toggle(t) {
  watch = watch.includes(t) ? watch.filter(x => x !== t) : [...watch, t]; memory.set('watch', watch); watchlist();
  $$(`[data-star="${CSS.escape(t)}"]`).forEach(b => b.setAttribute('aria-pressed', watch.includes(t))); if (card === t) starLabel();
}
$('#add').onsubmit = e => {
  e.preventDefault(); const want = [...new Set($('#add-t').value.toUpperCase().split(/[\s,;]+/).filter(Boolean).map(t => t.split(':').pop().replace('.', '-')))], ok = want.filter(t => S.get(t)?.kind === 'stock'), no = want.filter(t => !ok.includes(t));
  watch = [...new Set([...watch, ...ok])]; memory.set('watch', watch); watchlist(); $$('[data-star]').forEach(b => b.setAttribute('aria-pressed', watch.includes(b.dataset.star)));
  $('#add-t').value = ''; $('#add-msg').textContent = want.length ? `${ok.length ? 'Added ' + ok.join(', ') + '.' : ''}${no.length ? ` Not in the S&P 1500 or Nasdaq-100: ${no.join(', ')}.` : ''}` : '';
};

// ---------- position size ----------
function calculator(id) {
  const box = $('#' + id), F = [['account', 'Account $'], ['risk', 'Risk per trade %'], ['cap', 'Largest position %'], ['entry', 'Entry'], ['stop', 'Stop']];
  box.innerHTML = `<form onsubmit="return false">${F.map(([k, l]) => `<label>${l}<input id="${id}-${k}" data-k="${k}" type="number" min="0" step="any" inputmode="decimal"></label>`).join('')}</form><output></output>`;
  const at = k => $(`#${id}-${k}`), kept = memory.get('size', {account: 10000, risk: 1, cap: 25});
  for (const k of ['account', 'risk', 'cap']) at(k).value = kept[k];
  const run = () => {
    const v = Object.fromEntries(F.map(([k]) => [k, +at(k).value])), out = $('output', box), gap = v.entry - v.stop;
    if (!v.account || !v.risk || !v.entry || !v.stop) return out.innerHTML = '<p>Fill in an entry and a stop to see the size.</p>';
    if (gap <= 0) return out.innerHTML = '<p class="warn">The stop must be below the entry.</p>';
    const byRisk = Math.floor(v.account * v.risk / 100 / gap), byCap = Math.floor(v.account * (v.cap || 100) / 100 / v.entry), n = Math.min(byRisk, byCap);
    if (!n) return out.innerHTML = '<p class="warn">Not enough for one share at this risk and position limit.</p>';
    out.innerHTML = `<b>${plural(n, 'share')}</b><p>Costs $${num(n * v.entry, 2)}, ${(n * v.entry / v.account * 100).toFixed(0)}% of the account.</p><p>Loses $${num(n * gap, 2)} at the stop, ${(n * gap / v.account * 100).toFixed(2)}% of the account. The stop is ${(gap / v.entry * 100).toFixed(1)}% away.</p>${byCap < byRisk ? '<p class="warn">Limited by the largest position, not by risk.</p>' : ''}<p>Gain of twice the risk at ${price(v.entry + 2 * gap)}, five times at ${price(v.entry + 5 * gap)}.</p>`;
  };
  box.oninput = e => { const k = e.target.dataset.k; if (['account', 'risk', 'cap'].includes(k)) { memory.set('size', Object.fromEntries(['account', 'risk', 'cap'].map(q => [q, +at(q).value]))); for (const o of ['calc-page', 'calc-card']) if (o !== id && $(`#${o}-${k}`)) { $(`#${o}-${k}`).value = e.target.value; calcs[o]?.() } } run() };
  run(); return run;
}
const calcs = {}; for (const id of ['calc-page', 'calc-card']) calcs[id] = calculator(id);

// ---------- stock card ----------
let card = null, deck = [];
const cardChart = new Candles($('#c-chart'), {rs: true});
seg($('#c-frame'), ['Daily', 'Weekly'], 'Daily', f => { cardChart.frame = f; cardChart.draw() });
seg($('#c-range'), Object.keys(RANGES), '6M', r => { cardChart.range = r; cardChart.zoom() });
const starLabel = () => { $('#c-star').textContent = watch.includes(card) ? 'Remove from watchlist' : 'Add to watchlist'; $('#c-star').hidden = S.get(card)?.kind !== 'stock' };
const ago = n => n ? plural(n, 'day') + ' ago' : 'today';
function openCard(t, list) {
  const s = S.get(t); if (!s) return; if (list) deck = list; card = t;
  const pick = P.lists.swing.find(r => r.t === t), stock = s.kind === 'stock', i = deck.indexOf(t);
  $('#c-name').innerHTML = `${s.kind === 'index' ? '' : esc(t)}<span>${esc(s.name)}</span>`;
  $('#c-sub').innerHTML = `${price(s.last)} ${pct(s.day, 2)}${deck.length > 1 && i >= 0 ? `, ${i + 1} of ${deck.length} in this list` : ''}`;
  $('#c-prev').hidden = $('#c-next').hidden = deck.length < 2; starLabel();
  const scans = {breakout: 'Breakout', gap: 'Episodic pivot', pullback: 'Pullback to EMA', inside: 'Inside day', rsline: 'RS line leads', momentum: 'Momentum leader', high: 'New 52-week high'};
  $('#c-tags').innerHTML = (pick ? `<span class="tag ${{'Breaking out': 'hot', 'At buy point': 'warm'}[pick.status] || ''}">${pick.status}</span>` : '') + (stock ? Object.entries(s.scans).map(([k, n]) => `<span class="tag">${scans[k]}${['breakout', 'gap'].includes(k) ? ' ' + ago(n) : ''}</span>`).join('') + (s.extended >= P.meta.rules.EXTENDED_ADR ? '<span class="tag" style="border-color:var(--weakening);color:var(--weakening)">Extended</span>' : '') : '');
  const rows = [];
  if (s.state) rows.push(['Against SPY', chip(s.state)]);
  if (stock) rows.push(['RS rating', `${s.rs ?? 'n/a'}, was ${s.rs_was ?? 'n/a'} 10 days ago`], ['Buy point', s.buy == null ? 'None yet' : `${price(s.buy)}, ${s.to_buy >= 0 ? sign(s.to_buy) + '%' : (-s.to_buy).toFixed(1) + '% past'}`], ['Taken from', s.buy == null ? 'n/a' : s.buy_kind === 'range' ? `${s.buy_days}-day tight range` : `Base high, ${s.buy_days} days old`],
    ['ADR', `${s.adr?.toFixed(1)}%`], ['Volume today', s.volx == null ? 'n/a' : `${s.volx.toFixed(1)}x average${P.meta.live ? ' (estimate)' : ''}`], ['Volume, last 5 days', s.dry == null ? 'n/a' : `${s.dry.toFixed(1)}x average`], ['Traded a day', money(s.dollars)], ['1, 3, 6-month gain', [s.g1, s.g3, s.g6].map(v => pct(v, 0)).join(' ')], ['From 52-week high', sign(s.from_high) + '%'], ['Above 50 SMA', s.extended == null ? 'n/a' : `${s.extended.toFixed(1)} ADRs`], ['Group', s.group ? `<button data-group="${esc(s.group)}">${esc(s.group)}</button>` : 'Not classified'], ['Earnings', s.earnings ? day(s.earnings) : 'Not checked']);
  else for (const k of AVGS) if (s[k] != null) rows.push([`From ${k}`, pct(s[k])]);
  $('#c-stats').innerHTML = rows.map(([k, v]) => `<dt>${k}</dt><dd>${v}</dd>`).join('');
  $('#c-why').innerHTML = pick ? `<h3 class="why-h">Swing score: ${Math.round(pick.score)} of 100</h3><div class="why">${[['Strength', 'p_strength', 40], ['Close to buy point', 'p_close', 20], ['Tightness', 'p_tight', 20], ['Quiet volume', 'p_volume', 10], ['Industry group', 'p_group', 10]].map(([l, k, m]) => `<span>${l}</span>${bar(pick[k] / m * 100)}<span class="n">${Math.round(pick[k])} of ${m}</span>`).join('')}</div>` : '';
  const entry = stock ? (s.to_buy > 0 ? s.buy : s.last) : s.last, a = $('#calc-card').previousElementSibling; a.hidden = $('#calc-card').hidden = !stock;
  if (stock) { $('#calc-card-entry').value = entry.toFixed(2); $('#calc-card-stop').value = (entry * (1 - (s.adr || 5) / 100)).toFixed(2); calcs['calc-card'](); $('#calc-card output').insertAdjacentHTML('beforeend', '<p>The stop starts one ADR below the entry. Set it from your own chart level.</p>') }
  if (!$('#card').open) $('#card').showModal();
  cardChart.show(t, s.buy); for (const n of [deck[i + 1], deck[i - 1]]) if (n && P.charts.list.includes(n)) bars(n).catch(() => {});
}
const step = by => { const i = deck.indexOf(card); if (deck.length > 1) openCard(deck[(i + by + deck.length) % deck.length]) };
$('#c-prev').onclick = () => step(-1); $('#c-next').onclick = () => step(1); $('#c-close').onclick = () => $('#card').close(); $('#c-star').onclick = () => toggle(card);
$('#card').onclick = e => { if (e.target === e.currentTarget) e.target.close() };
$('#card').onclose = () => { tip.hidden = true; document.body.append(tip); card = null; cardChart.t = null; cardChart.daily = null; cardChart.drop() };
addEventListener('keydown', e => {
  if (/INPUT|SELECT|TEXTAREA/.test(e.target.tagName)) return;
  if ($('#card').open) { if (e.key === 'ArrowRight') step(1); else if (e.key === 'ArrowLeft') step(-1); else return; e.preventDefault() }
  else if (e.key === '/') { e.preventDefault(); $('#find').focus() }
});

// ---------- search ----------
const find = $('#find'), found = $('#found'); let hits = [], on = 0;
function look() {
  const q = find.value.trim().toLowerCase(), all = P ? [...S.values()] : [];
  hits = q ? [...all.filter(s => s.t.toLowerCase().startsWith(q)).sort((a, b) => a.t.length - b.t.length), ...all.filter(s => !s.t.toLowerCase().startsWith(q) && s.name.toLowerCase().includes(q))].slice(0, 8) : []; on = 0;
  found.hidden = !hits.length; find.setAttribute('aria-expanded', !!hits.length); found.innerHTML = hits.map((s, i) => `<li role="option" id="hit-${i}" data-i="${i}" aria-selected="${!i}"><b>${esc(short(s.t) === s.name ? '' : s.t)}</b>${esc(s.name)}</li>`).join(''); find.setAttribute('aria-activedescendant', hits.length ? 'hit-0' : '');
}
const choose = i => { const s = hits[i]; if (!s) return; find.value = ''; look(); find.blur(); openCard(s.t, [s.t]) };
find.oninput = look; find.onblur = () => setTimeout(() => { found.hidden = true }, 150); find.onfocus = look;
find.onkeydown = e => { if (e.key === 'Enter') choose(on); else if (e.key === 'Escape') { find.value = ''; look() } else if (/Arrow(Up|Down)/.test(e.key) && hits.length) { e.preventDefault(); on = (on + (e.key === 'ArrowDown' ? 1 : -1) + hits.length) % hits.length; $$('li', found).forEach((l, i) => l.setAttribute('aria-selected', i === on)); find.setAttribute('aria-activedescendant', 'hit-' + on) } };
found.onpointerdown = e => { const l = e.target.closest('li'); if (l) { e.preventDefault(); choose(+l.dataset.i) } };

// ---------- ticker ----------
function strip() {
  const items = [...P.env.indexes.map(i => i.t), ...P.lists.swing.slice(0, 10).map(r => r.t), ...Object.keys(P.sectors).filter(t => t.startsWith('XL'))];
  const half = hide => `<div${hide ? ' aria-hidden="true"' : ''}>${items.map(t => { const s = S.get(t); return `<button data-open="${esc(t)}"${hide ? ' tabindex="-1"' : ''}><b>${esc(short(t))}</b>${price(s.last)}<span class="${tone(s.day)}">${sign(s.day, 2)}%</span></button>` }).join('')}</div>`;
  const belt = $('#belt'); belt.innerHTML = half() + half(1); belt.style.setProperty('--time', Math.round(belt.scrollWidth / 2 / 45) + 's');
}
$('#hold').onclick = e => { const h = $('#strip').classList.toggle('held'); e.currentTarget.setAttribute('aria-pressed', h); e.currentTarget.setAttribute('aria-label', h ? 'Start the ticker' : 'Pause the ticker'); e.currentTarget.blur() };

// ---------- tabs ----------
const panels = $$('main>section'), old = {'breadth-history': 'market', indexes: 'market', 'sector-ranking': 'sectors'};
$('#tabs').innerHTML = panels.map(p => { const id = p.id.slice(2); return `<button role="tab" id="tab-${id}" aria-controls="${p.id}">${esc(p.dataset.tab)}${id === 'watchlist' ? '<small></small>' : ''}</button>` }).join('');
const tabs = $$('#tabs button'); panels.forEach((p, i) => { p.setAttribute('role', 'tabpanel'); p.setAttribute('aria-labelledby', tabs[i].id) });
function show(id, push) {
  let i = panels.findIndex(p => p.id === 'p-' + (old[id] || id)); if (i < 0) i = 0;
  panels.forEach((p, j) => p.hidden = i !== j); tabs.forEach((t, j) => { t.setAttribute('aria-selected', i === j); t.tabIndex = i === j ? 0 : -1 });
  $('#tabs').scrollLeft = tabs[i].offsetLeft - 60;
  if (push) { history.replaceState(null, '', '#' + panels[i].id.slice(2)); scrollTo(0, Math.min(scrollY, $('#strip').offsetTop + $('#strip').offsetHeight)) }
  if (P) visible();
}
tabs.forEach((t, i) => { t.onclick = () => show(t.id.slice(4), 1); t.onkeydown = e => { const s = {ArrowRight: 1, ArrowLeft: -1}[e.key]; if (s) { const n = tabs[(i + s + tabs.length) % tabs.length]; show(n.id.slice(4), 1); n.focus() } } });
addEventListener('hashchange', () => show(location.hash.slice(1)));
function visible() { if (!$('#p-market').hidden) { drawIndex(); breadth() } rotation() }

// ---------- clicks anywhere ----------
document.addEventListener('click', async e => {
  const b = e.target.closest('button,[data-ix],[data-open]'); if (!b) return;
  if (b.dataset.star) return toggle(b.dataset.star);
  if (b.dataset.open) { const [, t] = owner(b), box = b.closest('.quads,#belt>div,.chips'); return openCard(b.dataset.open, t ? sorted(t).map(s => s.t) : box ? [...new Set($$('[data-open]', box).map(x => x.dataset.open))] : null) }
  if (b.dataset.group) { $('#card').open && $('#card').close(); $('#filters').reset(); group = b.dataset.group; scan = 'all'; scanner(); return show('scanner', 1) }
  const row = b.closest('[data-ix]'); if (row) { index = row.dataset.ix; $$('[data-ix]').forEach(r => r.setAttribute('aria-current', r === row)); return drawIndex() }
  const [id, t] = owner(b); if (!t) return;
  if (b.dataset.sort) sortBy(id, t, b.dataset.sort);
  if ('more' in b.dataset) { t.limit += 50; drawTable(id, t) }
  if ('copy' in b.dataset) { const list = sorted(t).slice(0, t.limit || 999).map(s => s.t); try { await navigator.clipboard.writeText(list.join(',')); toast(`Copied ${plural(list.length, 'ticker')}. Paste them into a TradingView watchlist.`) } catch { toast('This browser blocked copying.') } }
});
document.addEventListener('change', e => { if ('pick' in e.target.dataset) { const [id, t] = owner(e.target); t.sort = null; sortBy(id, t, e.target.value) } });
document.addEventListener('pointerover', e => { const i = e.target.closest?.('.days i'); if (i) showTip(e, `${day(i.dataset.d)}\nAbove ${i.dataset.n} of 4`); else if (!e.target.closest?.('svg,.map')) tip.hidden = true });
let toasting; function toast(s) { const t = $('#toast'); t.textContent = s; t.hidden = false; clearTimeout(toasting); toasting = setTimeout(() => t.hidden = true, 3200) }

// ---------- start, and pick up new prices without a reload ----------
function render(fresh) {
  const M = P.meta, built = new Date(M.built);
  $('#stamp').innerHTML = `${M.live ? '<span class="live"></span>Market open, prices as of ' : `Closing prices for ${at(M.through).toLocaleDateString('en-GB', {weekday: 'long', day: 'numeric', month: 'long'})}, updated `}${built.toLocaleTimeString([], {hour: '2-digit', minute: '2-digit'})}${built.toDateString() === new Date().toDateString() ? '' : ' on ' + built.toLocaleDateString('en-GB', {day: 'numeric', month: 'short'})}`;
  if (!S.has(index)) index = P.env.indexes[0].t;
  environment(); lists(); scanner(fresh); watchlist(); strip();
  $('#foot').innerHTML = `<p>${num(M.stocks)} of ${num(M.wanted)} stocks loaded. Prices from Yahoo Finance, adjusted for splits but not dividends, and possibly delayed. Index members and industry groups from Wikipedia.</p><p>For research only. Nothing here is a recommendation to buy or sell.</p><p>Charts by <a href="https://www.tradingview.com/">TradingView</a> Lightweight Charts™, Copyright © 2026 TradingView, Inc.</p>`;
  visible();
  if (card) openCard(card);
}
async function load(fresh) { take(await json('data.json')); render(fresh) }
async function check() { if (document.hidden || !P) return; try { const v = await json('version.json'); if (v.built !== P.meta.built) { await load(true); toast('Prices updated') } } catch { /* offline: try again next time */ } }
show(location.hash.slice(1));
load().catch(e => { console.error(e); $('#stamp').textContent = 'The prices could not be loaded. Reload the page to try again.' });
setInterval(check, 120000); document.addEventListener('visibilitychange', check);
let width = innerWidth, wait; addEventListener('resize', () => { if (innerWidth !== width) { width = innerWidth; clearTimeout(wait); wait = setTimeout(() => P && (breadth(), rotation()), 150) } });
document.fonts?.ready.then(() => P && breadth());
}
