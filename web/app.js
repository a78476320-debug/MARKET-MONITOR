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
let P, S = new Map(), files = {}, seen = new Map();

async function json(url) { const r = await fetch(url, {cache: 'no-cache'}); if (!r.ok) throw Error(`${url}: ${r.status}`); return r.json() }
function take(fresh) {
  seen = new Map([...S].map(([t, s]) => [t, s.last])); P = fresh; S = new Map(); files = {};
  for (const r of P.stocks.rows) { const o = {kind: 'stock'}; P.stocks.cols.forEach((c, i) => o[c] = r[i]); S.set(o.t, o) }
  for (const [t, r] of Object.entries(P.sectors)) S.set(t, {...r, kind: 'fund'});
  for (const r of P.market.indexes) S.set(r.t, {t: r.t, name: r.name, last: r.last, day: r.day, kind: 'index', ...Object.fromEntries(r.avgs.map(a => [a.label, a.gap]))});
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
  tip.textContent = s; tip.hidden = false; const w = tip.offsetWidth;
  tip.style.left = Math.max(4, e.clientX + 14 + w > innerWidth ? e.clientX - w - 14 : e.clientX + 14) + 'px'; tip.style.top = Math.max(4, e.clientY - tip.offsetHeight - 10) + 'px';
}
let toasting; function toast(s) { const t = $('#toast'); t.textContent = s; t.hidden = false; clearTimeout(toasting); toasting = setTimeout(() => t.hidden = true, 3200) }
const path = pts => pts.map((p, i) => (i ? 'L' : 'M') + p[0].toFixed(1) + ' ' + p[1].toFixed(1)).join('');

// ---------- home: the index line ----------
// The line draws the last three months, and on the first run the sector bubbles grow in step with it.
// Pointing at the line takes both back to that day.
const PLAY = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8 5v14l11-7z"/></svg>', PAUSE = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 5h3.5v14H7zM13.5 5H17v14h-3.5z"/></svg>';
const SHORT = {'Nasdaq Composite': 'Nasdaq', 'S&P MidCap 400': 'MidCap 400'}, BRIEF = {'Nasdaq Composite': 'Nasdaq', 'Russell 2000': 'Russell', 'S&P MidCap 400': 'MidCap'}, FIRST = 5400, NEXT = 1700, HOLD = 6500;
const tape = {i: 0, day: 0, clock: 0, wave: 0, drawing: true, first: true, playing: !calm, scrub: null, lines: null, frame: 0, was: 0};
const lastDay = () => P.against.dates.length - 1;
async function loadTape() {
  const built = P.meta.built, n = P.against.dates.length;
  const lines = await Promise.all(P.market.indexes.map(async x => { const d = await bars(x.t), m = new Map(average(d, 'sma', 50).map(p => [p.time, p.value])); return {...x, v: d.slice(-n).map((b, j) => ({time: b.time, close: b.close, was: d[d.length - n + j - 1]?.close, avg: m.get(b.time)}))} }));
  if (built !== P.meta.built) return; tape.lines = lines; if (calm || !tape.first) { tape.drawing = false; tape.day = lastDay() } plot(); startHome();
}
function plot() {
  const el = $('#q-chart'), W = el.clientWidth, H = el.clientHeight; if (!W || !tape.lines) return; tape.box = W + 'x' + H;
  const L = tape.lines[tape.i], v = L.v, all = v.flatMap(p => [p.close, p.avg]).filter(Boolean), lo = Math.min(...all), hi = Math.max(...all), R = 60, T = 14, B = 30, last = v.length - 1;
  const x = i => 7 + i * (W - R - 7) / last, y = q => T + (hi - q) / (hi - lo || 1) * (H - T - B), line = path(v.map((p, i) => [x(i), y(p.close)])), end = v[last];
  tape.x = x; tape.y = y; const every = Math.ceil(last / 3); let dates = ''; for (let i = Math.round(every / 2); i < last; i += every) dates += `<text x="${x(i)}" y="${H - 6}" text-anchor="middle">${day(v[i].time)}</text>`;
  const old = $('svg', el); if (old && el.dataset.shown !== L.t && !calm) { old.classList.add('leaving'); old.removeAttribute('role'); setTimeout(() => old.remove(), 340) } else old?.remove(); el.dataset.shown = L.t;
  el.insertAdjacentHTML('beforeend', `<svg width="${W}" height="${H}" role="img" aria-label="${esc(L.name)}, last ${last} trading days, with its 50-day average"><defs><linearGradient id="g${tape.i}" x1="0" x2="0" y1="0" y2="1"><stop offset="0" stop-color="#fff" stop-opacity=".2"/><stop offset="1" stop-color="#fff" stop-opacity="0"/></linearGradient><clipPath id="k${tape.i}"><rect height="${H}" width="0"/></clipPath></defs>
    <path class="ghost" d="${line}" stroke="#fff" stroke-width="2" fill="none"/><g clip-path="url(#k${tape.i})"><path d="${line}L${x(last)} ${H - B}L${x(0)} ${H - B}z" fill="url(#g${tape.i})"/><path d="${path(v.map((p, i) => [x(i), y(p.avg ?? p.close)]))}" stroke="var(--ma50)" stroke-width="1.5" stroke-dasharray="5 5" fill="none" opacity=".7"/><path d="${line}" stroke="#fff" stroke-width="2.4" stroke-linejoin="round" fill="none"/></g>
    ${dates}<text class="end" x="${x(last) + 10}" y="${y(end.avg) + 5 + (Math.abs(y(end.avg) - y(end.close)) < 13 ? (y(end.avg) < y(end.close) ? -9 : 9) : 0)}">50-day</text><g class="head"><circle class="halo" r="17" fill="#fff" opacity="0"/><circle r="5" fill="#fff" stroke="#000" stroke-width="2"/></g></svg>`);
  tape.svg = el.lastElementChild; tape.rect = $('rect', tape.svg); tape.head = $('.head', tape.svg); tape.label = $('.end', tape.svg); paintTape(true);
}
function paintTape() {
  const L = tape.lines[tape.i], v = L.v, last = v.length - 1, t = clamp(tape.day, 0, last), a = Math.floor(t), b = Math.min(last, a + 1), q = v[a].close + (v[b].close - v[a].close) * (t - a), i = Math.round(t), done = t > last - .02;
  tape.rect.setAttribute('width', tape.x(t)); tape.head.setAttribute('transform', `translate(${tape.x(t).toFixed(1)} ${tape.y(q).toFixed(1)})`); tape.label.style.opacity = done ? 1 : 0; $('.halo', tape.head).style.display = done && tape.playing ? '' : 'none';
  $('#q-chart').classList.toggle('scrub', !tape.drawing && !done);
  const p = v[i], shown = done ? L.last : q; $('#q-name').innerHTML = `${esc(L.name)}<span>${done ? P.meta.live ? 'now' : day(p.time) : day(p.time)}</span>`;
  $('#q-value').innerHTML = `${num(shown)}<small style="opacity:${tape.drawing ? 0 : 1}">${pct(done ? L.day : p.was ? (p.close / p.was - 1) * 100 : null, 2)}</small>`;
  $('#b-date').textContent = seaDay() > last - .5 ? '3 months' : `to ${day(p.time)}`;
  $$('#q-pick button').forEach((el, j) => { el.setAttribute('aria-pressed', j === tape.i); el.style.setProperty('--p', j !== tape.i ? 0 : calm ? 1 : ((tape.drawing ? 0 : drawTime()) + tape.clock) / (drawTime() + HOLD)) });
}
const drawTime = () => tape.first ? FIRST : NEXT, seaDay = () => tape.drawing && !tape.first ? lastDay() : tape.day;
function showIndex(i, chosen) {
  if (tape.drawing && tape.first) tape.first = false; tape.i = i; tape.clock = 0; tape.scrub = null; tape.drawing = tape.playing; tape.day = tape.playing ? 0 : lastDay(); if (chosen) index = P.market.indexes[i].t; plot(); startHome();
}
function homeFrame(now) {
  tape.frame = 0; if (page !== 0 || !tape.lines) return; const dt = clamp((now - tape.was) / 1000, 0, .05);   // the first frame can carry a time before it was asked for
  tape.was = now; const last = lastDay();
  if (!tape.playing && tape.scrub == null && (tape.drawing || tape.day === last)) { tape.frame = requestAnimationFrame(homeFrame); return }   // paused: nothing moves
  if (tape.playing) tape.wave += dt;
  if (tape.scrub != null) tape.day += (tape.scrub - tape.day) * (1 - Math.exp(-dt * 20));
  else if (tape.drawing) { tape.clock += dt * 1000; const p = Math.min(1, tape.clock / drawTime()); tape.day = last * (p < .5 ? 2 * p * p : 1 - 2 * (1 - p) * (1 - p)); if (p === 1) { tape.drawing = tape.first = false; tape.clock = 0 } }
  else { tape.day = last - tape.day < .01 ? last : tape.day + (last - tape.day) * (1 - Math.exp(-dt * 7)); if (tape.playing && !tape.over) { tape.clock += dt * 1000; if (tape.clock >= HOLD) { showIndex((tape.i + 1) % tape.lines.length); return } } }
  paintTape(); float(dt, seaDay()); paintSea(tape.wave);
  tape.frame = requestAnimationFrame(homeFrame);
}
function startHome() { if (calm) { if (tape.lines) { paintTape(); settle() } return } if (!tape.frame && page === 0) { tape.was = performance.now(); tape.frame = requestAnimationFrame(homeFrame) } }
{
  const el = $('#q-chart'), go = e => { if (!tape.lines) return; const i = (e.clientX - el.getBoundingClientRect().left - tape.x(0)) / (tape.x(1) - tape.x(0)); if (tape.drawing) { tape.drawing = tape.first = false; tape.clock = 0 } tape.scrub = clamp(i, 0, lastDay()); tape.over = true; if (calm) { tape.day = tape.scrub; startHome() } };
  const leave = () => { tape.scrub = null; tape.over = false; if (calm && tape.lines) { tape.day = lastDay(); startHome() } };
  el.onpointermove = e => { if (e.pointerType === 'mouse' && tape.drawing && tape.first) return; go(e) }; el.onpointerdown = go; el.onpointerleave = el.onpointercancel = leave; el.onpointerup = e => { if (e.pointerType !== 'mouse') leave() };
  const b = $('#q-pause'), show = () => { b.innerHTML = tape.playing ? PAUSE : PLAY; b.setAttribute('aria-label', tape.playing ? 'Pause the animation' : 'Play the animation') }; show(); b.hidden = calm;
  b.onclick = () => { tape.playing = !tape.playing; show(); if (tape.lines) paintTape() };
  $('#q-pick').onclick = e => { const x = e.target.closest('button'); if (x) showIndex(+x.dataset.i, true) };
}

