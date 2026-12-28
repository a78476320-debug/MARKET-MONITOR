"""The market environment: the two indexes against their averages, institutional selling, and breadth."""
import pandas as pd

from . import calc, settings as s


def index_row(ticker, close):
    c = close.dropna()
    avgs = calc.averages(c)
    last = c.iloc[-1]
    return {
        "t": ticker, "name": s.INDEXES[ticker], "last": last, "day": (last / c.iloc[-2] - 1) * 100,
        "avgs": [{"label": k, "value": a.iloc[-1], "above": bool(last > a.iloc[-1]),
                  "gap": (last / a.iloc[-1] - 1) * 100, "rising": bool(a.iloc[-1] > a.iloc[-6])} for k, a in avgs.items()],
        "above": sum(bool(last > a.iloc[-1]) for a in avgs.values()),
    }


def distribution_days(close, volume):
    """Days in the last 25 sessions when the index fell 0.2% or more on higher volume than the day before.
    One is dropped once the index closes 5% above it."""
    fell = (close.pct_change() * 100 <= s.DIST_DROP) & (volume > volume.shift())
    out = []
    for day in close.index[-s.DIST_WINDOW:]:
        if fell[day] and close[day:].max() < close[day] * (1 + s.DIST_RALLY / 100):
            out.append(day)
    return out


def follow_through(close, low_price, volume):
    """The state of the latest rally attempt after a 5% correction, within the last 60 sessions.
    A rally can have several follow-through days. This gives the first that still holds, or else the one that held longest:
    `lost` is the first later close below that day's low."""
    c = close.iloc[-s.HISTORY_DAYS:]
    low = c.idxmin()
    peak = close[:low].iloc[-s.HISTORY_DAYS:].max()
    fall = (c[low] / peak - 1) * 100
    if fall > -s.FTD_CORRECTION:
        return {"state": "none"}
    # Day 1 is the first higher close after the low.
    after = close[low:]
    ups = after.index[after.diff() > 0]
    base = {"low": low, "fall": fall}
    if not len(ups):
        return {"state": "falling", **base}
    rally = after[ups[0]:]
    change = close.pct_change() * 100
    found = None
    for day in rally.index[3:]:
        if change[day] >= s.FTD_GAIN and volume[day] > volume.shift()[day]:
            under = close[day:].index[close[day:] < low_price[day]]
            this = {"state": "confirmed", "date": day, "gain": change[day], "day": rally.index.get_loc(day) + 1,
                    "lost": under[0] if len(under) else None, **base}
            if not len(under):
                return this
            if not found or this["lost"] > found["lost"]:
                found = this
    return found or {"state": "attempt", "day": len(rally), **base}


def breadth(df):
    """% of the scanned stocks above their 50 SMA. Stocks too new to have one don't count."""
    return (df["50 SMA"].dropna() > 0).mean() * 100


def signs(indexes, share):
    """The three signs of a bullish market: each of the two indexes, then breadth, as the page shows it in whole %. Two of them decide."""
    return [i["above"] >= s.BULLISH_ABOVE for i in indexes] + [int(share + 0.5) > s.BULLISH_BREADTH]
