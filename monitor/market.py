"""The market environment tab: indexes against their averages, institutional selling, and breadth."""
import pandas as pd

from . import calc, settings as s


def index_row(ticker, close):
    c = close.dropna()
    avgs = calc.averages(c)
    above = pd.DataFrame({k: c > a for k, a in avgs.items()})
    last = c.iloc[-1]
    return {
        "t": ticker, "name": s.INDEXES[ticker], "last": last, "day": (last / c.iloc[-2] - 1) * 100,
        "from_high": (last / c.iloc[-252:].max() - 1) * 100,
        "avgs": [{"label": k, "value": a.iloc[-1], "above": bool(last > a.iloc[-1]),
                  "gap": (last / a.iloc[-1] - 1) * 100, "rising": bool(a.iloc[-1] > a.iloc[-6])} for k, a in avgs.items()],
        "above": int(above.iloc[-1].sum()),
        "history": above.sum(axis=1).iloc[-s.HISTORY_DAYS:].astype(int).tolist(),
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
    `lost` is the first later close below the follow-through day's low, which usually means it failed."""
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
    for day in rally.index[3:]:
        if change[day] >= s.FTD_GAIN and volume[day] > volume.shift()[day]:
            under = close[day:].index[close[day:] < low_price[day]]
            return {"state": "confirmed", "date": day, "gain": change[day], "day": rally.index.get_loc(day) + 1,
                    "lost": under[0] if len(under) else None, **base}
    return {"state": "attempt", "day": len(rally), **base}


def stock_breadth(px):
    """How the scanned stocks are doing, per day."""
    close, high, low = px["Close"], px["High"], px["Low"]
    known = lambda flags, basis: flags.sum(axis=1) / basis.notna().sum(axis=1) * 100
    out = pd.DataFrame({label: known(close > a, a) for label, a in calc.averages(close).items() if label != "10 EMA"})
    prior = lambda frame, how: getattr(frame.shift().rolling(251, min_periods=200), how)()
    out["highs"] = (high > prior(high, "max")).sum(axis=1)
    out["lows"] = (low < prior(low, "min")).sum(axis=1)
    change = close.pct_change(fill_method=None) * 100
    out["up4"], out["down4"] = (change >= 4).sum(axis=1), (change <= -4).sum(axis=1)
    out["advancing"], out["declining"] = (change > 0).sum(axis=1), (change < 0).sum(axis=1)
    return out.iloc[-s.HISTORY_DAYS:]


def sector_breadth(close):
    """% of the sector ETFs above their 21 EMA and 50 SMA, per day."""
    avgs = calc.averages(close)
    return pd.DataFrame({k: (close > avgs[k]).sum(axis=1) / close.shape[1] * 100 for k in ("21 EMA", "50 SMA")})