// ---------- home: the sector bubbles ----------
// Above the waterline is ahead of SPY, below is behind. Size and height both show by how much.
const FLOAT = {XLK: 'Tech', XLC: 'Comms', XLY: 'Consumer', XLP: 'Staples', XLV: 'Health', XLF: 'Financials', XLE: 'Energy', XLI: 'Industrials', XLB: 'Materials', XLU: 'Utilities', XLRE: 'Real estate'};
const sea = {list: [], W: 0, H: 0, level: 0};
function fillSea() {
  const old = new Map(sea.list.map(b => [b.t, b])), box = $('#sea');
  box.innerHTML = '<svg aria-hidden="true" width="100%" height="100%"><defs><linearGradient id="deep" x1="0" x2="0" y1="0" y2="1"><stop offset="0" stop-color="#fff" stop-opacity=".13"/><stop offset="1" stop-color="#fff" stop-opacity=".02"/></linearGradient></defs><path fill="url(#deep)"/><path fill="none" stroke="#fff" stroke-opacity=".55" stroke-width="1.5"/></svg><span class="level">SPY</span>'
    + P.main.map(t => { const s = S.get(t); return `<button class="bub" data-open="${t}" aria-label="${esc(s.name)}, ${sign(s.m3)}% against SPY over 3 months"><b></b><span></span></button>` }).join('');
  const els = $$('.bub', box); sea.list = P.main.map((t, i) => { const o = old.get(t); return {t, el: els[i], name: FLOAT[t] || t, path: P.against.paths[t], x: o?.x, y: o?.y, vx: 0, vy: 0, r: o?.r || 0, phase: i * 2.4, key: ''} });
  sea.paths = $$('path', box); sea.tag = $('.level', box); sea.W = 0; sizeSea();
}
function sizeSea() {
  const box = $('#sea'), W = box.clientWidth, H = box.clientHeight; if (!W || !sea.list.length || W === sea.W && H === sea.H) return;
  const busiest = Math.max(...P.against.dates.map((_, d) => sea.list.reduce((a, b) => a + Math.abs(b.path[d] || 0), 0)), 1);
  sea.scale = Math.sqrt(.44 * W * H / Math.PI / busiest); sea.min = W < 420 ? 25 : 29; sea.max = Math.min(W, H) * .2;
  const n = sea.list.length; sea.list.forEach((b, i) => { b.x = b.x == null ? W * (i + .5) / n : b.x * W / sea.W; b.y = b.y == null ? H * (.5 + (i % 2 ? .1 : -.1)) : b.y * H / sea.H });
  sea.level = sea.level ? sea.level * H / sea.H : H / 2; sea.W = W; sea.H = H;
}
// A slow frame is split up: moved in one go, bubbles would jump into each other.
function float(dt, when) { const n = Math.max(1, Math.ceil(dt * 100)); for (let i = 0; i < n; i++) floatStep(dt / n, when) }
function floatStep(dt, when) {
  const {W, H, list} = sea; if (!W || !list.length) return; const lo = Math.floor(when), hi = Math.min(lastDay(), lo + 1), ease = k => 1 - Math.exp(-dt * k); let up = 0, down = 0, tallUp = 0, tallDown = 0, top = .1;
  for (const b of list) {
    b.v = (b.path[lo] || 0) + ((b.path[hi] || 0) - (b.path[lo] || 0)) * (when - lo); b.ahead = b.ahead != null && Math.abs(b.v) < .3 && when < lastDay() ? b.ahead : (b.v || b.path[1] || 0) >= 0; top = Math.max(top, Math.abs(b.v));
    b.r += (clamp(sea.scale * Math.sqrt(Math.abs(b.v)), sea.min, sea.max) * (b.hot ? 1.1 : 1) - b.r) * ease(8); if (b.ahead) { up += b.r * b.r; tallUp = Math.max(tallUp, b.r) } else { down += b.r * b.r; tallDown = Math.max(tallDown, b.r) }
  }
  const a = tallUp ? 2 * tallUp + 16 : 26, z = tallDown ? 2 * tallDown + 16 : 26; sea.level += (clamp(H * up / (up + down || 1), Math.min(a, H / 2), Math.max(H - z, H / 2)) - sea.level) * ease(3);
  const drift = tape.playing && !calm ? 1 : 0;
  for (const b of list) {                                                              // pulled to a height that matches its lead, and gently to the middle
    b.clock = (b.clock || 0) + dt * drift; const far = Math.abs(b.v) / top, room = (b.ahead ? sea.level : H - sea.level) - 2 * b.r - 12, goal = b.ahead ? sea.level - 6 - b.r - Math.max(0, room) * far : sea.level + 6 + b.r + Math.max(0, room) * far;
    b.vx += ((W / 2 - b.x) * .9 + Math.sin(b.clock * .55 + b.phase) * 26 * drift) * dt; b.vy += ((goal - b.y) * 7 + Math.cos(b.clock * .7 + b.phase * 1.7) * 30 * drift) * dt;
    const wall = b.ahead ? b.y - (sea.level - 5 - b.r) : b.y - (sea.level + 5 + b.r); if (b.ahead ? wall > 0 : wall < 0) b.vy -= wall * 90 * dt;
    b.vx *= Math.exp(-dt * 2.6); b.vy *= Math.exp(-dt * 3.4); b.x += b.vx * dt; b.y += b.vy * dt;
  }
  for (let k = 0; k < 8; k++) {                                                        // nobody overlaps, nobody leaves
    for (let i = 0; i < list.length; i++) for (let j = i + 1; j < list.length; j++) {
      const p = list[i], q = list[j]; let dx = q.x - p.x, dy = q.y - p.y, d = Math.hypot(dx, dy) || .01; const over = p.r + q.r + 5 - d; if (over <= 0) continue; dx /= d; dy /= d; const m = q.r * q.r / (p.r * p.r + q.r * q.r), push = over * .5;
      p.x -= dx * push * m * 2 * .8; p.y -= dy * push * m * 2 * .8; q.x += dx * push * (1 - m) * 2 * .8; q.y += dy * push * (1 - m) * 2 * .8; const hit = (q.vx - p.vx) * dx + (q.vy - p.vy) * dy; if (hit < 0) { p.vx += dx * hit * m * .8; p.vy += dy * hit * m * .8; q.vx -= dx * hit * (1 - m) * .8; q.vy -= dy * hit * (1 - m) * .8 }
    }
    for (const b of list) { b.x = clamp(b.x, b.r + 1, W - b.r - 1); b.y = clamp(b.y, b.r + 1, H - b.r - 1) }
  }
}
function paintSea(t = 0) {
  const {W, H, level} = sea; if (!W) return; const wave = x => level + Math.sin(x / 64 + t * .9) * 2.4 + Math.sin(x / 31 - t * 1.3) * 1.3, pts = []; for (let x = 0; x <= W + 12; x += 12) pts.push([x, calm ? level : wave(x)]);
  const line = path(pts); sea.paths[0].setAttribute('d', `${line}V${H}H0z`); sea.paths[1].setAttribute('d', line); sea.tag.style.transform = `translate(-10px,${(level - 24).toFixed(1)}px)`;
  for (const b of sea.list) {
    const r = Math.round(b.r * 2) / 2, small = r < 31, name = small ? b.t : b.name, value = sign(b.v) + '%', key = r + name; b.el.style.transform = `translate(${(b.x - r).toFixed(1)}px,${(b.y - r).toFixed(1)}px)`;
    if (b.key !== key) { b.key = key; b.el.style.width = b.el.style.height = 2 * r + 'px'; b.el.style.fontSize = clamp(1.62 * r / Math.max(name.length * .57, 2.9), 11, Math.min(19, r * .33 + 1)).toFixed(1) + 'px'; b.el.firstChild.textContent = name }
    if (b.value !== value) { b.value = value; b.el.lastChild.textContent = value } b.el.classList.toggle('under', !b.ahead);
  }
}
function settle() { sizeSea(); for (let i = 0; i < 500; i++) floatStep(.03, seaDay()); paintSea() }
$('#sea').addEventListener('pointerover', e => { const b = sea.list.find(b => b.el === e.target.closest('.bub')); sea.list.forEach(x => x.hot = x === b); if (b && e.pointerType === 'mouse') showTip(e, `${S.get(b.t).name} (${b.t})\n${sign(b.v)}% against SPY`); else tip.hidden = true });
$('#sea').addEventListener('pointerleave', () => { sea.list.forEach(x => x.hot = false); tip.hidden = true });

