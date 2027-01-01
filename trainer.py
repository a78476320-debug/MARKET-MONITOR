"""Makes the cases of the Replay Trainer: real charts of the past, stopped on the evening the plan would have had them on its list.

  python trainer.py          takes about 10 minutes, and only needs to run when you want fresh cases

About half of them passed every rule of the plan that day, and the others missed one, so that there is something to choose from.
What came next is worked out by the plan's own exits. Daily prices can't show what happened within a day, so the stop is 1 ADR below
the buy price instead of the low of the morning, and a day that touched both counts as a loss.
"""
import json, shutil, sys
import numpy as np
import pandas as pd

from monitor import calc, data, plan, settings as s

OUT = data.ROOT / "web" / "trainer"
BEFORE, WAIT, AFTER, TAIL = 130, 10, 90, 3      # bars shown before, days an order is tried, longest trade, bars shown past the end
CASES, PER_FILE, APART = 480, 20, 90            # how many, per file, and the fewest days between two cases of one stock
COST = 0.002


def trade(o, h, l, c, ten, i, top, adr):
    """Follow the plan from the evening of bar `i`. Returns how it ended, the bars of the events, and the result in R."""
    level = top + 0.05
    for j in range(i + 1, min(i + 1 + WAIT, len(c))):
        if h[j] < level:
            continue
        buy = max(level, o[j])
        if buy > top * (1 + adr / 100):
            return {"end": "gap", "at": j}
        stop, risk = buy * (1 - adr / 100), buy * adr / 100
        out = {"buy": buy, "stop": stop, "on": j}
        left, won, guard = 1.0, 0.0, stop
        for k in range(j, min(j + AFTER, len(c))):
            if l[k] <= guard:
                price = guard if k == j else min(o[k], guard)
                return {**out, "end": "even" if guard > stop else "stop", "at": k, "r": won + left * (price - buy) / risk - COST * buy / risk}
            if k - j == 4 and c[k] > buy:
                won, left, guard, out["sale"] = (c[k] - buy) / risk / 3, 2 / 3, buy, k
            if k - j >= 4 and c[k] < ten[k]:
                return {**out, "end": "trail", "at": k, "r": won + left * (c[k] - buy) / risk - COST * buy / risk}
        return None                                     # still open when the prices ran out
    return {"end": "none", "at": i + WAIT} if i + WAIT < len(c) else None


def find(px, mom, adr, calls, start):
    cases = []
    dates = px["Close"].index
    dollars = (px["Close"] * px["Volume"]).rolling(20).mean()
    for t in mom.columns:
        o, h, l, c, v = (px[k][t].to_numpy(float) for k in ("Open", "High", "Low", "Close", "Volume"))
        ten, last = calc.average(px["Close"][t], "ema", 10).to_numpy(), -APART
        ok = ((mom[t] >= s.PLAN_NEAR_TOP) & (dollars[t] >= s.MIN_DOLLAR_VOLUME) & (px["Close"][t] >= s.MIN_PRICE) & (adr[t] >= 2)).to_numpy()
        for i in np.flatnonzero(ok):
            if i < max(start, 260) or i - last < APART or np.isnan(c[i - BEFORE:i + 1]).any():
                continue
            r = plan.check(h[:i + 1][-200:], l[:i + 1][-200:], c[:i + 1][-200:], dates[:i + 1][-200:], adr[t].iloc[i], mom[t].iloc[i])
            if not r or r["missed"] > 1 or not r["rules"][2][1] or (r["top"] / c[i] - 1) * 100 > adr[t].iloc[i]:      # rested, and close enough to break out
                continue
            done = trade(o, h, l, c, ten, i, r["top"], adr[t].iloc[i])
            if done is None:
                continue
            end = min(len(c) - 1, done["at"] + TAIL)
            part = slice(i - BEFORE + 1, end + 1)
            if np.isnan(np.r_[o[part], h[part], l[part], c[part]]).any():
                continue
            cents = lambda a: [int(x) for x in np.round(a[part] * 100)]
            here = lambda k: int(k - part.start)
            cases.append({"t": t, "from": f"{dates[i]:%Y-%m-%d}", "now": BEFORE - 1, "top": round(r["top"], 2), "adr": round(float(adr[t].iloc[i]), 1),
                          "up": bool(calls.iloc[i]), "rules": r["rules"], "o": cents(o), "h": cents(h), "l": cents(l), "c": cents(c),
                          "v": [int(x) for x in np.nan_to_num(v[part] / np.nanmean(v[i - 49:i + 1]) * 100)],
                          **{k: round(float(x), 2) if k in ("buy", "stop", "r") else here(x) if k in ("on", "at", "sale") else x for k, x in done.items()}})
            last = i
    return cases


def market_calls(index):
    """Whether the Nasdaq 100 was above at least 3 of its 4 averages, for every day."""
    return sum((index > a).astype(int) for a in calc.averages(index).values()) >= s.BULLISH_ABOVE


def main(px=None, years=10):
    info = data.members()
    if px is None:
        px = data.download(["^NDX", s.BENCHMARK, *info], start=f"{pd.Timestamp.now() - pd.DateOffset(years=years + 1):%Y-%m-%d}")
    days = px["Close"][s.BENCHMARK].dropna().index
    px = {k: f.reindex(days) for k, f in px.items() if k in data.FIELDS}
    calls = market_calls(px["Close"]["^NDX"].ffill())
    stocks = [t for t in info if t in px["Close"].columns]
    px = {k: f[stocks] for k, f in px.items()}
    ranks = [px["Close"].pct_change(n, fill_method=None).rank(axis=1, pct=True) * 99 for n in (21, 63, 126)]
    mom = ranks[0].combine(ranks[1], np.fmax).combine(ranks[2], np.fmax)
    adr = ((px["High"] / px["Low"]).rolling(20).mean() - 1) * 100
    cases = find(px, mom, adr, calls, days.searchsorted(days[-1] - pd.DateOffset(years=years)))
    rng = np.random.default_rng(7)
    groups = [[c for c in cases if sum(not r[1] for r in c["rules"]) == n] for n in (0, 1)]
    for n, g in enumerate(groups):
        r = [c["r"] for c in g if "r" in c]
        print(f"{['Every rule', 'One missed'][n]}: {len(g)} cases, {len(r)} bought, {np.mean([x > 0 for x in r]):.0%} won, {np.mean(r):+.2f}R on average")
    # Spread evenly over every outcome, from the worst to the best, so that the few on the site do as well on average as all of them
    take = [g[i] for g in (sorted(g, key=lambda c: c.get("r", -99)) for g in groups) for i in np.linspace(0, len(g) - 1, min(len(g), CASES // 2)).round().astype(int)]
    take = [take[i] for i in rng.permutation(len(take))]
    for c in take:
        c["name"] = info[c["t"]]["name"]
    shutil.rmtree(OUT, ignore_errors=True)
    OUT.mkdir(parents=True)
    for i in range(0, len(take), PER_FILE):
        (OUT / f"{i // PER_FILE}.json").write_text(json.dumps(take[i:i + PER_FILE], separators=(",", ":"), allow_nan=False), encoding="utf-8")
    r = [c["r"] for c in take if "r" in c]
    (OUT / "about.json").write_text(json.dumps({"cases": len(take), "per_file": PER_FILE, "average": round(float(np.mean(r)), 2), "won": round(float(np.mean([x > 0 for x in r]) * 100))}))
    print(f"Wrote {len(take)} cases, {sum(f.stat().st_size for f in OUT.iterdir()) / 1e6:.1f} MB")


if __name__ == "__main__":
    sys.exit(main())
