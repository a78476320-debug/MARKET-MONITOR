'use strict';
/* Home runs: the past trades that made at least 3 times their risk, played one step at a time, each beside a trade that looked like it and failed. */
const homeRuns = (() => {
  const $ = s => document.querySelector(s), money = v => '$' + v.toLocaleString('en-US', {minimumFractionDigits: 2, maximumFractionDigits: 2}), esc = s => String(s).replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
  const R = v => `<span class="${v > 0 ? 'up' : 'dn'}">${v > 0 ? '+' : '−'}${Math.abs(v).toFixed(1)}R</span>`, many = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;
  const KINDS = {All: () => true, 'Every rule': c => c.rules.every(r => r[1]), VCP: c => c.vcp, Wedge: c => c.wedge};
  let data, all, held, list, pick = 'All', at = 0, twin = false, step = 0, c, view, drawn, stopped, here = false, started;

  const seen = () => { try { return new Set((JSON.parse(localStorage.getItem('trainer-1')) || []).map(a => a.n)) } catch { return new Set() } };
  const time = i => { const d = new Date(Date.UTC(2001, 0, 1)); d.setUTCDate(d.getUTCDate() + i); return d.toISOString().slice(0, 10) };
  const gain = i => (c.c[i] / 100 - c.buy) / (c.buy - c.stop);
  function steps() {
    const high = c.now - c.days, missed = c.rules.find(r => !r[1]), day4 = c.on + 4, out = [
      {to: high, name: 'The run', say: `It climbed ${c.run}% in 3 months or less, which puts it among the strongest stocks of the market. Then it made the high that became the range top, ${money(c.top)}.`},
      {to: c.now, name: 'The rest', draw: true, say: `It rested for ${many(c.days, 'day')}. In the last 3 days it moved ${Math.round(c.tight * 100)}% of its usual daily range, and volume was ${Math.round(c.dry * 100)}% of usual. ${replay.tell(c)} ${missed ? `It missed one rule, “${missed[0].toLowerCase()}”: ${missed[2]}.` : 'It passed every rule.'}`, ask: 'This is all you would have seen before the buy.'},
      {to: c.on, name: 'The breakout', say: `${c.on - c.now === 1 ? 'The next day' : `${c.on - c.now} days later`} it broke the range top. Buy at ${money(c.buy)}, with the stop 1 ADR (${c.adr}%) lower at ${money(c.stop)}.`}];
    if (c.at >= day4) out.push({to: day4, name: 'Day 4', say: c.sale != null ? `It is ${gain(day4).toFixed(1)}R ahead, so a third is sold and the stop on the rest moves up to the buy price. From here the trade can hardly lose.` : 'It is not in profit, so nothing is sold and the stop stays.'});
    const best = Math.max(...c.h.slice(c.on, c.at + 1)) / 100, days = c.at - c.on;
    if (c.at > day4 || c.end === 'stop') out.push({to: c.at, name: c.end === 'stop' ? 'Stopped out' : 'The ride', say: c.end === 'stop' ? `It hit the stop ${days ? `after ${many(days, 'day')}` : 'on the first day'}. The loss was kept to about what was planned.` : `It closed below the 10-day average after ${many(days, 'day')}, and the rest was sold. At its best it was ${((best - c.buy) / (c.buy - c.stop)).toFixed(1)}R ahead, so the exit gives some back. That is the price of staying in.`});
    out.at(-1).end = true; return out;
  }
  function open(i, asTwin = false) {
    at = i; twin = asTwin; c = twin ? list[at].twin : list[at]; step = 0; drawn = stopped = false; view?.remove();
    view = replay.make($('#r-chart'), c.c.map((_, i) => ({time: time(i), open: c.o[i] / 100, high: c.h[i] / 100, low: c.l[i] / 100, close: c.c[i] / 100, volume: c.v[i]})), {averages: [['ema', 10, '--ma10'], ['ema', 20, '--ma21'], ['sma', 50, '--ma50', true]]});
    view.marks([{at: c.on, position: 'belowBar', shape: 'arrowUp', text: 'Buy'}, ...c.sale != null ? [{at: c.sale, position: 'aboveBar', shape: 'arrowDown', text: 'Sell a third'}] : [], {at: c.at, position: 'aboveBar', shape: 'arrowDown', text: c.end === 'stop' ? 'Stopped out' : 'Sell the rest'}]);
    const S = steps(); view.to(S[0].to); view.level(c.top, 'Range top'); fit(); panel(); wall();
  }
  const fit = () => view.view(Math.max(0, view.shown - (innerWidth < 700 ? 70 : 125)), view.shown + 6);
  function go(n) {
    const S = steps(); if (n < 0 || n >= S.length) return; const back = n < step; step = n; replay.look('#m-home');
    if (back) { view.to(S[n].to); fit() } else view.play(S[n].to, fit, S[n].to - view.shown > 30 ? 80 : 130);
    if (n >= 1 && !drawn) { const mine = view, end = c.now, k = c; drawn = true; const wait = () => mine === view && view.shown >= end ? replay.shape(view.chart, k, end, time) : mine === view && setTimeout(wait, 120); wait() }
    if (n >= 2 && !stopped) { view.level(c.stop, 'Stop', replay.css('--down')); stopped = true }
    panel();
  }
  function panel() {
    const S = steps(), s = S[step], date = new Date(c.from + 'T12:00').toLocaleDateString('en-GB', {month: 'long', year: 'numeric'});
    $('#r-panel').innerHTML = `<div class="say"><div><span class="tag good">${esc(c.t)}</span>${twin ? '<span class="tag line">Lookalike that failed</span>' : ''}</div><p>${esc(c.name)}, ${date}</p></div>
      <ol class="steps">${S.map((x, i) => `<li class="${i === step ? 'on' : i < step ? 'past' : ''}"><button data-step="${i}" ${i === step ? 'aria-current="step"' : ''}>${x.name}</button></li>`).join('')}</ol>
      <p class="tell" aria-live="polite">${esc(s.say)}${s.ask ? `<em>${s.ask}</em>` : ''}</p>${s.end ? `<p class="big">${R(c.r)}</p>` : ''}
      <div class="acts">${step ? '<button class="act line" id="r-back">Back</button>' : ''}${s.end ? twin ? '<button class="act" id="r-next">Next home run</button>' : '<button class="act" id="r-twin">Show its lookalike</button>' : '<button class="act" id="r-go">Next step <kbd>→</kbd></button>'}</div>
      ${s.end && !twin ? '<p class="hint">The lookalike looked much the same before the buy, and was stopped out.</p>' : ''}`;
    const on = (id, f) => { const b = $(id); if (b) b.onclick = f }; on('#r-back', () => go(step - 1)); on('#r-go', () => go(step + 1)); on('#r-twin', () => open(at, true)); on('#r-next', () => open((at + 1) % list.length));
    for (const b of document.querySelectorAll('#r-panel [data-step]')) b.onclick = () => go(+b.dataset.step);
  }
  function wall() {
    $('#r-wall').innerHTML = list.map((x, i) => `<li><button data-i="${i}" ${i === at ? 'aria-current="true"' : ''}>${replay.thumb(x)}<span><b>${esc(x.t)}</b><small>${x.from.slice(0, 4)}</small>${R(x.r)}</span></button></li>`).join('');
  }
  function filter() { list = all.filter(KINDS[pick]); if (list.length) open(0); $('#r-count').textContent = `${list.length} trades. Each picture stops the evening before the breakout.${held ? ` ${held} more are also in the quiz, so they only appear here once you have answered them.` : ''}` }
  async function show() {
    here = true; if (started) { if (data) { const s = seen(), now = data.runs.filter(x => x.n != null && !s.has(x.n)).length; if (now !== held) { sort(); filter() } } return } started = true;
    try {
      const get = async () => { const r = await fetch('trainer/home.json', {cache: 'no-cache'}); if (!r.ok) throw Error(r.status); return r.json() };
      [data] = await Promise.all([get(), replay.library()]); sort();
      replay.seg($('#r-kind'), Object.keys(KINDS), pick, k => { pick = k; filter() }); filter();
      const f = (v, u) => u === 'R' ? R(v) : v.toLocaleString('en-US', {maximumFractionDigits: u === '%' && v < 10 ? 1 : 0}) + (u === '%' ? '%' : '');
      $('#r-compare').innerHTML = `<thead><tr><th></th><th>Home runs</th><th>All ${data.trades.toLocaleString('en-US')} trades</th></tr></thead><tbody>${data.compare.map(([n, u, a, b]) => `<tr${n === 'Result on day 4' ? ' class="split"' : ''}><th>${n}</th><td>${f(a, u)}</td><td>${f(b, u)}</td></tr>`).join('')}</tbody>`;
    } catch (e) { console.error(e); started = false; $('#r-chart').innerHTML = '<p class="empty">The home runs could not be loaded. Reload the page to try again.</p>' }
  }
  function sort() { const s = seen(); all = data.runs.filter(x => x.n == null || s.has(x.n)); held = data.runs.length - all.length }
  $('#r-wall').onclick = e => { const b = e.target.closest('[data-i]'); if (b) { open(+b.dataset.i); $('#m-home').scrollIntoView({behavior: replay.calm ? 'auto' : 'smooth'}) } };
  addEventListener('keydown', e => { if (!here || !c || e.metaKey || e.ctrlKey || e.altKey || /INPUT|TEXTAREA|SELECT/.test(e.target.tagName) || document.querySelector('dialog[open]')) return; if (e.key === 'ArrowRight') go(step + 1); else if (e.key === 'ArrowLeft') go(step - 1) });
  return {show, hide() { here = false; view?.stop() }};
})();