// ---------- home: the words ----------
const ALL = () => P.market.indexes.length, above = k => P.market.indexes.filter(i => i.avgs.find(a => a.label === k).above).length;
function verdict() { const full = P.market.indexes.filter(i => i.above === 4).length; return full === ALL() ? 'Every index is above all four averages' : full ? `${full} of ${ALL()} indexes ${full === 1 ? 'is' : 'are'} above all four averages` : 'No index is above all four averages' }
function spelled() { const w = ['none', 'one', 'two', 'three', 'four', 'all five'], [a, b, c, d] = AVGS.map(k => w[above(k)]); return `${a[0].toUpperCase() + a.slice(1)} ${a === 'one' ? 'is' : 'are'} above the 10 EMA, ${b} above the 21 EMA, ${c === 'none' && d === 'none' ? 'and none above the 50 or 200 SMA' : `${c} above the 50 SMA and ${d} above the 200 SMA`}.` }
const NOPICKS = '<p class="empty">No stock passes every rule today. That is common in a weak market.</p>';
function home() {
  $('#h-verdict').textContent = verdict(); $('#h-why').textContent = spelled();
  $('#q-pick').innerHTML = P.market.indexes.map((x, i) => `<button data-i="${i}" aria-label="${esc(x.name)}"><i></i>${esc(BRIEF[x.name] || x.name)}</button>`).join('');
  $('#h-swing').innerHTML = P.lists.swing.slice(0, 3).map(r => ({...S.get(r.t), ...r})).map(s => `<button data-open="${esc(s.t)}"><span><b>${esc(s.t)}</b><small>${esc(s.name)}</small></span>${mini(P.minis[s.t])}<span class="r">${price(s.buy)}<small>${buyGap(s)}</small></span></button>`).join('') || NOPICKS;
  fillSea(); loadTape().catch(() => { $('#q-chart').innerHTML = '<p class="empty">The index chart could not be loaded. Reload the page to try again.</p>'; tape.day = lastDay(); settle() });
}

