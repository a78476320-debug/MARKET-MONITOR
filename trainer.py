"""Makes the cases of the Replay Trainer: real charts of the past, stopped on the evening the plan would have had them on its list.

  python trainer.py          takes about 10 minutes, and only needs to run when you want fresh cases

About half of them passed every rule of the plan that day, and the others missed one, so that there is something to choose from.
What came next is worked out by the plan's own exits. Daily prices can't show what happened within a day, so the stop is 1 ADR below
the buy price instead of the low of the morning, and a day that touched both counts as a loss.
"""
import json, shutil, sys
import numpy as np
import pandas as pd

from monitor import calc, data, patterns, plan, settings as s

OUT = data.ROOT / "web" / "trainer"
BEFORE, WAIT, AFTER, TAIL = 130, 10, 90, 3      # bars shown before, days an order is tried, longest trade, bars shown past the end
CASES, PER_FILE, APART = 480, 20, 90            # how many, per file, and the fewest days between two cases of one stock
COST = 0.002
HOME_RUN = 3                                    # a home run made at least this many times its risk


def trade(o, h, l, c, ten, i, top, adr, still_open=False):
    """Follow the plan from the evening of bar `i`. Returns how it ended, the bars of the events, and the result in R."""
    level = top + 0.05
    for j in range(i + 1, min(i + 1 + WAIT, len(c))):
        if h[j] < level:
            continue
        buy = max(level, o[j])
        if buy > top * (1 + adr / 100):
            return {"end": "gap", "at": j}
        stop, risk = buy * (1 - adr / 100), buy * adr / 100
        done = follow(o, h, l, c, ten, j, buy, stop)
        return done if still_open or done["end"] != "open" else None
    return {"end": "none", "at": i + WAIT} if i + WAIT < len(c) else None


def follow(o, h, l, c, ten, j, buy, stop, first=None):
    """The exits of the plan for a trade bought on bar `j`. The stop is watched from bar `first`, by default the buy day itself."""
    out, risk = {"buy": buy, "stop": stop, "on": j}, buy - stop
    left, won, guard = 1.0, 0.0, stop
    for k in range(j if first is None else first, min(j + AFTER, len(c))):
        if l[k] <= guard:
            price = guard if k == j else min(o[k], guard)
            return {**out, "end": "even" if guard > stop else "stop", "at": k, "r": won + left * (price - buy) / risk - COST * buy / risk}
        if k - j == 4 and c[k] > buy:
            won, left, guard, out["sale"] = (c[k] - buy) / risk / 3, 2 / 3, buy, k
        if k - j >= 4 and c[k] < ten[k]:
            return {**out, "end": "trail", "at": k, "r": won + left * (c[k] - buy) / risk - COST * buy / risk}
    k = min(j + AFTER, len(c)) - 1                      # still open when the prices ran out
    return {**out, "end": "open", "at": k, "r": won + left * (c[k] - buy) / risk - COST * buy / risk}


def find(px, mom, adr, calls, start, still_open=False):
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
            done = trade(o, h, l, c, ten, i, r["top"], adr[t].iloc[i], still_open)
            if done is None:
                continue
            end = min(len(c) - 1, done["at"] + TAIL)
            part = slice(i - BEFORE + 1, end + 1)
            if np.isnan(np.r_[o[part], h[part], l[part], c[part]]).any():
                continue
            cents = lambda a: [int(x) for x in np.round(a[part] * 100)]
            here = lambda k: int(k - part.start)
            shape = patterns.find(h[i - BEFORE + 1:i + 1], l[i - BEFORE + 1:i + 1], v[i - BEFORE + 1:i + 1], r["days"], adr[t].iloc[i])
            cases.append({"t": t, "from": f"{dates[i]:%Y-%m-%d}", "now": BEFORE - 1, "top": round(r["top"], 2), "adr": round(float(adr[t].iloc[i]), 1),
                          "up": bool(calls.iloc[i]), "rules": r["rules"], "days": r["days"], "run": r["run"], "tight": r["tight"], "dry": round(float(np.nanmean(v[i - 4:i + 1]) / np.nanmean(v[i - 49:i + 1])), 2), **shape, "o": cents(o), "h": cents(h), "l": cents(l), "c": cents(c),
                          "v": [int(x) for x in np.nan_to_num(v[part] / np.nanmean(v[i - 49:i + 1]) * 100)],
                          **{k: round(float(x), 2) if k in ("buy", "stop", "r") else here(x) if k in ("on", "at", "sale") else x for k, x in done.items()}})
            last = i
    return cases


def market_calls(index):
    """Whether the Nasdaq 100 was above at least 3 of its 4 averages, for every day."""
    return sum((index > a).astype(int) for a in calc.averages(index).values()) >= s.BULLISH_ABOVE


def prepare(px, info):
    """Prices of the stocks alone, with their strength, ADR and the market call of every day."""
    days = px["Close"][s.BENCHMARK].dropna().index
    px = {k: f.reindex(days) for k, f in px.items() if k in data.FIELDS}
    calls = market_calls(px["Close"]["^NDX"].ffill())
    stocks = [t for t in info if t in px["Close"].columns]
    px = {k: f[stocks] for k, f in px.items()}
    ranks = [px["Close"].pct_change(n, fill_method=None).rank(axis=1, pct=True) * 99 for n in (21, 63, 126)]
    mom = ranks[0].combine(ranks[1], np.fmax).combine(ranks[2], np.fmax)
    adr = ((px["High"] / px["Low"]).rolling(20).mean() - 1) * 100
    return px, mom, adr, calls, days


