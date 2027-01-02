'use strict';
{
const $ = (s, r = document) => r.querySelector(s), $$ = (s, r = document) => [...r.querySelectorAll(s)];
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
const css = v => getComputedStyle(document.documentElement).getPropertyValue(v).trim();
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

// ---------- numbers and dates ----------
const none = '<span class="mute">None yet</span>';
const num = (v, d = 0) => v == null ? 'n/a' : v.toLocaleString('en-US', {minimumFractionDigits: d, maximumFractionDigits: d});
const price = v => num(v, 2);
const sign = (v, d = 1) => { const r = +v.toFixed(d) || 0; return (r > 0 ? '+' : r < 0 ? '−' : '') + Math.abs(r).toFixed(d) };
const pct = (v, d = 1) => { if (v == null) return '<span class="mute">n/a</span>'; const r = +v.toFixed(d); return `<span class="${r > 0 ? 'up' : r < 0 ? 'dn' : 'mute'}">${sign(v, d)}%</span>` };
const at = s => new Date(s + 'T12:00');
const day = s => at(s).toLocaleDateString('en-GB', {day: 'numeric', month: 'short'});
const plural = (n, w) => `${num(n)} ${w}${n === 1 ? '' : 's'}`;

// ---------- data ----------
const AVGS = ['10 EMA', '21 EMA', '50 SMA', '200 SMA'];
const STYLE = {'10 EMA': ['--ma10', 1, 0, ''], '21 EMA': ['--ma21', 2, 0, ''], '50 SMA': ['--ma50', 2, 2, '6 4'], '200 SMA': ['--ma200', 2, 1, '2 3']};   // colour, width, chart line style, dashes
const LEVELS = Array.from({length: 92}, (_, i) => String.fromCharCode(35 + i)).filter(c => !'\\<&'.includes(c)).join('');
const rung = Object.fromEntries([...LEVELS].map((c, i) => [c, i]));
let P, S = new Map(), files = {}, seen = new Map(), names = [];

const plain = s => s.toLowerCase().replaceAll('’', "'");
async function json(url) { const r = await fetch(url, {cache: 'no-cache'}); if (!r.ok) throw Error(`${url}: ${r.status}`); return r.json() }
function take(fresh) {
  seen = new Map([...S].map(([t, s]) => [t, s.last])); P = fresh; S = new Map(); files = {};
  for (const r of P.market.indexes) S.set(r.t, {t: r.t, name: r.name, last: r.last, day: r.day, kind: 'index', ...Object.fromEntries(r.avgs.map(a => [a.label, a.gap]))});
  for (const r of P.stocks.rows) { const o = {kind: 'stock'}; P.stocks.cols.forEach((c, i) => o[c] = r[i]); o.name = o.name.replaceAll("'", '’'); S.set(o.t, o) }
  for (const [t, r] of Object.entries(P.sectors)) S.set(t, {...r, kind: 'fund'});
  for (const [t, d] of Object.entries(P.earnings)) if (S.has(t)) S.get(t).earnings = d;
  names = [...S.values()].map(s => [s.kind === 'index' ? '' : s.t, plain(s.name), s]);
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
function showTip(e, el) {   // above what it explains, or below it if there is no room
  tip.textContent = el.dataset.tip; tip.hidden = false; tip.style.left = 0; const {top, bottom} = el.getBoundingClientRect(), {offsetWidth: w, offsetHeight: h} = tip;
  tip.style.left = clamp(e.clientX - w / 2, 4, Math.max(4, innerWidth - w - 4)) + 'px'; tip.style.top = (top - h - 8 >= 4 ? top - h - 8 : bottom + 8) + 'px';
}
let toasting; function toast(s) { const t = $('#toast'); t.textContent = s; t.hidden = false; clearTimeout(toasting); toasting = setTimeout(() => t.hidden = true, 3200) }
const path = pts => pts.map((p, i) => (i ? 'L' : 'M') + p[0].toFixed(1) + ' ' + p[1].toFixed(1)).join('');

// ---------- the front page ----------
// A different greeting on every visit, to suit the time of day. Each has to fit on one line of a phone.
const GREETINGS = {
  morning: ['Coffee and Market Portal time', 'Good morning, trader', 'Fresh coffee, fresh charts', 'Morning. What’s setting up?', 'First coffee, then the leaders', 'Early start, clear head'],
  afternoon: ['Good afternoon, trader', 'Afternoon tea and Market Portal', 'Time to check on the leaders', 'Back to the charts', 'Second coffee, second look', 'How is the tape today?'],
  evening: ['Good evening, trader', 'Evening. Time to review the charts', 'Tomorrow’s setups start tonight', 'Dinner, then the charts', 'Homework time', 'A calm look at the day'],
  night: ['Up late with the charts', 'Midnight oil and Market Portal', 'One last look before bed', 'Quiet hours, good for study'],
  weekend: ['Weekend homework time', 'Weekend coffee, weekly charts', 'Market’s closed. Time to study', 'Slow coffee and Market Portal'],
};
let greeting = '';
function greet() {
  const now = new Date(), h = now.getHours(), list = GREETINGS[[0, 6].includes(now.getDay()) ? 'weekend' : h < 5 || h >= 22 ? 'night' : h < 12 ? 'morning' : h < 17 ? 'afternoon' : 'evening'];
  let n = Math.floor(Math.random() * list.length); try { n = (+localStorage.getItem('visits') || 0) + 1; localStorage.setItem('visits', n) } catch { /* private window: a random one will do */ }
  greeting = list[n % list.length];
}
function front(m, moves) {
  frontPage.tell(moves, greeting); stamp(m);
}
function stamp(m) {   // when the prices are from
  const built = new Date(m.built), clock = built.toLocaleTimeString([], {hour: 'numeric', minute: '2-digit'}), open = m.live && Date.now() < Date.parse(m.closes);
  for (const e of $$('.asof')) { e.classList.toggle('live', open); e.textContent = open ? `Market open, prices at ${clock}` : m.live ? `Prices at ${clock} on ${built.toLocaleDateString('en-GB', {day: 'numeric', month: 'short'})}` : `Prices at the ${day(m.through)} close` }
}

// ---------- market environment: the two indexes ----------
// Three months of closes over the four averages. Pointing at a day shows where the index stood then.
const SPAN = 64, panels = [];
// An index is bullish above at least three of its four averages. The market has three signs, the two indexes and whether more than half of all stocks are above their 50 SMA, and goes with two of them.
const bullish = above => above >= P.meta.rules.BULLISH_ABOVE, mood = up => `<span class="${up ? 'up' : 'dn'}">${up ? 'Bullish' : 'Bearish'}</span>`;
function environment() {
  const X = P.market.indexes, half = Math.round(P.market.breadth), signs = P.market.signs, up = signs.filter(Boolean).length >= 2, agree = signs.filter(s => s === up).length;
  const stands = (n, its) => n === 4 ? `above all four of ${its} averages` : n ? `above ${n} of ${its} 4 averages` : `below all four of ${its} averages`, alike = X[0].above === X[1].above;
  const why = [...alike ? ['both indexes are ' + stands(X[0].above, 'their')] : X.map(x => `the ${x.name} is ${stands(x.above, 'its')}`), `${half}% of stocks are above their 50\u00a0SMA`].filter((_, i, l) => (i === l.length - 1 ? signs[2] : signs[i]) === up);
  $('#e-mood').innerHTML = mood(up); $('#e-mood').dataset.tip = 'Bullish when two of these three are true:\nthe Nasdaq 100 is above 3 or 4 of its averages\nthe S&P 500 is above 3 or 4 of its averages\nmore than half of all stocks are above their 50 SMA';
  $('#e-say').textContent = `${agree === 3 ? 'All three' : 'Two of three'} signs are ${up ? 'bullish' : 'bearish'}: ${why.length > 1 ? why.slice(0, -1).join(', ') + ', and ' : ''}${why.at(-1)}.`;
  $('#e-indexes').innerHTML = P.market.indexes.map(x => {
    // Where a rally out of a 5% correction stands, and what that means.
    const r = x.rally, [story, more] = {falling: ['Still falling', 'No day has closed higher since the low of this correction.'],
      attempt: [`Day ${r.day} of a rally attempt`, `Counted from the low on ${r.low && day(r.low)}.\nA follow-through day, a strong rise on higher volume from day 4 on, would confirm it.`],
      confirmed: r.lost ? ['Follow-through failed', `The ${r.date && day(r.date)} follow-through day was undercut later.`] : ['Rally confirmed', `By a follow-through day on ${r.date && day(r.date)}, a strong rise on higher volume.`]}[r.state] || [];
    const why = 'Falls of 0.2% or more on higher volume, in the last 25 sessions.\nFive or six is a warning that big funds are selling.' + (x.days.length ? '\n' + x.days.map(day).join(', ') : '');
    return `<article class="ix"><header><div><h2><button data-open="${esc(x.t)}" aria-label="${esc(x.name)}, open the full chart">${esc(x.name)}<svg viewBox="0 0 12 12" aria-hidden="true"><path d="M3 9 9.5 2.5M4 2.5h5.5V8"/></svg></button><span class="mood"></span></h2><p class="now"></p></div>
      <div class="r"><b></b><span data-tip="${esc(why)}">${plural(x.days.length, 'distribution day')}</span>${story ? `<br><span data-tip="${esc(more)}">${story}</span>` : ''}</div></header><div class="line"></div>
      <ul class="avgs">${AVGS.map(k => `<li><i class="dot"></i>${k}<span></span></li>`).join('')}</ul></article>` }).join('');
  panels.length = 0; const built = P.meta.built;
  P.market.indexes.forEach((x, i) => { const p = panels[i] = {x, el: $$('.ix')[i]}; read(p);
    bars(x.t).then(d => { if (built !== P.meta.built) return; const from = d.length - SPAN; p.v = d.slice(from).map((b, j) => ({time: b.time, close: b.close, was: d[from + j - 1]?.close}));
      for (const [k, kind, n] of P.meta.averages) { const m = new Map(average(d, kind, n).map(q => [q.time, q.value])); p.v.forEach(q => q[k] = m.get(q.time)) } if (page === 'environment') plot(p) })
      .catch(() => { $('.line', p.el).innerHTML = '<p class="empty">This chart could not be loaded. Reload the page to try again.</p>' }) });
}
function read(p, i) {   // the figures round a chart: for day i, or for now
  const q = i == null ? null : p.v[i], last = q ? q.close : p.x.last, move = q ? q.was && (q.close / q.was - 1) * 100 : p.x.day, gaps = AVGS.map(k => q ? q[k] && (q.close / q[k] - 1) * 100 : p.x.avgs.find(a => a.label === k).gap), n = gaps.filter(g => g > 0).length;
  p.el.classList.toggle('then', !!q); $('.now', p.el).innerHTML = `${price(last)}<small>${pct(move, 2)}</small>`; $('.mood', p.el).innerHTML = mood(bullish(n)); $('.r b', p.el).textContent = q ? day(q.time) : n === 4 ? 'Above all four averages' : n ? `Above ${n} of 4 averages` : 'Below all four averages';
  $$('.avgs li', p.el).forEach((li, j) => { li.classList.toggle('y', gaps[j] > 0); li.lastChild.innerHTML = pct(gaps[j]); li.setAttribute('aria-label', `${AVGS[j]}: ${gaps[j] > 0 ? 'above' : 'below'} by ${Math.abs(gaps[j]).toFixed(1)}%`) });
}
function plot(p) {
  const el = $('.line', p.el), W = el.clientWidth, H = el.clientHeight, v = p.v; if (!W || !v || p.box === W + 'x' + H) return; const first = !p.box; p.box = W + 'x' + H;
  const R = 34, T = 8, B = 6, last = v.length - 1, core = v.flatMap(q => [q.close, q['10 EMA'], q['21 EMA'], q['50 SMA']]).filter(Boolean); let lo = Math.min(...core), hi = Math.max(...core); const span = hi - lo, far = v.map(q => q['200 SMA']).filter(Boolean);
  if (far.length && Math.min(...far) > lo - span * .45 && Math.max(...far) < hi + span * .45) { lo = Math.min(lo, ...far); hi = Math.max(hi, ...far) }   // the 200-day joins in when it is near enough not to flatten the rest
  const x = i => 1 + i * (W - R - 1) / last, y = q => T + (hi - q) / (hi - lo || 1) * (H - T - B), draw = k => path(v.map((q, i) => q[k] == null ? null : [x(i), y(q[k])]).filter(Boolean)), id = 'k' + panels.indexOf(p);
  const ends = AVGS.map(k => ({k, y: y(v[last][k])})).filter(e => e.y > 0 && e.y < H - B + 4).sort((a, b) => a.y - b.y); for (let n = 0; n < 8; n++) for (let j = 1; j < ends.length; j++) { const over = 13 - (ends[j].y - ends[j - 1].y); if (over > 0) { ends[j].y += over / 2; ends[j - 1].y -= over / 2 } }
  el.innerHTML = `<svg width="${W}" height="${H}" role="img" aria-label="${esc(p.x.name)}, last ${last} trading days, with its four averages"><defs><linearGradient id="${id}" x1="0" x2="0" y1="0" y2="1"><stop offset="0" stop-color="#fff" stop-opacity=".13"/><stop offset="1" stop-color="#fff" stop-opacity="0"/></linearGradient><clipPath id="${id}c"><rect y="-4" width="${W - R + 6}" height="${H - B + 8}"/></clipPath></defs>
    <g clip-path="url(#${id}c)" fill="none"><path class="fade" d="${draw('close')}V${H - B}H${x(0)}z" fill="url(#${id})"/>${AVGS.slice().reverse().map(k => `<path class="fade" d="${draw(k)}" stroke="var(${STYLE[k][0]})" stroke-width="${k === '10 EMA' ? .8 : 1.1}" stroke-dasharray="${STYLE[k][3]}" opacity=".72"/>`).join('')}<path class="${first ? 'draw' : ''}" pathLength="1" d="${draw('close')}" stroke="#fff" stroke-width="2" stroke-linejoin="round"/></g>
    ${ends.map(e => `<text class="fade" x="${W}" y="${e.y + 4}" text-anchor="end">${parseInt(e.k)}</text>`).join('')}<g class="at" visibility="hidden"><path stroke="#6e6e6e" d="M0 ${T - 6}V${H - B}"/><circle r="4" fill="#fff" stroke="#000" stroke-width="2"/></g></svg>`;
  const at = $('.at', el), dot = $('circle', at);
  el.onpointermove = el.onpointerdown = e => { const i = clamp(Math.round((e.clientX - el.getBoundingClientRect().left - x(0)) / (x(1) - x(0))), 0, last); at.setAttribute('visibility', 'visible'); at.setAttribute('transform', `translate(${x(i)} 0)`); dot.setAttribute('cy', y(v[i].close)); read(p, i === last ? null : i) };
  el.onpointerleave = el.onpointercancel = () => { at.setAttribute('visibility', 'hidden'); read(p) }; el.onpointerup = e => { if (e.pointerType !== 'mouse') el.onpointerleave() };
}

// ---------- market environment: the sectors ----------
// A line stands for SPY. From it a stream of dots runs out to where each sector is: to the right if it leads, to the left if it lags.
const flow = {rows: [], frame: 0, was: 0, clock: 0, on: true};
function sectors() {
  const list = P.main.map(t => S.get(t)).sort((a, b) => b.m3 - a.m3), most = Math.max(1, ...list.map(s => Math.abs(s.m3))), lead = list.filter(s => s.m3 >= 0), lag = list.filter(s => s.m3 < 0);
  const row = (s, side) => `<button class="${side}" data-open="${s.t}" aria-label="${esc(s.name)}, ${sign(s.m3)}% against SPY over 3 months"><b>${esc(s.name)}</b><span class="v">${sign(s.m3)}%</span></button>`;
  $('#flow').innerHTML = `<canvas aria-hidden="true"></canvas><h3>Leading<span>SPY</span></h3>${lead.map(s => row(s, 'lead')).join('') || '<p class="empty">No sector is ahead of SPY.</p>'}<h3 class="lag">Lagging</h3>${lag.map(s => row(s, 'lag')).join('') || '<p class="empty">No sector is behind SPY.</p>'}`;
  const els = $$('#flow button'); flow.rows = [...lead, ...lag].map((s, i) => ({el: els[i], dir: s.m3 >= 0 ? 1 : -1, part: Math.abs(s.m3) / most, gold: 0, dots: Array.from({length: Math.round(30 + 210 * Math.abs(s.m3) / most)}, () => ({p: Math.random(), lane: Math.random() * 2 - 1, r: .5 + 1.25 * Math.random() ** 2.5, v: .7 + .6 * Math.random()}))}));
  flow.canvas = $('#flow canvas'); flow.box = ''; flow.clock = calm ? 9 : 0; if (page === 'environment') sizeFlow();
}
function sizeFlow() {
  const box = $('#flow'), W = box.clientWidth, H = box.clientHeight, dpr = Math.min(3, devicePixelRatio || 1); if (!W || !flow.canvas) return;
  if (flow.box !== W + 'x' + H + 'x' + dpr) {
    flow.box = W + 'x' + H + 'x' + dpr; flow.canvas.width = W * dpr; flow.canvas.height = H * dpr; const g = flow.g = flow.canvas.getContext('2d'); g.setTransform(dpr, 0, 0, dpr, 0, 0); flow.W = W; flow.H = H;
    const room = W / 2 - 68; for (const r of flow.rows) { r.y = r.el.offsetTop + r.el.offsetHeight / 2; r.high = Math.min(17, r.el.offsetHeight * .36); r.len = Math.max(5, room * r.part); r.el.style.setProperty('--to', r.len.toFixed(1) + 'px') }
    const heads = $$('#flow h3'), end = flow.rows.at(-1); flow.top = heads[0].offsetTop + 30; flow.end = end.el.offsetTop + end.el.offsetHeight; flow.gap = [heads[1].offsetTop, heads[1].offsetTop + heads[1].offsetHeight];
  }
  paintFlow(0); runFlow();
}
function paintFlow(dt) {
  const {g, W, H, rows} = flow, mid = Math.round(W / 2) - .5; if (!g) return; g.clearRect(0, 0, W, H); flow.clock += dt; const hot = rows.find(r => r.hot), golds = ['--up', '--down'].map(v => css(v).match(/\w\w/g).map(h => parseInt(h, 16)));
  g.globalAlpha = .5; g.strokeStyle = '#fff'; g.lineWidth = 1; g.beginPath(); g.moveTo(mid, flow.top); g.lineTo(mid, flow.end); g.stroke();
  rows.forEach((r, i) => {
    const u = clamp((flow.clock - i * .045) / 1.15, 0, 1), len = r.len * (1 - (1 - u) ** 4), dim = hot && hot !== r ? .25 : 1, pace = (16 + 26 * r.part) * (r === hot ? 1.8 : 1); if (len < .5) return; r.gold = calm ? +(r === hot) : clamp(r.gold + (r === hot ? dt : -dt) / .2, 0, 1); g.fillStyle = `rgb(${golds[r.dir > 0 ? 0 : 1].map(v => { const plain = r.dir > 0 ? 255 : 154; return Math.round(plain + (v - plain) * r.gold) })})`;
    for (const d of r.dots) {
      d.p += dt * pace * d.v / r.len; if (d.p >= 1) { d.p %= 1; d.lane = Math.random() * 2 - 1 }
      g.globalAlpha = dim * (.2 + .8 * d.p ** 1.4); g.beginPath(); g.arc(mid + r.dir * d.p * len, r.y + d.lane * r.high * (1 - d.p) ** .8, d.r, 0, 6.283); g.fill();
    }
    g.globalAlpha = dim; g.beginPath(); g.arc(mid + r.dir * len, r.y, 3.4, 0, 6.283); g.fill();
  });
  g.globalAlpha = 1;
}
function runFlow() {
  if (calm || flow.frame || page !== 'environment' || !flow.on) return;
  flow.was = performance.now(); const step = now => { flow.frame = 0; if (page !== 'environment' || !flow.on) return; const dt = clamp((now - flow.was) / 1000, 0, .05); flow.was = now; paintFlow(dt); flow.frame = requestAnimationFrame(step) }; flow.frame = requestAnimationFrame(step);
}
new IntersectionObserver(([e]) => { flow.on = e.isIntersecting; runFlow() }).observe($('#flow'));
const point = b => { flow.rows.forEach(r => r.hot = r.el === b); if (calm) paintFlow(0) };
$('#flow').addEventListener('pointerover', e => point(e.pointerType === 'mouse' ? e.target.closest('button') : null)); $('#flow').addEventListener('pointerleave', () => point(null));

// ---------- setups ----------
// Two pages in the menu, each with a switch between its lists of stocks. A list's address is its name: #market-leaders.
const KINDS = new Map([
  ['plan', ['My plan', () => 'Stocks that pass every rule of your plan that a computer can check. Look at each chart yourself before you trust it.']],
  ['almost', ['One rule short', () => 'Strong stocks that miss a single rule of your plan. The hollow gold dot shows which one.']],
  ['gap', ['Episodic pivots', R => `Gapped up ${R.GAP_PCT}% or more in the last ${R.GAP_DAYS} trading days, on ${R.GAP_VOLUME}× usual volume or better, and still above that day’s low.`]],
  ['breakout', ['Breakouts', R => `Closed above a tight range, or a base of up to ${R.LONG_BASE / 21} months, in the last ${R.BREAKOUT_DAYS} days, on ${R.BREAKOUT_VOLUME}× usual volume or better, and still above it.`]],
  ['near', ['Near breakouts', R => `Ran up ${R.NEAR_CLIMB}% or more, have rested since, and are now within one normal day’s move of their buy point.`]],
  ['momentum', ['Momentum leaders', R => `The top ${100 - R.MOMENTUM_TOP}% by 1, 3 or 6-month gain, above their 50 SMA.`]],
  ['leader', ['Market leaders', R => `The strongest stocks in the strongest industries, within ${R.LEADER_FROM_HIGH}% of their 52-week highs.`]],
]);
const PAGES = {'My plan': ['plan', 'almost'], 'Qullamaggie setups': ['gap', 'breakout', 'near'], 'Momentum & market leaders': ['momentum', 'leader']};
const planned = k => k === 'plan' || k === 'almost';
const slug = k => KINDS.get(k)[0].toLowerCase().replaceAll(' ', '-');
$('#s-kind').innerHTML = [...KINDS].map(([k, [name]]) => `<a href="#${slug(k)}" data-kind="${k}">${name}<small></small></a>`).join('');
const SORTS = {
  best: ['Best first'], rs: ['Strongest first', s => -s.rs], near: ['Closest to its buy point', s => s.to_buy == null ? Infinity : Math.abs(s.to_buy)],
  day: ['Best day first', s => -s.day], report: ['Next to report', s => s.earnings ? at(s.earnings) : Infinity],
};
const FEW = 10; let kind = 'gap', sort = 'best', all = false, rows = [];
const daysTo = d => d ? Math.round((at(d) - new Date().setHours(12, 0, 0, 0)) / 864e5) : null;
const LOOK = {'Good to trade': 'good', 'Skip': 'line', 'At buy point': 'buy', 'Breaking out': 'line hot'}, tag = s => `<span class="tag ${LOOK[s] || ''}">${s}</span>`;
const say = n => `<div>${tag(n.verdict)}${n.now ? tag(n.now) : ''}</div><p>${esc(n.say)}</p>`;
const solid = t => esc(t).replace(/(\d-)(?=[a-z])/g, '$1\u2060');   // keeps 52-week on one line
const parts = (n, full) => ['trend', 'strength', 'earnings', 'breakout'].map(k => { const [good, state, ...text] = n[k];
  return `<li${good ? ' class="y"' : ''}><i class="dot"></i><b>${esc(state)}<span class="sr">, ${good ? 'in its favour' : 'not in its favour'}</span></b><p>${solid(text[+!!full]).replace(k === 'breakout' ? /\$[\d.]+/ : /$^/, '<strong>$&</strong>')}</p></li>` }).join('');
const shapes = t => { const h = P.shapes[t]; return h ? (h.vcp ? tag('VCP') : '') + (h.wedge ? tag('Wedge') : '') : '' };
const checks = r => `<ul class="checks">${r.rules.map(([name, ok, why]) => `<li class="${ok ? 'y' : ''}"><i class="dot"></i><b>${esc(name)}<span class="sr">, ${ok ? 'passes' : 'misses'}</span></b><p>${esc(why)}</p></li>`).join('')}</ul>`;
const ready = r => { const up = P.market.signs.filter(Boolean).length >= 2, no = r.rules.find(x => !x[1]), first = s => s[0].toLowerCase() + s.slice(1);
  const n = P.notes[r.t], view = n && !['Wait for the market', 'Good to trade'].includes(n.verdict) ? `<p class="mute">The portal’s own view is “${esc(n.verdict)}”: ${esc(n.say)}</p>` : '';
  return `<div>${tag(no ? 'One rule short' : up ? 'Passes' : 'Wait for the market')}${r.short ? tag('Short base') : ''}${shapes(r.t)}</div><p>${no ? `It misses “${first(no[0])}”: ${esc(no[2])}. ` : ''}The range top is <strong>$${price(r.top)}</strong>. Skip it above <strong>$${price(r.skip)}</strong>, which is 1 ADR higher.</p>${view}` };
function stock(s, i) {
  const n = P.notes[s.t], r = planned(kind) && P.setups[kind].find(x => x.t === s.t);
  return `<li data-t="${esc(s.t)}" style="--i:${i}"><div class="who"><div><h3><button data-open="${esc(s.t)}"><b>${esc(s.t)}</b>${esc(s.name)}</button></h3><p>${esc(n.does)}</p></div>
    <div class="px"><span class="${flash(s)}">${price(s.last)}</span>${pct(s.day)}${mini(P.minis[s.t])}</div></div><div><div class="say">${say(n)}</div><ul class="parts">${parts(n)}</ul></div></li>`.replace(/<div class="say">[^]*$/, x => r ? `<div class="say">${ready(r)}</div>${checks(r)}</div></li>` : x);
}
function setups(quiet) {
  const R = P.meta.rules, up = P.market.signs.filter(Boolean).length >= 2, by = SORTS[sort][1];
  $('#s-say').innerHTML = `The market is ${mood(up).toLowerCase()}. ${up ? '“Good to trade” means that a stock fits the rules, not that it will win.' : 'Even the best setups are better left alone until it turns.'}`;
  $('#s-writeups').hidden = $('#s-writeups').previousElementSibling.hidden = planned(kind);
  for (const a of $$('#s-kind a')) a.lastChild.textContent = num(P.setups[a.dataset.kind].length);
  $('#s-note').textContent = KINDS.get(kind)[1](R); rules();
  rows = P.setups[kind].map(r => S.get(r.t)); const few = all || rows.length <= FEW + 2; if (by) rows.sort((a, b) => by(a) - by(b)); $('#s-tools').hidden = !rows.length;
  $('#s-sort span').textContent = SORTS[sort][0]; $('#s-list').classList.toggle('still', !!quiet);
  $('#s-list').innerHTML = rows.slice(0, few ? rows.length : FEW).map(stock).join('') || `<li class="empty">${kind === 'plan' ? 'No stock passes your whole plan today. That is normal, and no reason to loosen it.' : 'No stock is in this list today.'}</li>`;
  $('#s-more').hidden = few; $('#s-more').textContent = `Show all ${rows.length}`;
}
$('#s-sort select').innerHTML = Object.entries(SORTS).map(([k, [name]]) => `<option value="${k}">${name}</option>`).join('');
$('#s-sort select').onchange = e => { sort = e.target.value; setups() };
function rules() {
  const R = P.meta.rules, traded = `a price of $${R.MIN_PRICE} to $${R.MAX_PRICE}, and $${R.MIN_DOLLAR_VOLUME / 1e6} million traded a day`, moves = `Average daily range (ADR) of at least ${R.MIN_ADR}%, ${traded}`;
  const list = l => `<ul>${l.map(x => `<li>${x}</li>`).join('')}</ul>`;
  const own = () => `<p>These are the rules of your breakout plan, version 30 December 2026, as far as numbers can check them:</p>${list(['Strong: in the top 2% by 1, 3 or 6-month gain', 'Big move: up 30% or more in the 3 months before the high', 'Rested: 5 full trading days to 2 months since the high. Under 2 weeks it is a short base, and a new high starts the count again', 'Tightening: the last 3 days moved less than the ADR', 'Higher lows: the later half of the rest has a low at or above that of the earlier half', 'Riding its averages: above the 10 EMA, 20 EMA and 50 SMA, with the first two rising', 'Right price: three shares fit in a fifth of your account'])}<p>Your plan is for paper trades. Its backtest showed no profit.</p>`;
  $('#s-rules').innerHTML = {plan: own, almost: own,
    leader: () => `<p>Every stock here passes all of these:</p>${list([`RS rating of ${R.LEADER_RS} or more, in one of the strongest ${100 - R.LEADER_GROUP}% of industries by the average RS rating of their stocks`, 'Above its 50 and 200 SMA, with the 50 rising and above the 200', `Within ${R.LEADER_FROM_HIGH}% of its 52-week high`, moves])}`,
    near: () => `<p>Every stock here passes all of these:</p>${list([`Gained ${R.NEAR_CLIMB}% or more within 3 months, and rested for ${R.BASE_MIN_BARS} to ${R.LONG_BASE} trading days since its high`, `No more than ${R.NEAR_TO_BUY} ADR to go to its buy point`, `RS rating of ${R.BREAKOUT_MIN_RS} or more, above its 50 SMA, and holding near or above the 21 EMA`, moves])}
      <p>The buy point is the high of the current tight range (5 to 15 days inside 2 ADRs). Without one, it is the high of the last 50 days, once that is at least 5 days old.</p>`,
    breakout: () => `<p>Every stock here has ${traded}. Breakouts also need an RS rating of ${R.BREAKOUT_MIN_RS} or more and a price above the 50 SMA. A range is tight if it held within 2 average daily ranges for 5 to 15 days.</p>`,
  }[kind]?.() ?? `<p>Every stock here has ${traded}.</p>`;
  $('#s-writeups').innerHTML = `<p>They are written from prices and Yahoo’s earnings figures each time the page updates, and don’t read the news. A filled dot counts in the stock’s favour. “Good to trade” means an uptrend, an RS rating of ${R.MIN_RS} or more or a recent gap, an ADR of at least ${R.MIN_ADR}%, no more than ${R.MAX_TO_BUY} ADRs to the buy point, no earnings report within ${R.REPORT_DAYS} days, and a bullish market.</p>
    <p>When a breakout is likely comes from 160,000 past cases since 2022. It is the time by which at least half of the strong stocks that close to their buy point had closed above it. Of those that did, 57% were still above it two weeks later.</p>
    <p>Breaking out is not the same as making money. In a test on five years of prices, buying breakouts by fixed rules won fewer than 1 in 3 trades and lost money, and episodic pivots about broke even. So use the lists to find charts, not as signals.</p>`;
}

// ---------- the strongest and weakest single stocks, under the themes ----------
function leading() {
  const G = P.leaders.stocks;
  $('#l-say').textContent = `The strongest and weakest liquid stocks against SPY over 3 months. ${G.leading[0]} leads, ${G.lagging[0]} trails.`;
  $('#l-sides').innerHTML = ['leading', 'lagging'].map(side => { const all = G[side].flatMap(t => P.paths[t]), lo = Math.min(0, ...all), hi = Math.max(0, ...all), y = v => 3 + (hi - v) / (hi - lo || 1) * 46, lead = side === 'leading';
    return `<div class="${lead ? 'lead' : 'lag'}"><h3>${lead ? 'Strongest' : 'Weakest'}</h3>` + G[side].map((t, i) => { const s = S.get(t), p = P.paths[t], line = path(p.map((v, j) => [j * 200 / (p.length - 1), y(v ?? 0)]));
      return `<button data-open="${esc(t)}" style="--i:${i}"><span><b>${esc(t)}</b><small>${esc(s.name)}</small></span><svg class="wipe" viewBox="0 0 200 52" preserveAspectRatio="none" aria-hidden="true"><path d="${line}V${y(0)}H0z" fill="currentColor" opacity=".12"/><path d="M0 ${y(0)}H200" stroke="var(--edge)" vector-effect="non-scaling-stroke"/><path d="${line}" stroke="currentColor" stroke-width="1.75" fill="none" vector-effect="non-scaling-stroke"/></svg><span class="v">${pct(s.m3, Math.abs(s.m3) >= 100 ? 0 : 1)}</span></button>` }).join('') + '</div>' }).join('');
}

// ---------- themes ----------
let turn = 'All';
seg($('#h-kind'), ['All', 'Heating up', 'Cooling down'], turn, k => { turn = k; themes() });
function themes() {
  const all = P.themes, want = {All: null, 'Heating up': 1, 'Cooling down': -1}[turn], list = all.filter(h => want == null || h.turn === want), open = new Set($$('#h-list [aria-expanded=true]').map(b => b.dataset.theme)); if (!all.length) return;
  const hot = all.filter(h => h.turn > 0), names = l => l.map(h => h.name).join(', ').replace(/, ([^,]*)$/, ' and $1');
  $('#h-say').textContent = `${all.length} groups of stocks that tend to move together, the strongest first. ${all[0].name} leads.${hot.length ? ` ${names(hot.slice(0, 3))} ${hot.length > 1 ? 'are' : 'is'} heating up.` : ''}`;
  const lo = Math.min(...all.flatMap(h => h.path)), hi = Math.max(...all.flatMap(h => h.path)), y = v => 3 + (hi - v) / (hi - lo || 1) * 38;
  $('#h-list').innerHTML = list.map((h, i) => { const line = path(h.path.map((v, j) => [j * 200 / (h.path.length - 1), y(v ?? 0)])), on = open.has(h.name);
    return `<li style="--i:${Math.min(i, 20)}"><button data-theme="${esc(h.name)}" aria-expanded="${on}"><span class="no">${all.indexOf(h) + 1}</span><span class="hn"><b>${esc(h.name)}</b>${h.turn ? `<em class="${h.turn > 0 ? 'up' : 'dn'}">${h.turn > 0 ? 'Heating up' : 'Cooling down'}</em>` : ''}<small>${h.n} stocks, ${h.high} near ${h.high === 1 ? 'its' : 'their'} high</small></span>
      <svg viewBox="0 0 200 44" preserveAspectRatio="none" aria-hidden="true"><path d="M0 ${y(0)}H200" stroke="var(--edge)" vector-effect="non-scaling-stroke"/><path d="${line}" stroke="${h.m3 >= 0 ? '#fff' : '#9a9a9a'}" stroke-width="1.6" fill="none" vector-effect="non-scaling-stroke"/></svg>
      <span class="n xs"><small>Above 50 SMA</small>${Math.round(h.above)}%</span><span class="n"><small>1 month</small>${pct(h.m1)}</span><span class="n"><small>3 months</small>${pct(h.m3)}</span></button>
      <div class="of"${on ? '' : ' hidden'}>${h.stocks.map(([t, v]) => S.has(t) ? `<button data-open="${esc(t)}"><b>${esc(t)}</b>${pct(v, 0)}</button>` : `<span title="Outside the price range of the page"><b>${esc(t)}</b>${pct(v, 0)}</span>`).join('')}</div></li>` }).join('') || `<li class="empty">No theme is ${turn.toLowerCase()} today.</li>`;
  $('#h-rules').innerHTML = `<p>The lists of stocks were put together by hand in January 2027, and a stock can be in more than one. Every figure is the middle stock of the theme against SPY, so one big winner can’t carry it. The order adds up its rank over 1 month and over 3.</p><p>“Heating up” means that a theme ranks at least ${P.meta.rules.THEME_TURN} places higher over 1 month than over 3, and is ahead of SPY. “Cooling down” is the reverse, for one that is ahead over 3 months.</p><p>A strong theme tells you where to look, not what will happen. In a test on the past 10 years, with these same lists, the strongest fifth did only 0.3% a month better than the average theme over the next month, which could be luck. Themes that were heating up did no better at all. Also, and several stocks from one theme are closer to one big trade than to several.</p>`;
}
$('#h-list').addEventListener('click', e => { const b = e.target.closest('[data-theme]'); if (!b) return; const on = b.getAttribute('aria-expanded') !== 'true'; b.setAttribute('aria-expanded', on); b.nextElementSibling.hidden = !on });

// ---------- candle charts (TradingView Lightweight Charts) ----------
const off = new Set(), RANGES = {'3M': 63, '6M': 126, '1Y': 252, '2Y': 600};
const library = () => self.LightweightCharts ? null : new Promise((ok, no) => { const s = $('#lw'); s.addEventListener('load', ok); s.addEventListener('error', no) });
function weekly(d) {
  const out = []; let key;
  for (const b of d) { const t = at(b.time); t.setDate(t.getDate() - (t.getDay() + 6) % 7); const k = t.toDateString(), w = out.at(-1);
    if (k !== key) { out.push({...b}); key = k } else { w.high = Math.max(w.high, b.high); w.low = Math.min(w.low, b.low); w.close = b.close; w.volume += b.volume } }
  return out;
}
const candles = {
  el: $('#c-chart'), range: '6M', frame: 'Daily',
  async show(t, levels) {
    this.t = t; this.levels = levels; let d, spy;
    try { [d, spy] = await Promise.all([bars(t), bars('SPY'), library()]) }
    catch { if (this.t === t) { this.drop(); this.el.innerHTML = '<p class="empty">This chart could not be loaded. Check your connection, then select it again.</p>' } return }
    if (this.t !== t) return; this.daily = d; this.spy = spy; this.draw();
  },
  drop() { this.chart?.remove(); this.chart = null; this.el.innerHTML = '' },
  draw() {
    if (!this.daily || !this.el.clientWidth) return; this.drop(); const LW = self.LightweightCharts;
    const w = this.frame === 'Weekly', d = this.d = w ? weekly(this.daily) : this.daily, up = css('--candle-up'), dn = css('--candle-dn');
    const read = this.read = document.createElement('div'), plot = document.createElement('div'); read.className = 'read'; plot.className = 'plot'; this.el.append(read, plot);
    const ch = this.chart = LW.createChart(plot, {autoSize: true, layout: {background: {color: '#000'}, attributionLogo: false, textColor: css('--quiet'), fontSize: 12, fontFamily: 'Geist, system-ui, sans-serif', panes: {separatorColor: css('--line'), enableResize: false}},   // the footer carries TradingView's notice and link
      grid: {vertLines: {visible: false}, horzLines: {color: '#121212'}}, rightPriceScale: {borderVisible: false}, timeScale: {borderVisible: false, rightOffset: 4, minBarSpacing: 1},
      crosshair: {mode: 0, vertLine: {color: '#5c5c5c', labelBackgroundColor: '#333'}, horzLine: {color: '#5c5c5c', labelBackgroundColor: '#333'}}, handleScroll: {vertTouchDrag: false}});
    const k = ch.addSeries(LW.CandlestickSeries, {upColor: up, wickUpColor: up, borderVisible: false, downColor: dn, wickDownColor: dn, priceLineVisible: false, priceFormat: {type: 'custom', minMove: .01, formatter: v => num(v, v >= 1000 && Math.abs(v - Math.round(v)) < .005 ? 0 : 2)}}); k.setData(d); k.priceScale().applyOptions({scaleMargins: {top: .06, bottom: .2}});
    if (d.some(b => b.volume)) { const v = ch.addSeries(LW.HistogramSeries, {priceScaleId: '', priceFormat: {type: 'volume'}, lastValueVisible: false, priceLineVisible: false}); v.priceScale().applyOptions({scaleMargins: {top: .86, bottom: 0}}); v.setData(d.map(b => ({time: b.time, value: b.volume, color: b.close >= b.open ? '#4a4a4a' : '#2a2a2a'}))) }
    const set = w ? [['10-week', 'sma', 10, ...STYLE['50 SMA']], ['40-week', 'sma', 40, ...STYLE['200 SMA']]] : P.meta.averages.map(a => [...a, ...STYLE[a[0]]]);
    this.lines = set.map(([name, kind, n, c, width, style, dash]) => { const s = ch.addSeries(LW.LineSeries, {color: css(c), lineWidth: width, lineStyle: style, visible: !off.has(name), lastValueVisible: false, priceLineVisible: false, crosshairMarkerVisible: false, ...(kind === 'sma' && {autoscaleInfoProvider: () => null})}); s.setData(average(d, kind, n)); return {name, c, dash, width, s} });
    for (const [at, title, color] of this.levels) if (at) k.createPriceLine({price: at, color, lineWidth: 1, lineStyle: 3, axisLabelVisible: true, axisLabelColor: color, axisLabelTextColor: '#000', title});
    const m = new Map((w ? weekly(this.spy) : this.spy).map(b => [b.time, b.close])), line = d.filter(b => m.has(b.time)), base = line.length && line[0].close / m.get(line[0].time);
    const r = ch.addSeries(LW.LineSeries, {color: css('--text'), lineWidth: 2, priceLineVisible: false, lastValueVisible: false, priceFormat: {type: 'price', precision: 0, minMove: 1}}, 1); r.setData(line.map(b => ({time: b.time, value: b.close / m.get(b.time) / base * 100}))); ch.panes()[1].setHeight(86);
    if (!w && P.shapes[this.t]) replay.shape(ch, P.shapes[this.t], d.length - 1, i => d[i].time);
    ch.subscribeCrosshairMove(p => this.say(p)); this.say(); this.zoom();
  },
  say(p) {
    const d = this.d, i = p?.time ? d.findIndex(z => z.time === p.time) : -1, b = d.at(i), prev = i < 0 ? d.at(-2) : d[i - 1];
    this.read.innerHTML = `<span class="ohlc">${this.frame === 'Weekly' ? 'Week of ' : ''}${day(b.time)}&ensp;<b>${price(b.close)}</b>&ensp;${prev ? pct((b.close / prev.close - 1) * 100) : ''}</span>`
      + this.lines.map(l => `<button data-line="${l.name}" aria-pressed="${!off.has(l.name)}" title="Show or hide"><svg width="20" height="6"><path d="M0 3H20" stroke="var(${l.c})" stroke-width="${l.width}" stroke-dasharray="${l.dash}"/></svg>${l.name}</button>`).join('') + '<span class="mute">Lower line: price against SPY</span>';
  },
  zoom() { const n = Math.min(this.d.length, Math.ceil(RANGES[this.range] / (this.frame === 'Weekly' ? 5 : 1))); this.chart?.timeScale().setVisibleLogicalRange({from: this.d.length - n, to: this.d.length + 3}) },
};
candles.el.addEventListener('click', e => { const b = e.target.closest('[data-line]'); if (!b) return; const k = b.dataset.line; off.has(k) ? off.delete(k) : off.add(k); candles.lines.find(q => q.name === k).s.applyOptions({visible: !off.has(k)}); candles.say() });

// ---------- the card with one stock's chart ----------
let card = null, deck = [];
$('#c-prev').innerHTML = icon('M15 5l-7 7 7 7'); $('#c-next').innerHTML = icon('M9 5l7 7-7 7'); $('#c-close').innerHTML = icon('M6 6l12 12M18 6L6 18');
seg($('#c-frame'), ['Daily', 'Weekly'], 'Daily', f => { candles.frame = f; candles.draw() }); seg($('#c-range'), Object.keys(RANGES), '6M', r => { candles.range = r; candles.zoom() });
function openCard(t, tickers) {
  const s = S.get(t); if (!s) return; if (tickers) deck = tickers; card = t; const n = P.notes[t], i = deck.indexOf(t), many = deck.length > 1 && i >= 0;
  const hits = Object.entries(P.setups).flatMap(([k, l]) => l.filter(r => r.t === t).map(r => [k, r])), broke = hits.find(([, r]) => r.level)?.[1].level;
  const tags = hits.map(([k, r]) => tag({plan: 'Passes your plan', almost: 'One rule short of your plan', leader: 'Market leader', near: 'Near breakout', breakout: 'Breakout', gap: 'Episodic pivot', momentum: 'Momentum leader'}[k] + (r.level ? ` at ${price(r.level)}` : r.gap ? ' ' + pct(r.gap) : ''))).join('') + shapes(t);
  $('#c-name').innerHTML = s.kind === 'index' ? esc(s.name) : `${esc(t)}<span>${esc(s.name)}</span>`;
  $('#c-sub').innerHTML = `<b>${price(s.last)}</b>${pct(s.day, 2)}${n?.does || s.group ? `<span>${esc(n?.does || s.group)}</span>` : ''}${tags}`; $('#c-prev').hidden = $('#c-next').hidden = !many;
  const small = (v, x) => `${v} <small>${x}</small>`, left = daysTo(s.earnings), facts = s.kind === 'stock'
    ? [['Buy point', s.buy == null ? none : small(price(s.buy), buyGap(s))], ...n ? [['Next report', left == null || left < 0 ? '<span class="mute">Not known</span>' : left <= P.meta.rules.REPORT_DAYS ? small(day(s.earnings), ['today', 'tomorrow'][left] || `in ${left} days`) : day(s.earnings)]] : [['Against SPY', small(pct(s.m3), '3 months')], ['RS rating', s.rs ?? 'n/a']],
      ['Daily range', s.adr == null ? 'n/a' : s.adr.toFixed(1) + '%'], [P.meta.live ? 'Est. volume' : 'Volume', s.volx == null ? 'n/a' : small(s.volx.toFixed(1) + '×', 'usual')]]
    : [...(s.m3 == null ? [] : [['Against SPY', small(pct(s.m3), '3 months')]]), ...AVGS.map(k => ['From ' + k, pct(s[k])])];
  $('#c-facts').innerHTML = facts.map(([k, v]) => `<div><dt>${k}</dt><dd>${v}</dd></div>`).join('');
  $('#c-both').classList.toggle('noted', !!n); $('#c-say').innerHTML = (n ? say(n) : '') + (P.shapes[t] ? `<p class="shape">${esc(replay.tell(P.shapes[t]))} It is only a label: in a 10-year test these shapes did no better than other setups.</p>` : ''); $('#c-parts').innerHTML = n ? parts(n, true) : '';
  const own = [...P.setups.plan, ...P.setups.almost].find(r => r.t === t); calculator(own, s);
  if (!$('#card').open) { $('#card').showModal(); $('#card').focus() } candles.show(t, [own ? [own.top, 'Range top', '#fff'] : [s.buy, 'Buy point', '#fff'], [broke, 'Breakout', '#a6a6a6']]); if (many) for (const n of [deck[i + 1], deck[i - 1]]) if (n) bars(n).catch(() => {});
}
// The order of the plan, worked out from what only the owner can read off a chart at 10:30.
function calculator(r, s) {
  const box = $('#c-plan'); box.hidden = !r; if (!r) return box.innerHTML = '';
  let cash = ''; try { cash = localStorage.getItem('account') || '' } catch { /* private window */ }
  const field = (k, label, v = '') => `<label>${label}<input type="text" inputmode="decimal" autocomplete="off" data-k="${k}" value="${esc(v)}"></label>`;
  box.innerHTML = `<h3>Your 10:30 order</h3><div class="fields">${field('high', '9:30–10:00 high')}${field('low', 'Low so far')}${field('now', 'Price, if already above')}${field('account', 'Account, $', cash)}</div><p class="out" aria-live="polite"></p>`;
  const out = $('.out', box), tell = () => {
    const v = Object.fromEntries($$('input', box).map(i => [i.dataset.k, parseFloat(i.value.replace(/[$,\s]/g, '')) || 0])); try { v.account ? localStorage.setItem('account', v.account) : localStorage.removeItem('account') } catch { /* private window */ }
    if (!v.high || !v.low) return out.innerHTML = `The range top is $${price(r.top)}. Fill in the first two at 10:30 am Eastern. Your account size stays in this browser.`;
    const o = planOrder({top: r.top, adr: s.adr, ...v}); if (!o) return out.textContent = 'Check the prices: the low can’t be above the high or the price.';
    out.innerHTML = (o.skip.length ? `<b class="dn">Skip today</b>, because ${o.skip.join(', and ')}.<br>` : P.market.signs.filter(Boolean).length < 2 ? '<b class="dn">No new buys</b> while the market is bearish. For practice:<br>' : '') + (o.already ? `Buy at <b>$${price(o.limit)}</b>` : `Buy above <b>$${price(o.level)}</b>, pay at most <b>$${price(o.limit)}</b>`) + `, stop at <b>$${price(o.stop)}</b>.` + (o.shares == null ? ' Add your account size for the number of shares.' : ` <b>${plural(o.shares, 'share')}</b>, $${price(o.shares * o.limit)} in all, with $${price(o.shares * o.risk)} at risk.`);
  };
  box.oninput = tell; tell();
}
const step = by => { const i = deck.indexOf(card); if (deck.length > 1) openCard(deck[(i + by + deck.length) % deck.length]) };
$('#c-prev').onclick = () => step(-1); $('#c-next').onclick = () => step(1); $('#c-close').onclick = () => $('#card').close();
$('#card').onclick = e => { if (e.target === e.currentTarget) e.target.close() };
$('#card').onclose = () => { if ($('#card').open) return; card = null; candles.t = candles.daily = null; candles.drop() };

// ---------- the search bar ----------
{
  const q = $('#q'), list = $('#hits'); let hits = [], on = 0;
  const mark = () => { [...list.children].forEach((li, i) => li.setAttribute('aria-selected', i === on)); hits.length ? q.setAttribute('aria-activedescendant', 'hit' + on) : q.removeAttribute('aria-activedescendant') };
  const close = () => { list.hidden = true; q.setAttribute('aria-expanded', false) };
  const look = () => {
    const s = q.value.trim(); if (!s) return close(); const T = s.toUpperCase(), n = plain(s), most = clamp(Math.floor((innerHeight - q.getBoundingClientRect().bottom - 32) / 40), 2, 6);
    hits = names.map(([t, name, o], i) => [t === T ? 0 : t && t.startsWith(T) ? 1 : name.startsWith(n) ? 2 : name.includes(' ' + n) ? 3 : n.length > 2 && name.includes(n) ? 4 : 9, i, o]).filter(x => x[0] < 9).sort((a, b) => a[0] - b[0] || a[1] - b[1]).slice(0, most).map(x => x[2]); on = 0;   // the most traded come first
    list.innerHTML = hits.map((h, i) => `<li id="hit${i}" role="option"><b>${h.kind === 'index' ? 'Index' : esc(h.t)}</b><span>${esc(h.name)}</span><i>${h.day == null ? '' : pct(h.day)}</i></li>`).join('') || `<li role="presentation" style="display:block;height:auto;cursor:auto"><p>${P ? `No match. Search covers US stocks with $${P.meta.rules.MIN_DOLLAR_VOLUME / 1e6} million traded a day, priced $${P.meta.rules.MIN_PRICE} to $${P.meta.rules.MAX_PRICE}, and sector funds.` : 'Still loading prices.'}</p></li>`;
    list.hidden = false; q.setAttribute('aria-expanded', true); mark();
  };
  const pick = i => { const h = hits[i]; if (!h || list.hidden) return; q.value = ''; close(); q.blur(); openCard(h.t, [h.t]) };
  q.oninput = look; q.onfocus = look; q.onblur = close;
  q.onkeydown = e => { if (e.key === 'Escape') { q.value ? (q.value = '', close()) : q.blur() } if (e.key === 'Enter') { e.preventDefault(); pick(on) } const by = {ArrowDown: 1, ArrowUp: -1}[e.key]; if (by && hits.length && !list.hidden) { e.preventDefault(); on = (on + by + hits.length) % hits.length; mark() } };
  list.onpointerdown = e => e.preventDefault(); list.onclick = e => { const li = e.target.closest('li'); if (li) pick([...list.children].indexOf(li)) }; list.onpointermove = e => { const li = e.target.closest('li'); if (li && hits.length) { on = [...list.children].indexOf(li); mark() } };
}

// ---------- the menu ----------
{
  const b = $('#menu>button'), list = $('#pages'), set = on => { b.setAttribute('aria-expanded', on); list.classList.toggle('open', on) }, isOpen = () => list.classList.contains('open');
  let aside = false;   // a tap on the page beside the open menu only closes the menu
  addEventListener('pointerdown', e => { aside = isOpen() && !e.target.closest('#top'); if (isOpen() && !e.target.closest('#menu')) set(false) });
  addEventListener('click', e => { if (aside && e.detail) { e.preventDefault(); e.stopPropagation() } aside = false }, true);
  b.onclick = () => set(!isOpen()); list.onclick = e => { if (e.target.closest('a')) { set(false); b.focus({preventScroll: true}) } };
  addEventListener('keydown', e => { if (!isOpen()) return; if (e.key === 'Escape') { set(false); b.focus() } const items = $$('a', list), i = items.indexOf(document.activeElement), by = {ArrowDown: 1, ArrowUp: -1}[e.key]; if (by) { e.preventDefault(); items[i < 0 ? by > 0 ? 0 : items.length - 1 : (i + by + items.length) % items.length].focus() } });
}
$('#home').innerHTML = `<svg width="22" height="22" viewBox="0 0 22 22" aria-hidden="true">${[[8.6, 14, .95], [6.3, 11, .62]].map(([r, n, size]) => Array.from({length: n}, (_, i) => { const a = (i + (n === 11 ? .4 : 0)) / n * 6.283; return `<circle cx="${(11 + r * Math.cos(a)).toFixed(2)}" cy="${(11 + r * Math.sin(a)).toFixed(2)}" r="${(size * (.8 + .4 * ((i * 7) % 5) / 4)).toFixed(2)}"/>` }).join('')).join('')}</svg>`;   // the o of Portal

// ---------- which page is showing ----------
const TITLES = {environment: 'Market environment', themes: 'Themes', trainer: 'Replay Trainer', 'home-runs': 'Home runs', 'entry-practice': 'Entry practice'};
const DRILLS = {trainer: [() => trainer, 'm-quiz', 'A real chart, stopped the evening before you would have to decide. Its name and dates stay hidden until you have.'], 'home-runs': [() => homeRuns, 'm-home', 'The biggest winners that followed your rules, one step at a time. Then a trade that looked the same and failed.'],
  'entry-practice': [() => entry, 'm-entry', 'The morning of a real breakout on 5-minute bars, and the order your plan asks for at 10:30.']};
const OLD = {market: 'environment', indexes: 'environment', 'breadth-history': 'environment', setups: 'episodic-pivots', stocks: 'episodic-pivots', swing: 'episodic-pivots', top: 'episodic-pivots', scanner: 'episodic-pivots',
  'top-10': 'episodic-pivots', 'inside-days': 'episodic-pivots', 'near-breakout': 'near-breakouts', 'sector-ranking': 'environment', rotation: 'themes', sectors: 'environment', leading: 'themes'};   // links to earlier versions of the site
let page = null;
function route() {
  let h = location.hash.slice(1).replace(/^setups\//, ''); h = OLD[h] || h; const list = [...KINDS.keys()].find(k => slug(k) === h), next = list || h in TITLES ? h : 'home'; if (next === page) return; page = next; tip.hidden = true;
  const [title, lists] = Object.entries(PAGES).find(([, l]) => l.includes(list)) ?? [TITLES[page]], view = list ? 'setups' : page in DRILLS ? 'trainer' : page, link = '#' + (list ? slug(lists[0]) : view);
  document.documentElement.classList.toggle('home', page === 'home'); document.title = title ? `${list ? KINDS.get(list)[0] : title}, Market Portal` : 'Market Portal';
  for (const id of ['environment', 'setups', 'themes', 'trainer']) $('#v-' + id).hidden = id !== view;
  for (const a of $$('#pages a')) a.hash === link ? a.setAttribute('aria-current', 'page') : a.removeAttribute('aria-current');
  if (list) {
    kind = list; all = false; $('#s-title').textContent = title; if (P) setups();
    for (const a of $$('#s-kind a')) { a.hidden = !lists.includes(a.dataset.kind); a.dataset.kind === kind ? a.setAttribute('aria-current', 'page') : a.removeAttribute('aria-current') }
  }
  scrollTo(0, 0);
  if (page === 'home') { greet(); front(P?.meta ?? NOW, P?.market.indexes.map(i => [i.name, i.day]) ?? NOW.indexes); frontPage.show().catch(e => { console.error(e); document.body.classList.add('bare') }) } else frontPage.hide();
  for (const [k, [drill, box]] of Object.entries(DRILLS)) { $('#' + box).hidden = k !== page; if (k !== page) drill().hide() }
  if (page in DRILLS) { $('#t-what').textContent = DRILLS[page][2]; for (const a of $$('#t-nav a')) a.hash === '#' + page ? a.setAttribute('aria-current', 'page') : a.removeAttribute('aria-current'); DRILLS[page][0]().show() }
  if (P) visible();
}
addEventListener('hashchange', route);
// Charts are drawn when their page is showing, because they need its real size.
function visible() { if (page === 'environment') { panels.forEach(plot); sizeFlow() } }

// ---------- clicks and keys anywhere ----------
document.addEventListener('click', async e => {
  const b = e.target.closest('button,a,li[data-t]'); if (!b) return;
  if (b.id === 's-more') { all = true; setups(true); return $$('#s-list h3 button')[FEW].focus({preventScroll: true}) }
  if (b.id === 's-copy') { try { await navigator.clipboard.writeText(rows.map(s => s.t).join(',')); toast(`Copied ${plural(rows.length, 'ticker')}, ready to paste into TradingView`) } catch { toast('This browser blocked copying') } return }
  const open = b.dataset.open || b.dataset.t; if (!open || b.dataset.t && getSelection().toString()) return; tip.hidden = true; const box = b.closest('.sides>div,#flow,#e-indexes,.of');
  $('#card').style.transformOrigin = `${e.clientX || innerWidth / 2}px ${e.clientY || innerHeight / 2}px`;
  openCard(open, b.closest('#s-list') ? rows.map(s => s.t) : box ? $$('[data-open]', box).map(x => x.dataset.open) : [open]);
});
document.addEventListener('pointerover', e => { const i = e.target.closest?.('[data-tip]'); if (i) showTip(e, i); else tip.hidden = true });
addEventListener('keydown', e => {
  if (/INPUT|TEXTAREA/.test(e.target.tagName) || e.metaKey || e.ctrlKey || e.altKey) return;
  if ($('#card').open) { if (e.key === 'ArrowRight') step(1); else if (e.key === 'ArrowLeft') step(-1); else return; e.preventDefault() }
  else if (e.key === '/') { e.preventDefault(); $('#q').focus() }
});

// ---------- start, and pick up new prices without a reload ----------
function render(fresh) {
  const M = P.meta;
  environment(); sectors(); setups(fresh); leading(); themes(); if (page === 'home') front(M, P.market.indexes.map(i => [i.name, i.day]));
  $('#foot').innerHTML = `<span class="asof"></span>. ${M.stocks < M.wanted * .95 ? `Only ${num(M.stocks)} of ${num(M.wanted)} stocks loaded. ` : ''}From Yahoo Finance, may be delayed. Index members from Wikipedia, other listings from Nasdaq Trader. For research, not advice. Charts by <a href="https://www.tradingview.com/">TradingView</a> Lightweight Charts™, Copyright © 2026 TradingView, Inc.`;
  stamp(M); visible(); if (card) openCard(card);
}
async function load(fresh) { take(await json('data.json')); render(fresh) }
async function check() { if (document.hidden || !P) return; stamp(P.meta); try { const v = await json('version.json'); if (v.built !== P.meta.built) { await load(true); toast('Prices updated') } } catch { /* offline: try again next time */ } }
route();
load().catch(e => { console.error(e); for (const id of ['e-say', 's-note', 'h-say']) $('#' + id).textContent = 'The prices could not be loaded. Reload the page to try again.' });
setInterval(check, 120000); document.addEventListener('visibilitychange', check);
let resized; new ResizeObserver(() => { clearTimeout(resized); resized = setTimeout(() => { if (P) visible() }, 80) }).observe($('main')); document.fonts?.ready.then(() => { if (P) { flow.box = ''; visible() } });
}