// ---------- candle charts (TradingView Lightweight Charts) ----------
const LW = window.LightweightCharts, off = new Set(), RANGES = {'3M': 63, '6M': 126, '1Y': 252, '2Y': 600};
function weekly(d) {
  const out = []; let key;
  for (const b of d) { const t = at(b.time); t.setDate(t.getDate() - (t.getDay() + 6) % 7); const k = t.toDateString(), w = out.at(-1);
    if (k !== key) { out.push({...b}); key = k } else { w.high = Math.max(w.high, b.high); w.low = Math.min(w.low, b.low); w.close = b.close; w.volume += b.volume } }
  return out;
}
class Candles {
  constructor(el, card) { this.el = el; this.card = card; this.range = '6M'; this.frame = 'Daily';
    el.addEventListener('click', e => { const b = e.target.closest('[data-line]'); if (!b) return; const k = b.dataset.line; off.has(k) ? off.delete(k) : off.add(k); this.lines.find(q => q.name === k).s.applyOptions({visible: !off.has(k)}); this.say() }) }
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
    const ch = this.chart = LW.createChart(plot, {autoSize: true, layout: {background: {color: '#000'}, attributionLogo: false, textColor: css('--mute'), fontSize: 12, fontFamily: 'Geist, system-ui, sans-serif', panes: {separatorColor: css('--line'), enableResize: false}},   // the footer carries TradingView's notice and link
      grid: {vertLines: {visible: false}, horzLines: {color: '#121214'}}, rightPriceScale: {borderVisible: false}, timeScale: {borderVisible: false, rightOffset: 4, minBarSpacing: 1},
      crosshair: {mode: 0, vertLine: {color: '#5c5c66', labelBackgroundColor: '#34343a'}, horzLine: {color: '#5c5c66', labelBackgroundColor: '#34343a'}}, handleScroll: {mouseWheel: wheel, vertTouchDrag: false}, handleScale: {mouseWheel: wheel}});
    const k = this.k = ch.addSeries(LW.CandlestickSeries, {upColor: up, wickUpColor: up, borderVisible: false, downColor: dn, wickDownColor: dn, priceLineVisible: false}); k.setData(d); k.priceScale().applyOptions({scaleMargins: {top: .06, bottom: .2}});
    if (d.some(b => b.volume)) { const v = ch.addSeries(LW.HistogramSeries, {priceScaleId: '', priceFormat: {type: 'volume'}, lastValueVisible: false, priceLineVisible: false}); v.priceScale().applyOptions({scaleMargins: {top: .86, bottom: 0}}); v.setData(d.map(b => ({time: b.time, value: b.volume, color: b.close >= b.open ? '#4a4a52' : '#2b2b30'}))) }
    const set = w ? [['10-week', 'sma', 10, ...STYLE['50 SMA']], ['40-week', 'sma', 40, ...STYLE['200 SMA']]] : P.meta.averages.map(a => [...a, ...STYLE[a[0]]]);
    this.lines = set.map(([name, kind, n, c, width, style, dash]) => { const s = ch.addSeries(LW.LineSeries, {color: css(c), lineWidth: width, lineStyle: style, visible: !off.has(name), lastValueVisible: false, priceLineVisible: false, crosshairMarkerVisible: false, ...(kind === 'sma' && {autoscaleInfoProvider: () => null})}); s.setData(average(d, kind, n)); return {name, c, dash, width, s} });
    if (this.buy) k.createPriceLine({price: this.buy, color: '#fff', lineWidth: 1, lineStyle: 3, axisLabelVisible: true, axisLabelColor: '#fff', axisLabelTextColor: '#000', title: 'Buy point'});
    if (this.spy) {
      const m = new Map((w ? weekly(this.spy) : this.spy).map(b => [b.time, b.close])), line = d.filter(b => m.has(b.time)), base = line.length && line[0].close / m.get(line[0].time);
      const r = ch.addSeries(LW.LineSeries, {color: css('--soft'), lineWidth: 2, priceLineVisible: false, lastValueVisible: false, priceFormat: {type: 'price', precision: 0, minMove: 1}}, 1); r.setData(line.map(b => ({time: b.time, value: b.close / m.get(b.time) / base * 100}))); ch.panes()[1].setHeight(86);
    }
    ch.subscribeCrosshairMove(p => this.say(p)); this.say(); this.zoom();
  }
  say(p) {
    const d = this.d, i = p?.time ? d.findIndex(z => z.time === p.time) : -1, b = d.at(i), prev = i < 0 ? d.at(-2) : d[i - 1];
    this.read.innerHTML = `<span class="ohlc">${day(b.time)}&ensp;<span style="color:#fff">${price(b.close)}</span>&ensp;${prev ? pct((b.close / prev.close - 1) * 100) : ''}</span>`
      + this.lines.map(l => `<button data-line="${l.name}" aria-pressed="${!off.has(l.name)}" title="Show or hide"><svg width="20" height="6"><path d="M0 3H20" stroke="var(${l.c})" stroke-width="${l.width}" stroke-dasharray="${l.dash}"/></svg>${l.name}</button>`).join('') + (this.spy ? '<span class="mute">Lower line: price against SPY</span>' : '');
  }
  zoom() { const n = Math.min(this.d.length, Math.ceil(RANGES[this.range] / (this.frame === 'Weekly' ? 5 : 1))); this.chart?.timeScale().setVisibleLogicalRange({from: this.d.length - n, to: this.d.length + 3}) }
}