def kind(c):
    return (tuple(r[0] for r in c["rules"] if not r[1]), "vcp" in c, "wedge" in c)


def lookalikes(homes, pool):
    """For each home run the trade that looked most like it beforehand, missed the same rule if any, and was stopped out at a full loss."""
    seen = lambda c: np.array([np.log(c["run"]), np.log(c["days"]), c["tight"] * 3, np.log(c["dry"]), np.log(c["adr"])])
    left, out = [c for c in pool if c["end"] == "stop"], []
    for c in homes:
        best = min(left, key=lambda q: (sum(a != b for a, b in zip(kind(q), kind(c))), np.square(seen(q) - seen(c)).sum()))
        left.remove(best)
        out.append(best)
    return out


def compare(cases):
    """The middle home run beside the middle of all trades, for what could be seen before the buy and what came after."""
    traded = [c for c in cases if "r" in c]
    fourth = lambda c: (c["c"][c["on"] + 4] / 100 - c["buy"]) / (c["buy"] - c["stop"]) if c["at"] >= c["on"] + 4 else -1.0
    mid, share = lambda f: lambda g: float(np.median([f(c) for c in g])), lambda f: lambda g: float(np.mean([f(c) for c in g]) * 100)
    rows = [("Gain before the rest", "%", mid(lambda c: c["run"])), ("Days rested", "", mid(lambda c: c["days"])), ("ADR", "%", mid(lambda c: c["adr"])),
            ("Last 3 days, against its ADR", "%", mid(lambda c: c["tight"] * 100)), ("Volume in the last 5 days, against usual", "%", mid(lambda c: c["dry"] * 100)),
            ("Had a VCP", "%", share(lambda c: "vcp" in c)), ("Had a wedge", "%", share(lambda c: "wedge" in c)), ("Market was bullish", "%", share(lambda c: c["up"])),
            ("Result on day 4", "R", mid(fourth)), ("Days held", "", mid(lambda c: c["at"] - c["on"]))]
    homes = [c for c in traded if c["r"] >= HOME_RUN]
    return [[name, unit, round(f(homes), 1), round(f(traded), 1)] for name, unit, f in rows]


def main(px=None, years=10):
    info = data.members()
    if px is None:
        px = data.download(["^NDX", s.BENCHMARK, *info], start=f"{pd.Timestamp.now() - pd.DateOffset(years=years + 1):%Y-%m-%d}")
    px, mom, adr, calls, days = prepare(px, info)
    cases = find(px, mom, adr, calls, days.searchsorted(days[-1] - pd.DateOffset(years=years)))
    rng = np.random.default_rng(7)
    groups = [[c for c in cases if sum(not r[1] for r in c["rules"]) == n] for n in (0, 1)]
    for n, g in enumerate(groups):
        r = [c["r"] for c in g if "r" in c]
        print(f"{['Every rule', 'One missed'][n]}: {len(g)} cases, {len(r)} bought, {np.mean([x > 0 for x in r]):.0%} won, {np.mean(r):+.2f}R on average")
    # Spread evenly over every outcome, from the worst to the best, so that the few on the site do as well on average as all of them
    take = [g[i] for g in (sorted(g, key=lambda c: c.get("r", -99)) for g in groups) for i in np.linspace(0, len(g) - 1, min(len(g), CASES // 2)).round().astype(int)]
    take = [take[i] for i in rng.permutation(len(take))]
    homes = sorted((c for g in groups for c in g if c.get("r", 0) >= HOME_RUN), key=lambda c: -c["r"])
    asked = {id(c): n for n, c in enumerate(take)}
    fails = lookalikes(homes, [c for g in groups for c in g if id(c) not in asked])
    for c in [*take, *homes, *fails]:
        c["name"] = info[c["t"]]["name"]
    shutil.rmtree(OUT, ignore_errors=True)
    OUT.mkdir(parents=True)
    for i in range(0, len(take), PER_FILE):
        (OUT / f"{i // PER_FILE}.json").write_text(json.dumps(take[i:i + PER_FILE], separators=(",", ":"), allow_nan=False), encoding="utf-8")
    # A home run that is also in the quiz carries its number there, so that the page can keep it back until it has been answered.
    (OUT / "home.json").write_text(json.dumps({"trades": sum("r" in c for c in cases), "compare": compare(cases), "runs": [{**c, **({"n": asked[id(c)]} if id(c) in asked else {}), "twin": f} for c, f in zip(homes, fails)]},
                                              separators=(",", ":"), allow_nan=False), encoding="utf-8")
    r = [c["r"] for c in take if "r" in c]
    (OUT / "about.json").write_text(json.dumps({"cases": len(take), "per_file": PER_FILE, "average": round(float(np.mean(r)), 2), "won": round(float(np.mean([x > 0 for x in r]) * 100))}))
    print(f"Wrote {len(take)} cases, {sum(f.stat().st_size for f in OUT.iterdir()) / 1e6:.1f} MB")


if __name__ == "__main__":
    sys.exit(main())
