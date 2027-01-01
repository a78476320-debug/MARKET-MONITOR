'use strict';
/* The 10:30 am order of the plan, version 2026-12-30b: what to buy above, the most to pay, the stop and how many shares.
   `high` is the 9:30 to 10:00 high, `low` the low of the day so far, `now` the price if it is already above the buy level. Prices are counted in cents. */
function planOrder({top, adr, high, low, now, account}) {
  const c = v => Math.round(v * 100), skip = [];
  if (!(low > 0) || !(high >= low) || now && now < low) return null;
  const level = Math.max(c(top), c(high)) + 5, limit = now && c(now) > level ? c(now) : Math.floor(level * 1.005 + 1e-6), stop = c(low) - 5, risk = limit - stop;
  const shares = account > 0 ? Math.min(Math.floor(account / risk + 1e-9), Math.floor(account * 20 / limit + 1e-9)) : null;     // 1% of the account at risk, and a fifth of it in one stock
  if (limit > c(top) * (1 + adr / 100)) skip.push('it is already more than 1 ADR above the range top');
  if (risk / limit * 100 > adr) skip.push('the stop is more than 1 ADR away');
  if (shares != null && shares < 3) skip.push(`only ${shares} ${shares === 1 ? 'share fits' : 'shares fit'}, and the plan needs 3`);
  return {level: level / 100, limit: limit / 100, stop: stop / 100, risk: risk / 100, shares, skip, already: limit > Math.floor(level * 1.005 + 1e-6) || !!(now && c(now) > level)};
}
if (typeof module !== 'undefined') module.exports = planOrder;
