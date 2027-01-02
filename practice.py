"""Makes the mornings of Entry practice: real 5-minute charts of days on which a stock from the plan's list broke out.

    python practice.py

Yahoo keeps 5-minute prices for 60 days, so this only reaches back that far. The order, its fill and its stop follow the plan at 10:30,
and the exits after the first day follow trainer.py.
"""
import json, sys

import numpy as np
import pandas as pd

import trainer
from monitor import calc, data, settings as s

OUT = data.ROOT / "web" / "entries.json"
OPENING, MORNING, FULL = 6, 12, 78          # 5-minute bars until 10:00, until 10:30, and in a whole day
BEFORE = 100                                # daily bars shown


def order(top, adr, high, low, now):
    """The plan's 10:30 order, without the share count, which depends on the account."""
    level = round(max(top, high) + .05, 2)
    limit = round(now, 2) if now > level else int(round(level * 100) * 1.005 + 1e-6) / 100
    stop = round(low - .05, 2)
    skip = [name for name, bad in (("far", limit > top * (1 + adr / 100)), ("wide", (limit - stop) / limit * 100 > adr)) if bad]
    return {"level": level, "limit": limit, "stop": stop, "skip": skip}


def fill(o, h, l, c, now, q):
    """(bar, price) of the buy after 10:30, or None. A stop-limit order that is jumped over waits for the price to come back to its limit."""
    if now > q["level"]:
        return MORNING, q["limit"]
    live = False
    for i in range(MORNING, len(c)):
        if not live and h[i] >= q["level"]:
            live = True
            if o[i] <= q["limit"]:
                return i, max(q["level"], o[i])
            if l[i] <= q["limit"]:
                return i, q["limit"]
        elif live and l[i] <= q["limit"]:
            return i, min(q["limit"], o[i])
    return None


def main(px=None, five=None):
    info = data.members()
    if px is None:
        px = data.download(["^NDX", s.BENCHMARK, *info])
    px, mom, adr, calls, days = trainer.prepare(px, info)
    first = days[-1] - pd.Timedelta(days=84)
    cases = [c for c in trainer.find(px, mom, adr, calls, days.searchsorted(first) - trainer.WAIT, still_open=True) if ("on" in c or c["end"] == "gap") and c["top"] <= s.PLAN_MAX_PRICE]
    where = {id(c): days.get_loc(pd.Timestamp(c["from"])) + c.get("on", c["at"]) - c["now"] for c in cases}
    if five is None:
        five = data.download(sorted({c["t"] for c in cases}), period="60d", interval="5m")
    five = {k: f.tz_convert("America/New_York") for k, f in five.items()}
    out = []
    for c in cases:
        t, j = c["t"], where[id(c)]
        if t not in five["Close"]:
            continue
        bars = pd.DataFrame({k: five[k][t] for k in data.FIELDS})
        of = lambda d: bars[bars.index.normalize().tz_localize(None) == d].between_time("09:30", "15:55")
        day, eve = of(days[j]), of(days[j - 1])
        if len(day) != FULL or len(eve) != FULL or day.isna().any().any() or eve.isna().any().any():
            continue                            # early closes too: the plan doesn't buy on those
        if abs(day.High.max() / px["High"][t].iloc[j] - 1) > .01 or abs(day.Low.min() / px["Low"][t].iloc[j] - 1) > .01:
            continue                            # the two don't agree, so one of them is wrong
        o, h, l, cl = (day[k].to_numpy(float) for k in ("Open", "High", "Low", "Close"))
        high, low, now, a = h[:OPENING].max(), l[:MORNING].min(), float(o[MORNING]), round(float(adr[t].iloc[j - 1]), 1)
        q = order(c["top"], a, round(high, 2), round(low, 2), now)
        O, H, L, C = (px[k][t].to_numpy(float) for k in ("Open", "High", "Low", "Close"))
        got, end = fill(o, h, l, cl, now, q), j
        res = {}
        if got:
            i, buy = got
            hit = next((k for k in range(i, FULL) if l[k] <= q["stop"]), None)
            res = {"fill": int(i), "buy": round(float(buy), 2)}
            if hit is not None:
                res |= {"hit": hit, "end": "stop", "r": (q["stop"] - buy) / (buy - q["stop"]) - trainer.COST * buy / (buy - q["stop"])}
            else:
                done = trainer.follow(O, H, L, C, calc.average(px["Close"][t], "ema", 10).to_numpy(), j, buy, q["stop"], first=j + 1)
                end = done["at"]
                res |= {"end": done["end"], "r": done["r"], "at": end - j, **({"sale": 4} if "sale" in done else {})}
            res["r"] = round(float(res["r"]), 2)
        cents = lambda x: [int(v) for v in np.round(np.asarray(x, float) * 100)]
        part = slice(j - BEFORE, min(end + 3, len(C) - 1) + 1)
        both = pd.concat([eve, day])
        out.append({"t": t, "name": info[t]["name"], "date": f"{days[j]:%Y-%m-%d}", "top": c["top"], "adr": a, "up": bool(calls.iloc[j - 1]), "high": round(float(high), 2), "low": round(float(low), 2),
                    "now": round(float(now), 2), **q, **res, "five": [cents(both[k]) for k in ("Open", "High", "Low", "Close")], "fv": [int(x) for x in both.Volume / both.Volume.max() * 100],
                    "daily": [cents(x[part]) for x in (O, H, L, C)], "dv": [int(x) for x in np.nan_to_num(px["Volume"][t].to_numpy(float)[part] / np.nanmax(px["Volume"][t].to_numpy(float)[part]) * 100)]})
    rng = np.random.default_rng(3)
    out = [out[i] for i in rng.permutation(len(out))]
    OUT.write_text(json.dumps(out, separators=(",", ":"), allow_nan=False), encoding="utf-8")
    take = [c for c in out if not c["skip"]]
    r = [c["r"] for c in take if "r" in c]
    print(f"Wrote {len(out)} mornings, {OUT.stat().st_size / 1e6:.1f} MB. {len(out) - len(take)} to skip, {len(take) - len(r)} never filled, {len(r)} bought: {np.mean([x > 0 for x in r]):.0%} ahead, {np.mean(r):+.2f}R on average")


if __name__ == "__main__":
    sys.exit(main())
