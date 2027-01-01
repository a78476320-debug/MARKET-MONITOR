'use strict';
/* Entry practice: the morning of a real breakout on 5-minute bars, stopped at 10:30 to work out the order of the plan.
   The first few explain every step. After that the numbers are yours to read, and they are marked. Made by practice.py. */
const entry = (() => {
  const $ = s => document.querySelector(s), money = v => '$' + v.toLocaleString('en-US', {minimumFractionDigits: 2, maximumFractionDigits: 2}), esc = s => String(s).replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
  const R = v => `<span class="${v > 0 ? 'up' : 'dn'}">${v > 0 ? '+' : '−'}${Math.abs(v).toFixed(2)}R</span>`, KEY = 'entry-1', GUIDED = 3, EVE = 78, OPEN = 6, HALF = 12, FRAMES = {'5 min': 1, '15 min': 3, '30 min': 6};
  let all, log = {}, n, c, view, guided, stage, frame = '5 min', levels, started, here = false, mine;
  try { log = JSON.parse(localStorage.getItem(KEY)) || {} } catch { /* private window */ }
  const save = () => { try { localStorage.setItem(KEY, JSON.stringify(log)) } catch { /* private window */ } }, account = () => { try { return parseFloat(localStorage.getItem('account')) || 0 } catch { return 0 } };
  const id = i => all[i].t + ' ' + all[i].date;
  const order = () => planOrder({top: c.top, adr: c.adr, high: c.high, low: c.low, now: c.now, account: account()});

  // Times are New York time, written as if they were UTC so that the chart shows them as they are. The date is made up until the end.
  function morning() {
    const size = FRAMES[frame], [o, h, l, k] = c.five, out = [];
    for (let i = 0; i < o.length; i += size) { const to = Math.min(i + size, o.length), d = Math.floor(i / EVE), t = Date.UTC(2001, 0, 1 + d, 9, 30 + i % EVE * 5) / 1000, span = a => a.slice(i, to);
      out.push({time: t, open: o[i] / 100, high: Math.max(...span(h)) / 100, low: Math.min(...span(l)) / 100, close: k[to - 1] / 100, volume: span(c.fv).reduce((a, b) => a + b, 0)}) }
    return out;
  }
  const bar = i => Math.floor((EVE + i) / FRAMES[frame]) - 1;           // the last whole bar when `i` five-minute bars of the day are done
  const DONE = {open: OPEN, half: HALF, form: HALF, order: HALF, result: EVE};
  const read = b => { $('#n-read').innerHTML = `${new Date(b.time * 1000).toISOString().slice(11, 16)} bar&ensp;High <b>${b.high.toFixed(2)}</b>&ensp;Low <b>${b.low.toFixed(2)}</b>&ensp;Close <b>${b.close.toFixed(2)}</b>` };
  const intraday = () => stage !== 'eve' && stage !== 'after';
  function draw(play) {
    view?.remove(); levels = {}; $('#n-frame').hidden = !intraday(); $('#n-read').innerHTML = '';
    if (!intraday()) {
      const [o, h, l, k] = c.daily, t = i => { const d = new Date(Date.UTC(2001, 0, 1)); d.setUTCDate(d.getUTCDate() + i); return d.toISOString().slice(0, 10) };
      view = replay.make($('#n-chart'), o.map((_, i) => ({time: t(i), open: o[i] / 100, high: h[i] / 100, low: l[i] / 100, close: k[i] / 100, volume: c.dv[i]})), {averages: [['ema', 10, '--ma10'], ['ema', 20, '--ma21'], ['sma', 50, '--ma50', true]]});
      view.level(c.top, 'Range top'); const fit = () => view.view(Math.max(0, view.shown - (innerWidth < 700 ? 55 : 95)), view.shown + 5); view.to(stage === 'eve' ? 99 : 100); fit();
      if (stage === 'after') { if (c.buy) { view.level(c.stop, 'Stop', replay.css('--down')); view.marks([{at: 100, position: 'belowBar', shape: 'arrowUp', text: 'Buy'}, ...c.sale ? [{at: 104, position: 'aboveBar', shape: 'arrowDown', text: 'Sell a third'}] : [], ...c.at != null && c.end !== 'open' ? [{at: 100 + c.at, position: 'aboveBar', shape: 'arrowDown', text: c.end === 'stop' ? 'Stopped out' : 'Sell the rest'}] : []]) } return view.play(o.length - 1, fit) }
      return;
    }
    view = replay.make($('#n-chart'), morning(), {clock: true, read, log: false}); line('top', c.top, 'Range top');
    const fit = () => view.view(Math.max(0, bar(0) - Math.round(30 / FRAMES[frame])), Math.max(view.shown + 3, bar(HALF) + 8)), to = bar(DONE[stage]); known(); view.to(play != null ? bar(play) : to); fit(); view.say();
    return play != null ? view.play(to, () => { fit(); view.say() }, stage === 'result' ? 70 : 260) : Promise.resolve();
  }
  const line = (k, v, title, color) => { levels[k] ??= view.level(v, title, color) };
  function known() {          // the prices already worked out
    if (stage === 'form' || stage === 'open' && !guided) return; const gold = replay.css('--buy'), q = order();
    if (guided || stage !== 'half') line('high', c.high, '9:30–10:00 high', '#a6a6a6');
    if (stage === 'half' || stage === 'order' || stage === 'result') line('low', c.low, 'Low by 10:30', '#a6a6a6');
    if (stage === 'order' || stage === 'result') { line('buy', q.already ? q.limit : q.level, 'Buy', gold); line('stop', q.stop, 'Stop', replay.css('--down')) }
    if (stage === 'result' && c.fill != null) { const at = i => Math.floor((EVE + i) / FRAMES[frame]); view.marks([{at: at(c.fill), position: 'belowBar', shape: 'arrowUp', text: 'Filled'}, ...c.hit != null ? [{at: at(c.hit), position: 'aboveBar', shape: 'arrowDown', text: 'Stopped out'}] : []]) }
  }
  const panel = (title, body, buttons) => { $('#n-panel').innerHTML = `<h2>${title}</h2>${body}<div class="acts">${buttons.map(([id, t, main]) => `<button class="act${main ? '' : ' line'}" id="${id}">${t}</button>`).join('')}</div>` }, on = (id, f) => { $(id).onclick = f }, p = t => `<p class="tell">${t}</p>`;
  const sums = q => `<dl class="sums"><div><dt>Buy ${q.already ? 'now, at' : 'above'}</dt><dd>${money(q.already ? q.limit : q.level)}</dd><small>${q.already ? 'It is already above the buy level, so the price at 10:30 is the most you pay' : `The higher of the range top (${money(c.top)}) and the 9:30–10:00 high (${money(c.high)}), plus 5 cents`}</small></div>
    ${q.already ? '' : `<div><dt>Pay at most</dt><dd>${money(q.limit)}</dd><small>0.5% above the buy level</small></div>`}<div><dt>Stop</dt><dd>${money(q.stop)}</dd><small>5 cents below the low (${money(c.low)})</small></div>
    <div><dt>Risk a share</dt><dd>${money(q.risk)}</dd><small>${(q.risk / q.limit * 100).toFixed(1)}% of the price, and 1 ADR is ${c.adr}%</small></div>${q.shares == null ? '' : `<div><dt>Shares</dt><dd>${q.shares}</dd><small>1% of your account at risk, and a fifth of it at most</small></div>`}</dl>`;
  const verdict = q => q.skip.length ? `<b class="dn">Skip today</b>, because ${q.skip.join(', and ')}.` : '<b>Place the order.</b> The stop is less than 1 ADR away, and the price is less than 1 ADR above the range top.';

  async function go(next) {
    const from = stage; stage = next; const turn = ++mine, ok = () => turn === mine; if (from) replay.look('#m-entry');
    if (next === 'eve') { draw(); return panel('The evening before', p(`This stock is on your list. It has rested under its range top of <b>${money(c.top)}</b> and moves ${c.adr}% on a normal day. ${guided ? 'On the next morning you only watch until 10:30, because the first hour is full of false starts.' : 'Next comes the morning, up to 10:30.'}`), [['n-go', 'Open the morning', 1]]), on('#n-go', () => go(guided ? 'open' : 'form')) }
    if (next === 'open') { panel('9:30 to 10:00', p('The first half hour. Only watch, and look for the highest price.'), []); await draw(0); if (!ok()) return;
      panel('9:30 to 10:00', p(`The highest price was <b>${money(c.high)}</b>. That is the opening range high, and it is ${c.high > c.top ? 'above the range top, so the buy level will go by this one' : 'no higher than the range top, so the buy level will go by the range top'}.`), [['n-go', 'On to 10:30', 1]]); return on('#n-go', () => go('half')) }
    if (next === 'half') { panel('10:00 to 10:30', p('Still only watching. Now look for the lowest price of the whole morning.'), []); await draw(OPEN); if (!ok()) return;
      panel('10:00 to 10:30', p(`The low of the day so far is <b>${money(c.low)}</b>. Your stop goes just under it. If the price comes back there, the buyers of this morning were wrong, and so were you.`), [['n-go', 'Work out the order', 1]]); return on('#n-go', () => go('order')) }
    if (next === 'form') { panel('9:30 to 10:30', p('Watch the morning. Note the highest price before 10:00 and the lowest before 10:30.'), []); await draw(0); if (!ok()) return; return form() }
    if (next === 'order') { draw(); const q = order(); panel('The order at 10:30', sums(q) + p(verdict(q)), [['n-go', 'Play the rest of the day', 1]]); return on('#n-go', () => go('result')) }
    if (next === 'result') { $('#n-go').disabled = true; await draw(HALF); if (!ok()) return; const q = order(), t = i => new Date(Date.UTC(2001, 0, 1, 9, 30 + i * 5)).toISOString().slice(11, 16), skip = c.skip.length ? ' Your plan had already said to skip it.' : '';
      const day = c.fill == null ? `It never traded at your price after 10:30, so the order is cancelled at 3:50 pm. You set new prices the next day.` : `The order was filled at <b>${money(c.buy)}</b> ${c.fill === HALF && q.already ? 'at 10:30' : `in the 5 minutes from ${t(c.fill)}`}. ${c.hit != null ? `The price hit the stop in the 5 minutes from ${t(c.hit)}, for a loss of about 1R.` : 'The stop held, so you own it overnight.'}`;
      panel('The rest of the day', p(day + skip), [['n-go', 'What came next', 1]]); return on('#n-go', () => go('after')) }
    if (next === 'after') { panel('The days after', p('On the daily chart again.'), []); await draw(); if (!ok()) return; if (!log[id(n)]) { log[id(n)] = {guided: true}; save() } score();
      const date = new Date(c.date + 'T12:00').toLocaleDateString('en-GB', {day: 'numeric', month: 'long', year: 'numeric'}), end = c.fill == null ? 'No trade.' : c.hit != null ? 'Stopped out on the first day.' : {stop: `It hit the stop after ${c.at} day${c.at === 1 ? '' : 's'}.`, even: `A third was sold on day 4, and the rest at the buy price or a little below on day ${c.at}.`, trail: `${c.sale ? 'A third was sold on day 4, and the rest' : 'All of it was sold'} at the first close below the 10-day average, on day ${c.at}.`, open: 'The trade was still open when these charts were made. The result is where it stood then.'}[c.end];
      panel('The days after', `<div class="say"><div><span class="tag good">${esc(c.t)}</span></div><p>${esc(c.name)}, on ${date}</p></div>${c.r == null ? '' : `<p class="big">${R(c.r)}</p>`}` + p(end + (c.skip.length && c.r != null ? ' Your plan said to skip this one, so this is only what would have happened.' : '') + (c.up ? '' : ' The Nasdaq was bearish the evening before.')), [['n-go', 'Next morning', 1]]); return on('#n-go', pick) }
  }
  function form() {
    const f = (k, t) => `<label>${t}<input type="text" inputmode="decimal" autocomplete="off" data-k="${k}"></label>`;
    panel('It is 10:30', p(`The price is <b>${money(c.now)}</b> and the range top ${money(c.top)}. Read the numbers off the chart: point at a bar, or touch and hold it.`) + `<div class="fields">${f('high', '9:30–10:00 high')}${f('low', 'Low by 10:30')}${f('level', c.now > order().level ? 'Buy level' : 'Buy above')}${f('stop', 'Stop')}</div><p class="tell" id="n-warn" hidden>Fill in all four first.</p>`, [['n-take', 'Place order', 1], ['n-pass', 'Skip it', 0]]);
    const answer = take => { const v = Object.fromEntries([...document.querySelectorAll('#n-panel input')].map(i => [i.dataset.k, parseFloat(i.value.replace(/[$,\s]/g, ''))])); if (Object.values(v).some(x => !(x > 0))) return $('#n-warn').hidden = false;
      const q = order(), right = {high: c.high, low: c.low, level: q.level, stop: q.stop}, good = k => Math.abs(v[k] - right[k]) < .025, names = {high: '9:30–10:00 high', low: 'Low by 10:30', level: 'Buy level', stop: 'Stop'}, should = !q.skip.length, hits = Object.keys(right).filter(good).length;
      log[id(n)] = {hits, call: take === should}; save(); score(); stage = 'order'; draw();
      panel(hits === 4 && take === should ? 'All correct' : `${hits} of 4 numbers right`, `<ul class="marks">${Object.keys(right).map(k => `<li class="${good(k) ? 'y' : ''}"><i class="dot"></i><b>${names[k]}<span class="sr">, ${good(k) ? 'right' : 'wrong'}</span></b><span>${good(k) ? money(right[k]) : `You had ${money(v[k])}, it is <b>${money(right[k])}</b>`}</span></li>`).join('')}<li class="${take === should ? 'y' : ''}"><i class="dot"></i><b>${take ? 'Placed it' : 'Skipped it'}</b><span>${take === should ? 'Right' : 'Your plan says otherwise'}</span></li></ul>` + p(`${verdict(q)}${q.already ? ` It was already above the buy level, so you would pay up to ${money(q.limit)}.` : ''}`), [['n-go', 'Play the rest of the day', 1]]); on('#n-go', () => go('result')) };
    on('#n-take', () => answer(true)); on('#n-pass', () => answer(false)); if (matchMedia('(hover:hover)').matches) $('#n-panel input').focus({preventScroll: true});
  }
  function score() {
    const done = Object.values(log), alone = done.filter(x => x.hits != null), sum = alone.reduce((a, x) => a + x.hits, 0), box = (k, v, s) => `<div><dt>${k}</dt><dd>${v}</dd><small>${s}</small></div>`, none = '<span class="mute">None yet</span>';
    $('#n-score').innerHTML = box('Mornings', done.length, `of ${all.length}`) + box('Numbers right', alone.length ? Math.round(sum / alone.length * 25) + '%' : none, `${sum} of ${alone.length * 4}`) + box('Right call', alone.length ? Math.round(alone.filter(x => x.call).length / alone.length * 100) + '%' : none, 'place it or skip it');
    $('#n-help').innerHTML = `<button class="quiet" id="n-mode">${guided ? 'Let me do it myself' : 'Explain this one to me'}</button>`; $('#n-mode').onclick = () => { guided = !guided; score(); go('eve') };
  }
  function pick() {
    const left = all.map((_, i) => i).filter(i => !log[id(i)]), from = left.length ? left : all.map((_, i) => i); let clear = from.filter(i => !all[i].skip.length && all[i].fill != null); guided = Object.keys(log).length < GUIDED; if (!guided || !clear.length) clear = from;   // the explained ones are mornings with a trade
    n = clear[Math.floor(Math.random() * clear.length)]; c = all[n]; score(); go('eve');
  }
  async function show() {
    here = true; if (started) return; started = true; mine = 0;
    try { const get = async () => { const r = await fetch('entries.json', {cache: 'no-cache'}); if (!r.ok) throw Error(r.status); return r.json() }; [all] = await Promise.all([get(), replay.library()]); stage = 'eve'; replay.seg($('#n-frame'), Object.keys(FRAMES), frame, f => { const playing = view.shown < bar(DONE[stage]); frame = f; if (!playing) draw(); else { mine++; draw(); go(stage) } }); pick() }
    catch (e) { console.error(e); started = false; $('#n-chart').innerHTML = '<p class="empty">The mornings could not be loaded. Reload the page to try again.</p>' }
  }
  return {show, hide() { here = false }};
})();
