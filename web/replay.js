'use strict';
/* What the Replay Trainer, the home runs, Entry practice and the chart cards share: drawing a VCP or a wedge, and a chart that plays bar by bar. */
const replay = (() => {
  const css = v => getComputedStyle(document.documentElement).getPropertyValue(v).trim();
  const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const library = async () => { if (document.readyState === 'loading') await new Promise(ok => addEventListener('DOMContentLoaded', ok, {once: true}));     // the tag of the library comes after the scripts
    if (!self.LightweightCharts) await new Promise((ok, no) => { const s = document.getElementById('lw'); s.addEventListener('load', ok); s.addEventListener('error', no) }) };

  /* The lines of a shape, as lists of [bars back, price]. */
  const lines = c => [...c.vcp ? [c.vcp.legs.flatMap(([a, hi, b, lo]) => [[a, hi], [b, lo]])] : [], ...c.wedge ? [c.wedge.up, c.wedge.low].map(([a, p, b, q]) => [[a, p], [b, q]]) : []];
  function shape(chart, c, last, time, k = 1) {
    return lines(c).map(l => { const s = chart.addSeries(self.LightweightCharts.LineSeries, {color: css('--buy'), lineWidth: 2, lastValueVisible: false, priceLineVisible: false, crosshairMarkerVisible: false, autoscaleInfoProvider: () => null});
      s.setData(l.filter(([b]) => last - b >= 0).map(([b, p]) => ({time: time(last - b), value: p * k}))); return s });
  }
  const tell = c => [c.vcp ? `A VCP: ${c.vcp.depths.length} pullbacks, each smaller than the last (${c.vcp.depths.map(d => d.toFixed(0) + '%').join(', then ')}), while volume fell to ${c.vcp.dry}% of usual.` : '', c.wedge ? 'A wedge: lower highs and higher lows squeeze the price into a point.' : ''].filter(Boolean).join(' ');

  /* A chart of bars {time, open, high, low, close, volume, color?}. `averages` is a list of [kind, days, colour, dashed]. */
  function make(el, bars, {averages = [], clock = false, read, log = true} = {}) {
    const LW = self.LightweightCharts, up = css('--candle-up'), dn = css('--candle-dn'); el.innerHTML = '';
    const chart = LW.createChart(el, {autoSize: true, layout: {background: {color: '#000'}, attributionLogo: false, textColor: css('--quiet'), fontSize: 12, fontFamily: 'Geist, system-ui, sans-serif'}, grid: {vertLines: {visible: false}, horzLines: {color: '#121212'}},
      rightPriceScale: {borderVisible: false, mode: log ? 1 : 0}, timeScale: {visible: clock, borderVisible: false, timeVisible: true, secondsVisible: false, rightOffset: 4, minBarSpacing: 1, ...clock && {tickMarkFormatter: t => new Date(t * 1000).toISOString().slice(11, 16)}},
      localization: clock ? {timeFormatter: t => new Date(t * 1000).toISOString().slice(11, 16)} : {}, crosshair: {mode: 0, vertLine: {color: '#5c5c5c', labelVisible: clock, labelBackgroundColor: '#333'}, horzLine: {color: '#5c5c5c', labelBackgroundColor: '#333'}}, handleScroll: {vertTouchDrag: false}});
    const k = chart.addSeries(LW.CandlestickSeries, {upColor: up, wickUpColor: up, borderVisible: false, downColor: dn, wickDownColor: dn, priceLineVisible: false, lastValueVisible: false}); k.priceScale().applyOptions({scaleMargins: {top: .08, bottom: .2}});
    const v = chart.addSeries(LW.HistogramSeries, {priceScaleId: '', lastValueVisible: false, priceLineVisible: false}); v.priceScale().applyOptions({scaleMargins: {top: .86, bottom: 0}});
    const avg = averages.map(([kind, n, c, dash]) => { let e = null, sum = 0; const all = bars.map((b, i) => { const x = b.close; if (kind === 'ema') return e = e == null ? x : e + (x - e) * 2 / (n + 1); sum += x - (i >= n ? bars[i - n].close : 0); return sum / n });
      return {all, n, s: chart.addSeries(LW.LineSeries, {color: css(c), lineWidth: n === 10 ? 1 : 2, lineStyle: dash ? 2 : 0, lastValueVisible: false, priceLineVisible: false, crosshairMarkerVisible: false})} });
    const vol = b => ({time: b.time, value: b.volume, color: b.close >= b.open ? '#4a4a4a' : '#2a2a2a'}), dots = LW.createSeriesMarkers(k, []);
    let shown = -1, timer, done, marks = [];
    const mark = () => dots.setMarkers(marks.filter(m => m.at <= shown).map(({at, ...m}) => ({time: bars[at].time, color: css('--buy'), ...m})).sort((a, b) => a.time < b.time ? -1 : a.time > b.time ? 1 : 0));
    const me = {chart, get shown() { return shown },
      to(n) { clearInterval(timer); shown = n; const now = bars.slice(0, n + 1); k.setData(now); v.setData(now.map(vol)); avg.forEach(a => a.s.setData(now.map((b, i) => ({time: b.time, value: a.all[i]})).filter((_, i) => i >= a.n - 1))); mark() },
      play(n, each, ms = 130) { me.stop(); if (calm || n <= shown) { me.to(n); each?.(); return Promise.resolve() }
        return new Promise(ok => { done = ok; timer = setInterval(() => { shown++; const b = bars[shown]; k.update(b); v.update(vol(b)); avg.forEach(a => shown >= a.n - 1 && a.s.update({time: b.time, value: a.all[shown]})); mark(); each?.(); if (shown >= n) me.stop() }, ms) }) },
      stop() { clearInterval(timer); done?.(); done = null },
      level: (price, title, color = '#fff') => k.createPriceLine({price, color, lineWidth: 1, lineStyle: 3, axisLabelVisible: true, axisLabelColor: color, axisLabelTextColor: '#000', title}),
      drop: l => k.removePriceLine(l), marks(l) { marks = l; mark() }, view(from, to) { chart.timeScale().setVisibleLogicalRange({from, to}) }, remove() { me.stop(); chart.remove() }};
    if (read) { const say = p => { const i = p?.time != null ? bars.findIndex(b => b.time === p.time) : shown, b = bars[Math.min(i < 0 ? shown : i, shown)]; if (b) read(b) }; chart.subscribeCrosshairMove(say); me.say = say }
    return me;
  }
  /* A small picture of the last `n` bars before `now`, for the wall of charts. */
  function thumb(c, n = 64) {
    const from = Math.max(0, c.now - n + 1), at = [...Array(c.now - from + 1).keys()].map(i => i + from), lo = Math.min(...at.map(i => c.l[i])), hi = Math.max(...at.map(i => c.h[i])), y = v => (2 + (Math.log(hi) - Math.log(v)) / (Math.log(hi) - Math.log(lo)) * 76).toFixed(1), w = 200 / at.length, x = i => ((i - from + .5) * w).toFixed(1);
    const part = (test, color) => { const on = at.filter(test); return `<path d="${on.map(i => `M${x(i)} ${y(c.h[i])}V${y(c.l[i])}`).join('')}" stroke="${color}" stroke-width=".7"/><path d="${on.map(i => `M${x(i)} ${y(Math.max(c.o[i], c.c[i]))}V${(+y(Math.min(c.o[i], c.c[i])) + .6).toFixed(1)}`).join('')}" stroke="${color}" stroke-width="${(w * .66).toFixed(1)}"/>` };
    return `<svg viewBox="0 0 200 80" aria-hidden="true" fill="none">${part(i => c.c[i] >= c.o[i], 'var(--candle-up)')}${part(i => c.c[i] < c.o[i], 'var(--candle-dn)')}${lines(c).map(l => `<path d="M${l.filter(([b]) => c.now - b >= from).map(([b, p]) => `${x(c.now - b)} ${y(p * 100)}`).join('L')}" stroke="var(--buy)" stroke-width="1.3"/>`).join('')}</svg>`;
  }
  /* A row of buttons of which one is on, like those of app.js. */
  function seg(el, names, now, pick) {
    el.innerHTML = names.map(n => `<button type="button" aria-pressed="${n === now}">${n}</button>`).join('');
    el.onclick = e => { const b = e.target.closest('button'); if (!b) return; for (const x of el.children) x.setAttribute('aria-pressed', x === b); pick(b.textContent) };
  }
  /* On a phone the buttons are under the chart, so bring the chart back into view when it starts to play. */
  const look = box => { if (innerWidth <= 960) document.querySelector(box).scrollIntoView({behavior: calm ? 'auto' : 'smooth', block: 'start'}) };
  return {css, calm, look, seg, library, shape, tell, make, thumb};
})();
if (typeof module !== 'undefined') module.exports = replay;