// ---------- market ----------
let index = '^GSPC';
const indexChart = new Candles($('#m-chart'));
seg($('#m-range'), Object.keys(RANGES), '6M', r => { indexChart.range = r; indexChart.zoom() });
function market() {
  $('#m-table').innerHTML = `<div class="rows still"><table><thead><tr><th>Index</th><th class="n">Last</th><th class="n xs">Day</th>${AVGS.map(k => `<th class="c">${k.replace(' ', '<span class="xs"> ')}</span></th>`).join('')}<th class="n">All four?</th></tr></thead><tbody>`
    + P.market.indexes.map(i => `<tr data-ix="${esc(i.t)}" aria-current="${i.t === index}"><td><button class="ix">${esc(SHORT[i.name] || i.name)}</button></td><td class="n">${num(i.last)}</td><td class="n xs">${pct(i.day, 2)}</td>`
      + i.avgs.map(a => `<td class="c"><span class="dot${a.above ? ' y' : ''}" data-tip="${sign(a.gap)}% ${a.above ? 'above' : 'below'} the ${a.label}, which is ${a.rising ? 'rising' : 'falling'}"></span><span class="sr">${a.above ? 'Above' : 'Below'}</span></td>`).join('') + `<td class="n yes">${i.above === 4 ? 'Yes' : 'No'}</td></tr>`).join('') + '</tbody></table></div>';
  $('#m-selling').innerHTML = P.market.selling.map(s => { const r = s.rally, low = r.low && day(r.low);
    const story = {none: 'No correction of 5% or more to recover from.', falling: `Still falling. The low was ${low}.`, attempt: `Day ${r.day} of a rally from the ${low} low. No follow-through day yet.`,
      confirmed: r.lost ? `The ${r.date && day(r.date)} follow-through day has failed.` : `Follow-through day on ${r.date && day(r.date)}, still holding.`}[r.state];
    return `<div class="sell"><div class="cap"><h2>${esc(SHORT[s.name] || s.name)}</h2><span data-tip="Falls of 0.2% or more on higher volume, in the last 25 sessions.\nFive or six is a warning that big funds are selling.">${plural(s.days.length, 'distribution day')}</span></div><div class="dist" role="img" aria-label="${s.days.length} distribution days in ${s.window.length} sessions">${s.window.map(d => `<i class="${s.days.includes(d) ? 'hit' : ''}" data-tip="${day(d)}"></i>`).join('')}</div><p>${story}</p></div>` }).join('');
}
function breadth() {
  const el = $('#m-breadth'), B = P.market.breadth, W = el.clientWidth, H = 150, R = 66, T = 8, D = 24, n = B.dates.length; if (!W) return;
  const a = B['50 SMA'], b = B['200 SMA'], x = i => i * (W - R) / (n - 1), y = v => T + (100 - v) / 100 * (H - T - D), end = [y(a[n - 1]), y(b[n - 1])]; if (Math.abs(end[0] - end[1]) < 17) { const mid = (end[0] + end[1]) / 2, s = end[0] <= end[1] ? 1 : -1; end[0] = mid - 8.5 * s; end[1] = mid + 8.5 * s }
  $('#m-share').textContent = `${Math.round(a[n - 1])}% of stocks are above their 50-day`; const line = path(a.map((v, i) => [x(i), y(v)]));
  el.innerHTML = `<svg width="${W}" height="${H}" role="img" aria-label="Share of ${num(P.meta.stocks)} stocks above their 50 and 200-day averages, last ${n} days"><path d="M0 ${y(50)}H${W - R}" stroke="var(--edge)" stroke-dasharray="2 4"/><path class="fade" d="${line}V${y(0)}H0z" fill="#fff" opacity=".1"/><path class="fade" d="${path(b.map((v, i) => [x(i), y(v)]))}" stroke="var(--ma200)" stroke-width="2" stroke-dasharray="2 3" fill="none"/><path class="draw" pathLength="1" d="${line}" stroke="#fff" stroke-width="2.2" stroke-linejoin="round" fill="none"/>
    <text x="${W - R + 9}" y="${end[0] + 5}" style="fill:#fff">50-day</text><text x="${W - R + 9}" y="${end[1] + 5}">200-day</text><text x="0" y="${y(50) - 5}">50%</text><text x="0" y="${H - 4}">${day(B.dates[0])}</text><text x="${W - R}" y="${H - 4}" text-anchor="end">${day(B.dates[n - 1])}</text><path class="rule" stroke="#6a6a74"/></svg>`;
  const s = el.firstChild; s.onpointermove = e => { const i = clamp(Math.round((e.clientX - s.getBoundingClientRect().left) / x(1)), 0, n - 1); $('.rule', s).setAttribute('d', `M${x(i)} ${T}V${y(0)}`); showTip(e, `${day(B.dates[i])}\n${Math.round(a[i])}% above the 50-day\n${Math.round(b[i])}% above the 200-day`) }; s.onpointerleave = () => { tip.hidden = true; $('.rule', s).removeAttribute('d') };
}

