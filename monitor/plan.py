"""The owner's breakout plan, checked against every stock. The rules are those of the plan, version 2026-12-30b.

What a chart leaves to the eye has to be a number here, so a check can only say that a stock is worth a look.
"""
import numpy as np
import pandas as pd

from . import calc, settings as s

NAMES = {"strength": "Strong", "run": "Big move", "rest": "Rested", "tight": "Tightening", "lows": "Higher lows", "averages": "Riding its averages", "price": "Right price"}


def base(high, low, dates, adr):
    """The range a stock is resting in: its `top`, and the place in the arrays of its `start`, the day of that high.
    The plan counts from the highest day. A range that has lasted 2 weeks may edge up a little, so there it counts from the first day
    that came within PLAN_EDGE ADRs of the top."""
    n = min(len(high), s.PLAN_REST[1] + 1)
    window = high[-n:]
    top = np.nanmax(window)
    last = len(high) - 1 - int(np.nanargmax(window[::-1]))
    first = len(high) - n + int(np.nanargmax(window >= top * (1 - s.PLAN_EDGE * adr / 100)))
    buy_day = dates[-1] + pd.offsets.BDay(1)
    return top, first if (buy_day - dates[first]).days >= s.PLAN_LONG else last


def check(high, low, close, dates, adr, mom):
    """What the plan says about one stock: each rule as [name, passed, why], the range `top`, the `skip` price, and how many `days` it has rested."""
    if not adr == adr or len(close) < 64 or np.isnan(close[-64:]).any():
        return None
    top, start = base(high, low, dates, adr)
    days = len(high) - 1 - start
    floor = np.nanmin(low[max(0, start - s.COMPARE_DAYS):start + 1])
    run = (high[start] / floor - 1) * 100
    lows, half = low[start + 1:], (days + 1) // 2
    early, late = (np.nanmin(lows[:half]), np.nanmin(lows[half:])) if days >= 2 else (np.nan, np.nan)
    now = (high[-s.PLAN_TIGHT:] / low[-s.PLAN_TIGHT:] - 1).mean() * 100
    c = pd.Series(close).dropna()
    ten, twenty, fifty = (calc.average(c, kind, n) for kind, n in (("ema", 10), ("ema", 20), ("sma", 50)))
    rising = ten.iloc[-1] > ten.iloc[-4] and twenty.iloc[-1] > twenty.iloc[-4]
    over = [n for n, a in ((10, ten), (20, twenty), (50, fifty)) if close[-1] <= a.iloc[-1]]
    limit = (top + 0.05) * 1.005
    money = "${:,.2f}".format
    rules = {
        "strength": (mom >= s.PLAN_TOP, f"its best 1, 3 or 6-month gain is in the top {max(1, 100 - int(mom))}%"),
        "run": (run >= s.PLAN_RUN, f"up {run:.0f}% before the rest"),
        "rest": (s.PLAN_REST[0] <= days <= s.PLAN_REST[1], f"{days} trading day{'' if days == 1 else 's'} since the high" + (", too long" if days > s.PLAN_REST[1] else f", and the plan wants {s.PLAN_REST[0]}" if days < s.PLAN_REST[0] else "")),
        "tight": (now < adr, f"{now:.1f}% a day lately, against {adr:.1f}% usually"),
        "lows": (bool(late >= early), "too early to say" if days < 2 else f"{money(early)}, then {money(late)}"),
        "averages": (bool(rising and not over), f"below its {over[0]}-day average" if over else "above its 10, 20 and 50-day averages" + ("" if rising else ", but they are not rising")),
        "price": (limit <= s.PLAN_MAX_PRICE, f"at most {money(limit)} at the break"),
    }
    return {"rules": [[NAMES[k], bool(ok), why] for k, (ok, why) in rules.items()], "top": top, "skip": top * (1 + adr / 100), "days": days,
            "run": round(float(run)), "tight": round(float(now / adr), 2), "missed": sum(not ok for ok, _ in rules.values()), "short": bool((dates[-1] + pd.offsets.BDay(1) - dates[start]).days < s.PLAN_LONG)}


def scan(px, df):
    """Every stock that passes the whole plan, and every one that misses a single rule. The closest to its range top first."""
    found = []
    for t in df.index[df.traded & (df.dollars >= s.MIN_DOLLAR_VOLUME) & (df.mom >= s.PLAN_NEAR_TOP) & (df["50 SMA"] > 0) & (df.adr10 >= s.QUIET_ADR)]:
        r = check(*(px[k][t].to_numpy(float) for k in ("High", "Low", "Close")), px["Close"].index, df.adr[t], df.mom[t])
        if r and r["missed"] <= 1:
            found.append((r["top"] / df["last"][t] - 1, t, r))
    found.sort(key=lambda f: f[:2])
    return {name: [{"t": t, **r} for _, t, r in found if r["missed"] == n] for name, n in (("plan", 0), ("almost", 1))}
