'use strict';
/* The Replay Trainer: a real chart of the past, stopped on the evening it was on the plan's list. Buy it or skip it, then watch what came next.
   The cases are made by trainer.py. Answers stay in this browser. */
const trainer = (() => {
  const $ = (s, r = document) => r.querySelector(s), money = v => '$' + v.toLocaleString('en-US', {minimumFractionDigits: 2, maximumFractionDigits: 2});
  const css = v => getComputedStyle(document.documentElement).getPropertyValue(v).trim(), calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const esc = s => String(s).replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`), R = v => `<span class="${v > 0 ? 'up' : v < 0 ? 'dn' : 'mute'}">${v > 0 ? '+' : v < 0 ? '−' : ''}${Math.abs(v).toFixed(2)}R</span>`;
  const KEY = 'trainer-1', files = {};
  let about, log = [], it, chart, series, lines = [], vol, shown = 0, state = 'off', timer, here = false;
  try { log = JSON.parse(localStorage.getItem(KEY)) || [] } catch { /* private window */ }
  const save = () => { try { localStorage.setItem(KEY, JSON.stringify(log)) } catch { /* private window: it lasts until the page is closed */ } };
  const get = async u => { const r = await fetch(u, {cache: 'no-cache'}); if (!r.ok) throw Error(u); return r.json() };
  const load = async n => (await (files[Math.floor(n / about.per_file)] ??= get(`trainer/${Math.floor(n / about.per_file)}.json`)))[n % about.per_file];
  const parsed = () => document.readyState === 'loading' && new Promise(ok => addEventListener('DOMContentLoaded', ok, {once: true}));     // the tag of the library comes after this script
  const library = async () => (await parsed(), self.LightweightCharts) ? null : new Promise((ok, no) => { const s = document.getElementById('lw'); s.addEventListener('load', ok); s.addEventListener('error', no) });

  // Days are only numbered, and prices start from 100, so that neither gives the stock away. The real ones come with the answer.
  const fake = i => { const d = new Date(Date.UTC(2001, 0, 1)); d.setUTCDate(d.getUTCDate() + i); return d.toISOString().slice(0, 10) };
  const scale = () => state === 'done' ? 1 : 100 / (it.c[0] / 100);
  const candle = i => ({time: fake(i), open: it.o[i] / 100 * scale(), high: it.h[i] / 100 * scale(), low: it.l[i] / 100 * scale(), close: it.c[i] / 100 * scale()});
  const bar = i => ({time: fake(i), value: it.v[i], color: it.c[i] >= it.o[i] ? '#4a4a4a' : '#2a2a2a'});
  function averages() {
    return [['ema', 10, '--ma10'], ['ema', 20, '--ma21'], ['sma', 50, '--ma50']].map(([kind, n, c]) => { let e = null, sum = 0; const all = it.c.map((x, i) => { x /= 100; if (kind === 'ema') return e = e == null ? x : e + (x - e) * 2 / (n + 1); sum += x - (i >= n ? it.c[i - n] / 100 : 0); return sum / n }); return {c, n, at: i => i >= n - 1 ? {time: fake(i), value: all[i] * scale()} : null} });
  }
  function draw() {
    chart?.remove(); const LW = self.LightweightCharts, el = $('#t-chart'); el.innerHTML = '';
    chart = LW.createChart(el, {autoSize: true, layout: {background: {color: '#000'}, attributionLogo: false, textColor: css('--quiet'), fontSize: 12, fontFamily: 'Geist, system-ui, sans-serif'}, grid: {vertLines: {visible: false}, horzLines: {color: '#121212'}},
      rightPriceScale: {borderVisible: false, mode: 1}, timeScale: {visible: false, rightOffset: 4, minBarSpacing: 1}, crosshair: {vertLine: {color: '#5c5c5c', labelVisible: false}, horzLine: {color: '#5c5c5c', labelBackgroundColor: '#333'}}, handleScroll: {vertTouchDrag: false}});
    const up = css('--candle-up'), dn = css('--candle-dn');
    series = chart.addSeries(LW.CandlestickSeries, {upColor: up, wickUpColor: up, borderVisible: false, downColor: dn, wickDownColor: dn, priceLineVisible: false, lastValueVisible: state === 'done'}); series.priceScale().applyOptions({scaleMargins: {top: .06, bottom: .2}});
    vol = chart.addSeries(LW.HistogramSeries, {priceScaleId: '', lastValueVisible: false, priceLineVisible: false}); vol.priceScale().applyOptions({scaleMargins: {top: .86, bottom: 0}});
    lines = averages().map(a => ({...a, s: chart.addSeries(LW.LineSeries, {color: css(a.c), lineWidth: a.n === 10 ? 1 : 2, lineStyle: a.n === 50 ? 2 : 0, lastValueVisible: false, priceLineVisible: false, crosshairMarkerVisible: false})}));
    const upTo = [...Array(shown + 1).keys()]; series.setData(upTo.map(candle)); vol.setData(upTo.map(bar)); lines.forEach(l => l.s.setData(upTo.map(l.at).filter(Boolean)));
    level(it.top, '#fff', 'Range top'); if (state !== 'ask') replay.shape(chart, it, it.now, fake, scale()); if (state !== 'ask' && it.on != null && shown >= it.on) bought(); marks(); fit();
  }
  const level = (v, color, title) => series.createPriceLine({price: v * scale(), color, lineWidth: 1, lineStyle: 3, axisLabelVisible: true, axisLabelColor: color, axisLabelTextColor: '#000', title});
  const bought = () => level(it.stop, css('--down'), 'Stop');
  const fit = () => chart.timeScale().setVisibleLogicalRange({from: Math.max(0, shown - (innerWidth < 700 ? 70 : 125)), to: shown + 6});
  function marks() {
    const at = [[it.on, 'belowBar', 'arrowUp', 'Buy'], [it.sale, 'aboveBar', 'arrowDown', 'Sell a third'], [it.r == null ? null : it.at, 'aboveBar', 'arrowDown', it.end === 'stop' ? 'Stopped out' : 'Sell the rest']];
    self.LightweightCharts.createSeriesMarkers(series, state === 'ask' ? [] : at.filter(([i]) => i != null && i <= shown).map(([i, position, shape, text]) => ({time: fake(i), position, shape, color: css('--buy'), text})).sort((a, b) => a.time < b.time ? -1 : 1));
  }

  const mean = l => l.length ? l.reduce((a, b) => a + b, 0) / l.length : null;
  function score() {
    const took = log.filter(a => a.buy && a.r != null), left = log.filter(a => !a.buy && a.r != null), a = mean(took.map(x => x.r)), b = mean(left.map(x => x.r)), few = Math.min(took.length, left.length);
    const box = (k, v, s) => `<div><dt>${k}</dt><dd>${v}</dd><small>${s}</small></div>`;
    $('#t-score').innerHTML = box('You bought', a == null ? '<span class="mute">None yet</span>' : R(a), `${took.length} trade${took.length === 1 ? '' : 's'}, ${took.length ? Math.round(took.filter(x => x.r > 0).length / took.length * 100) : 0}% won`) + box('You skipped', b == null ? '<span class="mute">None yet</span>' : R(b), `${left.length} that would have filled`) + box('Buying them all', R(about.average), `${about.won}% won, all ${about.cases} cases`);
    $('#t-verdict').textContent = few < 30 ? `After 30 bought and 30 skipped, this starts to say whether you choose better than chance. So far you have ${took.length} and ${left.length}.` : a - b > .3 ? 'What you buy does better than what you skip. That is the skill this trains, but it is not proof of a profit.' : a - b < -.3 ? 'What you skip does better than what you buy. Look back at your last few losses and see what they share.' : 'What you buy and what you skip do about the same, so there is no sign of a skill in choosing yet.';
    $('#t-reset').hidden = !log.length;
  }
  function ask() {
    const missed = it.rules.find(r => !r[1]);
    $('#t-ask').innerHTML = `<div class="say"><div><span class="tag ${it.up ? 'good' : 'line'}">${it.up ? 'Nasdaq bullish' : 'Nasdaq bearish'}</span></div><p>${missed ? `It misses one rule of your plan.` : 'It passes every rule of your plan.'} It moves ${it.adr}% on a normal day. If you buy, the order waits up to 10 days for a break of the range top.</p></div>
      <ul class="checks">${it.rules.filter(r => r[0] !== 'Right price').map(([n, ok, why]) => `<li class="${ok ? 'y' : ''}"><i class="dot"></i><b>${esc(n)}<span class="sr">, ${ok ? 'passes' : 'misses'}</span></b><p>${esc(n === 'Higher lows' ? (ok ? 'the later lows are higher' : 'the later lows are lower') : why)}</p></li>`).join('')}</ul>
      <div class="acts"><button class="act" id="t-buy">Buy the breakout <kbd>B</kbd></button><button class="act line" id="t-skip">Skip it <kbd>S</kbd></button></div>`;
    $('#t-buy').onclick = () => answer(true); $('#t-skip').onclick = () => answer(false);
  }
  function answer(buy) {
    if (state !== 'ask') return; it.buyIt = buy; log.push({n: it.n, buy, r: it.r ?? null}); save(); state = 'play';
    replay.shape(chart, it, it.now, fake, scale());
    $('#t-ask').innerHTML = `<div class="say"><p>${buy ? 'You bought it' : 'You skipped it'}. This is what came next.</p></div><div class="acts"><button class="act line" id="t-end">Show the end <kbd>N</kbd></button></div>`; $('#t-end').onclick = finish;
    if (calm) return finish(); timer = setInterval(() => { if (!here) return; if (shown >= it.c.length - 1) return finish(); shown++; series.update(candle(shown)); vol.update(bar(shown)); lines.forEach(l => { const q = l.at(shown); if (q) l.s.update(q) }); if (shown === it.on) bought(); if ([it.on, it.sale, it.at].includes(shown)) marks(); fit() }, 160);
  }
  function finish() {
    clearInterval(timer); if (state !== 'play') return; state = 'done'; shown = it.c.length - 1; draw(); score();
    const day = new Date(it.from + 'T12:00').toLocaleDateString('en-GB', {day: 'numeric', month: 'long', year: 'numeric'}), days = it.r == null ? 0 : it.at - it.on;
    const held = days ? ` after ${days} day${days === 1 ? '' : 's'}` : ' on the first day';
    const story = {none: 'It never broke out within 10 days, so there was no trade.', gap: 'It opened more than 1 ADR above the range top, so the plan skips it.', stop: `It broke out at ${money(it.buy ?? 0)}, then hit the stop${held}.`,
      even: `A third was sold on day 4, and the rest at the buy price or a little below${held}.`, trail: `${it.sale != null ? 'A third was sold on day 4, and the rest' : 'All of it was sold'} at the first close below the 10-day average${held}.`}[it.end];
    const word = it.r == null ? '' : it.buyIt ? (it.r > 0 ? 'You made money on it.' : 'You lost money on it.') : it.r > 0 ? 'You missed a winner.' : 'You avoided a loss.';
    $('#t-ask').innerHTML = `<div class="say"><div><span class="tag good">${esc(it.t)}</span></div><p>${esc(it.name)}, on ${day}</p></div>${it.r == null ? '' : `<p class="big">${R(it.r)}</p>`}<p class="tell">${word} ${story}${it.vcp || it.wedge ? ` Before the buy it had ${it.vcp && it.wedge ? 'a VCP and a wedge' : it.vcp ? 'a VCP' : 'a wedge'}, drawn in gold.` : ''}</p><div class="acts"><button class="act" id="t-next">Next chart <kbd>N</kbd></button></div>`;
    $('#t-next').onclick = next; if (!document.activeElement || document.activeElement === document.body) $('#t-next').focus({preventScroll: true});
  }
  async function next() {
    clearInterval(timer); const done = new Set(log.map(a => a.n)), left = [...Array(about.cases).keys()].filter(n => !done.has(n)), pool = left.length ? left : [...Array(about.cases).keys()], n = pool[Math.floor(Math.random() * pool.length)];
    it = {...await load(n), n}; shown = it.now; state = 'ask'; $('#t-count').textContent = `${Math.min(log.length, about.cases)} of ${about.cases} done`; draw(); ask(); score();
  }
  async function show() {
    here = true; if (state !== 'off') return; state = 'loading';
    try { [about] = await Promise.all([get('trainer/about.json'), library()]); await next() } catch (e) { console.error(e); state = 'off'; $('#t-chart').innerHTML = '<p class="empty">The trainer could not be loaded. Reload the page to try again.</p>' }
  }
  $('#t-reset').onclick = e => { const b = e.target; if (b.dataset.sure) { log = []; save(); delete b.dataset.sure; b.textContent = 'Start over'; score(); $('#t-count').textContent = `0 of ${about.cases} done` } else { b.dataset.sure = 1; b.textContent = 'Erase all your answers?'; setTimeout(() => { delete b.dataset.sure; b.textContent = 'Start over' }, 4000) } };
  addEventListener('keydown', e => { if (!here || e.metaKey || e.ctrlKey || e.altKey || /INPUT|TEXTAREA|SELECT/.test(e.target.tagName) || document.querySelector('dialog[open]')) return; const k = e.key.toLowerCase();
    if (state === 'ask' && (k === 'b' || k === 's')) answer(k === 'b'); else if (k === 'n') state === 'play' ? finish() : state === 'done' && next() });
  return {show, hide() { here = false }};
})();