// ---------- stocks ----------
const COLS = {
  name: {h: 'Name', cls: 'nm', c: s => `<button data-open="${esc(s.t)}"><b>${esc(s.t)}</b>${esc(s.name)}</button>`},
  chart: {h: '40 days', cls: '', c: s => mini(P.minis[s.t])},
  price: {h: 'Price', k: 'day', cls: 'n', tip: 'Sorts by the change on the day', c: s => `<span class="${flash(s)}">${price(s.last)}</span><small>${pct(s.day)}</small>`},
  buy: {h: 'Buy point', k: 'to_buy', asc: 1, cls: 'n', tip: 'Sorts by distance', c: s => s.buy == null ? none : `${price(s.buy)}<small>${buyGap(s)}</small>`},
  status: {h: 'Status', cls: 'n xs', c: s => tag(s.status)},
  m3: {h: 'Against SPY, 3 months', k: 'm3', cls: 'n xs', c: s => pct(s.m3)},
};
const LISTS = {'Top swing': ['swing', 'Top swing stocks', 'Leaders in an uptrend, close to a buy point.'], 'Nasdaq-100': ['ndx', 'Nasdaq-100 top 15', 'Strongest against SPY over the last 1 and 3 months.'], 'S&P 500': ['sp500', 'S&P 500 top 15', 'Strongest against SPY over the last 1 and 3 months.']};
let list = 'Top swing', sort = null, asc = false, rows = [];
const listSeg = () => seg($('#s-list'), Object.keys(LISTS), list, n => { list = n; sort = null; history.replaceState(null, '', '#' + ({ndx: 'nasdaq-100', sp500: 'sp-500'}[LISTS[n][0]] || 'stocks')); stocks() });
function stocks(quiet) {
  const [key, title, note] = LISTS[list], swing = key === 'swing', all = P.lists[key].map(r => swing ? {...S.get(r.t), ...r} : S.get(r)), k = sort && COLS[sort].k, cols = swing ? ['name', 'chart', 'price', 'buy', 'status'] : ['name', 'chart', 'price', 'buy', 'm3'];
  $('#s-title').textContent = title; $('#s-note').textContent = note + (swing && !Object.keys(P.earnings).length ? ' Yahoo gave no earnings dates, so check them before you enter.' : ''); $('#s-how').hidden = !swing;
  rows = k ? [...all].sort((a, b) => a[k] == null ? 1 : b[k] == null ? -1 : (a[k] - b[k]) * (asc ? 1 : -1)) : all; if (!rows.length) { $('#s-table').innerHTML = NOPICKS; return }
  $('#s-table').innerHTML = `<div class="rows${quiet ? ' still' : ''}"><table><thead><tr>${cols.map(c => { const o = COLS[c]; return `<th class="${o.cls}"${sort === c ? ` aria-sort="${asc ? 'ascending' : 'descending'}"` : ''}>${o.k ? `<button data-sort="${c}"${o.tip ? ` title="${o.tip}"` : ''}>${o.h}${sort === c ? '<i></i>' : ''}</button>` : o.h}</th>` }).join('')}</tr></thead><tbody>`
    + rows.map((s, i) => `<tr data-t="${esc(s.t)}" style="--i:${i}">${cols.map(c => `<${c === 'name' ? 'th scope="row"' : 'td'} class="${COLS[c].cls}">${COLS[c].c(s)}</${c === 'name' ? 'th' : 'td'}>`).join('')}</tr>`).join('') + '</tbody></table></div><div class="under-table"><button data-copy>Copy tickers</button></div>';
}
function rules() {
  const R = P.meta.rules; $('#s-rules').innerHTML = `<p>${P.meta.passed} of ${num(P.meta.stocks)} stocks pass all of these today, and the ${P.lists.swing.length} best are shown:</p><ul><li>RS rating of ${R.MIN_RS} or more, and a 1, 3 or 6-month gain in the top ${100 - R.MIN_MOMENTUM}%</li><li>Above its 50 and 200 SMA, with the 50 rising and above the 200, and holding near or above the 21 EMA</li><li>Within ${R.MAX_FROM_HIGH}% of its 52-week high, and less than ${R.EXTENDED_ADR} average daily ranges (ADRs) above the 50 SMA</li><li>ADR of at least ${R.MIN_ADR}%, price of at least $${R.MIN_PRICE}, and $${R.MIN_DOLLAR_VOLUME / 1e6} million traded a day</li><li>No more than ${R.MAX_TO_BUY} ADRs below its buy point</li></ul><p>The buy point is the high of the current tight range (5 to 15 days inside 2 ADRs). Without one, it is the high of the last 50 days, once that is at least 5 days old.</p><p>They are ordered by strength, closeness to the buy point, tightness, quiet volume and industry group. The list has not been tested for profit, so use it to find charts, not as signals.</p>`;
}

// ---------- leading and lagging ----------
let kind = 'Sectors';
seg($('#l-kind'), ['Sectors', 'Stocks'], kind, k => { kind = k; leading() });
function leading() {
  const G = P.leaders[kind.toLowerCase()], call = t => { const s = S.get(t); return kind === 'Stocks' ? s.t : s.name }, inside = n => /^[A-Z][a-z]/.test(n) ? n[0].toLowerCase() + n.slice(1) : n;
  $('#l-title').textContent = G.leading.length ? `${call(G.leading[0])} out in front, ${inside(call(G.lagging[0]))} furthest behind` : 'Leading and lagging'; $('#l-note').textContent = `Strongest and weakest ${kind === 'Stocks' ? 'liquid stocks' : 'sectors'} against SPY over the last 3 months.`;
  $('#l-sides').innerHTML = ['leading', 'lagging'].map(side => { const all = G[side].flatMap(t => P.against.paths[t]), lo = Math.min(0, ...all), hi = Math.max(0, ...all), y = v => 3 + (hi - v) / (hi - lo || 1) * 46;
    return `<div><h2 class="${side === 'leading' ? 'up' : 'dn'}"><span style="color:var(--ink)">${side === 'leading' ? 'Leading' : 'Lagging'}</span></h2>` + G[side].map((t, i) => { const s = S.get(t), p = P.against.paths[t], line = path(p.map((v, j) => [j * 200 / (p.length - 1), y(v ?? 0)]));
      return `<button data-open="${esc(t)}" style="--i:${i}"><span><b>${esc(kind === 'Stocks' ? t : s.name)}</b><small>${esc(kind === 'Stocks' ? s.name : t)}</small></span><svg viewBox="0 0 200 52" preserveAspectRatio="none" aria-hidden="true"><path class="fade" d="${line}V${y(0)}H0z" fill="#fff" opacity=".1"/><path d="M0 ${y(0)}H200" stroke="var(--edge)" vector-effect="non-scaling-stroke"/><path class="draw" pathLength="1" d="${line}" stroke="#fff" stroke-width="2" fill="none" vector-effect="non-scaling-stroke"/></svg><span class="v">${pct(s.m3, Math.abs(s.m3) >= 100 ? 0 : 1)}</span></button>` }).join('') + '</div>' }).join('');
}

