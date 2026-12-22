"""Small building blocks shared by every tab. Frames are dates down, tickers across."""
import numpy as np
import pandas as pd

from . import settings as s


def average(c, kind, n):
    return c.ewm(span=n, adjust=False, min_periods=n).mean() if kind == "ema" else c.rolling(n).mean()


def averages(c):
    return {label: average(c, kind, n) for label, kind, n in s.AVERAGES}


def adr(px, n=20):
    """Average daily range, in %: the typical high-to-low move of the last n days."""
    return ((px["High"] / px["Low"]).rolling(n, min_periods=n // 2).mean() - 1) * 100


def gain(close, n, ago=0):
    """% change over n days, ending `ago` days back."""
    end = -1 - ago
    return (close.iloc[end] / close.iloc[end - n] - 1) * 100


def percentile(series):
    """1 to 99, where 99 is the strongest."""
    return (series.rank(pct=True) * 98 + 1).round()


def rs_rating(close, ago=0):
    """O'Neil-style rating: 12-month gain with the latest quarter counted twice, ranked 1 to 99.
    A stock without a full year of prices is measured from its first day."""
    c = close.iloc[:len(close) - ago]
    first = c.bfill().iloc[0]
    roc = lambda n: c.iloc[-1] / (c.iloc[-1 - n] if len(c) > n else first).fillna(first) - 1
    return percentile(0.4 * roc(63) + 0.2 * (roc(126) + roc(189) + roc(252)))


def strength(close, bench, ago=0):
    """The RS score behind the top 15 lists: average 1 and 3-month performance against SPY,
    then the share of the group that each ticker matches or beats."""
    m1, m3 = (gain(close, n, ago) - gain(bench, n, ago) for n in (21, 63))
    df = pd.DataFrame({"m1": m1, "m3": m3, "avg": (m1 + m3) / 2})
    df["score"] = df.avg.rank(pct=True) * 100
    df["rank"] = df.avg.rank(ascending=False, method="first")
    return df.sort_values("avg", ascending=False)


def rotation(close, bench):
    """Where each ticker stands against SPY (x), and whether that is getting better or worse (y).
    x: % gap between the RS line (price / SPY) and its own 50-day average.  y: change in x over 10 days."""
    line = close.div(bench, axis=0)
    x = ((line / line.rolling(s.ROTATION_BASE).mean() - 1) * 100).ewm(span=5, adjust=False).mean()
    return x, x - x.shift(s.ROTATION_CHANGE)


def state(x, y):
    if pd.isna(x) or pd.isna(y):
        return None
    return ("Leading" if y >= 0 else "Weakening") if x >= 0 else ("Improving" if y >= 0 else "Lagging")


VOLUME_CURVE = ([0, 0.077, 0.154, 0.231, 0.385, 0.538, 0.692, 0.846, 0.923, 1],
                [0, 0.14, 0.22, 0.29, 0.41, 0.51, 0.61, 0.73, 0.81, 1])


def volume_share(progress):
    """Roughly how much of a day's volume has traded this far through the session (0 to 1).
    Trading is heaviest near the open and the close. The curve is approximate."""
    return float(np.interp(progress, *VOLUME_CURVE))