// ---------- stock card ----------
let card = null, deck = [];
const cardChart = new Candles($('#c-chart'), true);
$('#c-prev').innerHTML = icon('M15 5l-7 7 7 7'); $('#c-next').innerHTML = icon('M9 5l7 7-7 7'); $('#c-close').innerHTML = icon('M6 6l12 12M18 6L6 18');
seg($('#c-frame'), ['Daily', 'Weekly'], 'Daily', f => { cardChart.frame = f; cardChart.draw() }); seg($('#c-range'), Object.keys(RANGES), '6M', r => { cardChart.range = r; cardChart.zoom() });
function openCard(t, tickers) {
  const s = S.get(t); if (!s) return; if (tickers) deck = tickers; card = t; const pick = P.lists.swing.find(r => r.t === t), i = deck.indexOf(t), many = deck.length > 1 && i >= 0;
  $('#c-name').innerHTML = s.kind === 'index' ? esc(s.name) : `${esc(t)}<span>${esc(s.name)}</span>`;
  $('#c-sub').innerHTML = `<b>${price(s.last)}</b>&ensp;${pct(s.day, 2)}${s.group ? `&ensp;${esc(s.group)}` : ''}${pick ? tag(pick.status) : ''}`; $('#c-prev').hidden = $('#c-next').hidden = !many;
  const small = (v, x) => `${v}<small>${x}</small>`, facts = s.kind === 'stock'
    ? [['Buy point', s.buy == null ? none : small(price(s.buy), buyGap(s))], ['Against SPY', small(pct(s.m3), '3 months')], ['RS rating', s.rs ?? 'n/a'], ['Daily range', s.adr == null ? 'n/a' : s.adr.toFixed(1) + '%'], [P.meta.live ? 'Volume, estimated' : 'Volume', s.volx == null ? 'n/a' : small(s.volx.toFixed(1) + '×', 'usual')], ['Earnings', s.earnings ? day(s.earnings) : '<span class="mute">Not checked</span>']]
    : [...(s.m3 == null ? [] : [['Against SPY', small(pct(s.m3), '3 months')]]), ...AVGS.map(k => ['From ' + k, pct(s[k])])];
  $('#c-facts').innerHTML = facts.map(([k, v]) => `<div><dt>${k}</dt><dd>${v}</dd></div>`).join('');
  if (!$('#card').open) $('#card').showModal(); cardChart.show(t, s.buy); if (many) for (const n of [deck[i + 1], deck[i - 1]]) if (n) bars(n).catch(() => {});
}
const step = by => { const i = deck.indexOf(card); if (deck.length > 1) openCard(deck[(i + by + deck.length) % deck.length]) };
$('#c-prev').onclick = () => step(-1); $('#c-next').onclick = () => step(1); $('#c-close').onclick = () => $('#card').close();
$('#card').onclick = e => { if (e.target === e.currentTarget) e.target.close() };
$('#card').onclose = () => { card = null; cardChart.t = cardChart.daily = null; cardChart.drop() };

// ---------- search ----------
const find = $('#find'), found = $('#found'); let hits = [], on = 0;
function look() {
  const q = find.value.trim().toLowerCase(), all = P ? [...S.values()] : [], starts = s => s.t.toLowerCase().startsWith(q);
  hits = q ? [...all.filter(starts).sort((a, b) => a.t.length - b.t.length), ...all.filter(s => !starts(s) && s.name.toLowerCase().includes(q))].slice(0, 7) : []; on = 0;
  found.hidden = !q; find.setAttribute('aria-expanded', !!q); found.innerHTML = hits.map((s, i) => `<li role="option" id="hit-${i}" data-i="${i}" aria-selected="${!i}"><b>${s.kind === 'index' ? 'Index' : esc(s.t)}</b>${esc(s.name)}</li>`).join('') || '<li>No match in the S&amp;P 1500 or Nasdaq-100</li>'; find.setAttribute('aria-activedescendant', hits.length ? 'hit-0' : '');
}
const choose = i => { const s = hits[i]; if (!s) return; find.value = ''; look(); find.blur(); openCard(s.t, [s.t]) };
find.oninput = find.onfocus = look; find.onblur = () => setTimeout(() => { found.hidden = true }, 150);
find.onkeydown = e => { if (e.key === 'Enter') { e.preventDefault(); choose(on) } else if (e.key === 'Escape') { find.value = ''; look(); find.blur() } else if (/Arrow(Up|Down)/.test(e.key) && hits.length) { e.preventDefault(); on = (on + (e.key === 'ArrowDown' ? 1 : -1) + hits.length) % hits.length; $$('li', found).forEach((l, i) => l.setAttribute('aria-selected', i === on)); find.setAttribute('aria-activedescendant', 'hit-' + on) } };
found.onpointerdown = e => { const l = e.target.closest('li[data-i]'); if (l) { e.preventDefault(); choose(+l.dataset.i) } };

// ---------- pages, on the right ----------
const PAGES = [['home', 'Home', 'M4 10.5L12 4l8 6.5V20h-5.5v-5.5h-5V20H4z'], ['market', 'Market', 'M3 12.5h4L10 5l4 14 3-6.5h4'], ['stocks', 'Stocks', 'M7 4v3M7 15v5M5 7h4v8H5zM17 4v5M17 17v3M15 9h4v8h-4z'], ['leading', 'Leading & lagging', 'M4 14l5-5 4 4 7-8M15 5h5v5M4 20h16', 'Leading']];
const OLD = {'breadth-history': 'market', indexes: 'market', 'sector-ranking': 'leading', rotation: 'leading', sectors: 'leading', swing: 'stocks', top: 'stocks', scanner: 'stocks'};
$('#nav').innerHTML = '<span id="glide"></span>' + PAGES.map(([id, name, d]) => `<a href="#${id}" data-page="${id}">${icon(d)}<span class="long">${name}</span></a>`).join('');
const brief = matchMedia('(max-width:1180px)'), relabel = () => { PAGES.forEach(([id, name, , b]) => $(`[data-page="${id}"] span`).textContent = brief.matches && b || name); find.placeholder = brief.matches && innerWidth > 680 ? 'Search' : 'Search stocks' }; relabel(); brief.onchange = () => { relabel(); glide() };
let page = -1;
const glide = () => { const a = $('#nav [aria-current]'); if (a) $('#glide').style.transform = `translateY(${a.offsetTop}px)` };
function route() {
  let h = location.hash.slice(1); h = OLD[h] || h; const wanted = {'nasdaq-100': 'Nasdaq-100', 'sp-500': 'S&P 500', stocks: 'Top swing'}[h]; if (wanted) { if (wanted !== list) { list = wanted; sort = null; if (P) stocks() } listSeg(); h = 'stocks' }
  const i = Math.max(0, PAGES.findIndex(p => p[0] === h)), changed = i !== page; document.documentElement.style.setProperty('--from', i < page ? '-14px' : '14px'); page = i; tip.hidden = true;
  PAGES.forEach(([id], j) => { $('#v-' + id).hidden = i !== j; const a = $(`[data-page="${id}"]`); i === j ? a.setAttribute('aria-current', 'page') : a.removeAttribute('aria-current') }); glide(); if (changed) scrollTo(0, 0); if (P) visible();
}
const go = i => { if (i >= 0 && i < PAGES.length && i !== page) location.hash = PAGES[i][0] };
addEventListener('hashchange', route);
// Scrolling over the menu steps through the pages.
let rolled = 0; $('#rail').addEventListener('wheel', e => { if (e.target.closest('#found') || Math.abs(e.deltaY) < 8) return; e.preventDefault(); const now = Date.now(); if (now - rolled < 320) return; rolled = now; go(page + Math.sign(e.deltaY)) }, {passive: false});
// Charts are drawn when their page is showing, because they need its real size.
function visible() {
  if (page === 0) { sizeSea(); if (tape.lines) { const q = $('#q-chart'), now = q.clientWidth + 'x' + q.clientHeight; if (tape.box !== now) plot(); startHome() } }
  if (page === 1) { $$('#m-table [data-ix]').forEach(r => r.setAttribute('aria-current', r.dataset.ix === index)); $('#m-name').textContent = S.get(index).name; if (indexChart.t !== index || indexChart.built !== P.meta.built) { indexChart.built = P.meta.built; indexChart.show(index) } breadth() }
}

// ---------- clicks and keys anywhere ----------
document.addEventListener('click', async e => {
  const b = e.target.closest('button,a,[data-ix],tr[data-t]'); if (!b) return; const ix = b.closest('[data-ix]');
  if (ix) { index = ix.dataset.ix; return visible() }
  if (b.dataset.sort) { const k = b.dataset.sort; if (sort === k) asc = !asc; else { sort = k; asc = !!COLS[k].asc } return stocks() }
  if ('copy' in b.dataset) { try { await navigator.clipboard.writeText(rows.map(s => s.t).join(',')); toast(`Copied ${plural(rows.length, 'ticker')}, ready to paste into TradingView`) } catch { toast('This browser blocked copying') } return }
  const open = b.dataset.open || b.closest('tr')?.dataset.t; if (!open || b.tagName === 'A') return; tip.hidden = true; const box = b.closest('.sides>div,#h-swing');
  $('#card').style.transformOrigin = `${e.clientX || innerWidth / 2}px ${e.clientY || innerHeight / 2}px`;
  openCard(open, b.closest('#s-table') ? rows.map(s => s.t) : b.closest('#sea') ? [...sea.list].sort((p, q) => q.v - p.v).map(p => p.t) : box ? $$('[data-open]', box).map(x => x.dataset.open) : [open]);
});
document.addEventListener('pointerover', e => { const i = e.target.closest?.('[data-tip]'); if (i) showTip(e, i.dataset.tip); else if (!e.target.closest?.('svg,#sea')) tip.hidden = true });
addEventListener('keydown', e => {
  if (/INPUT|TEXTAREA/.test(e.target.tagName) || e.metaKey || e.ctrlKey || e.altKey) return;
  if ($('#card').open) { if (e.key === 'ArrowRight') step(1); else if (e.key === 'ArrowLeft') step(-1); else return; e.preventDefault() }
  else if (e.key === '/') { e.preventDefault(); find.focus() } else if (/^[1-4]$/.test(e.key)) go(e.key - 1);
});

// ---------- start, and pick up new prices without a reload ----------
function render(fresh) {
  const M = P.meta, built = new Date(M.built), clock = built.toLocaleTimeString([], {hour: '2-digit', minute: '2-digit'}), today = built.toDateString() === new Date().toDateString();
  $('#stamp').innerHTML = M.live ? `<span class="live"></span>Market open.<br> Updated ${clock}` : `${day(M.through)} close.<br> Updated ${today ? clock : day(M.built.slice(0, 10))}`;
  home(); market(); stocks(fresh); listSeg(); rules(); leading();
  $('#foot').innerHTML = `${M.stocks < M.wanted * .95 ? `Only ${num(M.stocks)} of ${num(M.wanted)} stocks loaded. ` : ''}Prices from Yahoo Finance, may be delayed. Index members from Wikipedia. For research, not advice. Charts by <a href="https://www.tradingview.com/">TradingView</a> Lightweight Charts™, Copyright © 2026 TradingView, Inc.`;
  visible(); if (card) openCard(card);
}
async function load(fresh) { take(await json('data.json')); render(fresh) }
async function check() { if (document.hidden || !P) return; try { const v = await json('version.json'); if (v.built !== P.meta.built) { await load(true); toast('Prices updated') } } catch { /* offline: try again next time */ } }
route();
load().catch(e => { console.error(e); $('#h-verdict').textContent = 'The prices could not be loaded'; $('#h-why').textContent = 'Reload the page to try again.'; $('#stamp').textContent = 'Not loaded' });
setInterval(check, 120000); document.addEventListener('visibilitychange', check);
// The charts on the home page follow the size of their boxes, which settle once the font has loaded.
const boxes = new ResizeObserver(() => { if (P && page === 0) visible() }); boxes.observe($('#q-chart')); boxes.observe($('#sea'));
let size = innerWidth + 'x' + innerHeight, wait; addEventListener('resize', () => { const now = innerWidth + (innerWidth > 680 ? 'x' + innerHeight : ''); if (now !== size) { size = now; clearTimeout(wait); wait = setTimeout(() => { relabel(); glide(); if (P) visible() }, 120) } });
document.fonts?.ready.then(glide);
}
