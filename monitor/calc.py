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


def gain(close, n):
    """% change over n days."""
    return (close.iloc[-1] / close.iloc[-1 - n] - 1) * 100


def percentile(series):
    """1 to 99, where 99 is the strongest."""
    return (series.rank(pct=True) * 98 + 1).round()


def rs_rating(close):
    """O'Neil-style rating: 12-month gain with the latest quarter counted twice, ranked 1 to 99.
    A stock without a full year of prices is measured from its first day."""
    first = close.bfill().iloc[0]
    roc = lambda n: close.iloc[-1] / (close.iloc[-1 - n] if len(close) > n else first).fillna(first) - 1
    return percentile(0.4 * roc(63) + 0.2 * (roc(126) + roc(189) + roc(252)))


def strength(close, bench):
    """The order of the top 15 lists: average 1 and 3-month performance against SPY."""
    return ((gain(close, 21) - gain(bench, 21) + gain(close, 63) - gain(bench, 63)) / 2).sort_values(ascending=False)


def against(close, bench):
    """% points ahead of SPY (or behind it) on each day since a common start 3 months ago."""
    c, b = close.iloc[-1 - s.COMPARE_DAYS:], bench.iloc[-1 - s.COMPARE_DAYS:]
    return (c / c.iloc[0]).sub(b / b.iloc[0], axis=0) * 100


def state(ahead):
    return None if pd.isna(ahead) else "Leading" if ahead >= 0 else "Lagging"


VOLUME_CURVE = ([0, 0.077, 0.154, 0.231, 0.385, 0.538, 0.692, 0.846, 0.923, 1],
                [0, 0.14, 0.22, 0.29, 0.41, 0.51, 0.61, 0.73, 0.81, 1])


def volume_share(progress):
    """Roughly how much of a day's volume has traded this far through the session (0 to 1).
    Trading is heaviest near the open and the close. The curve is approximate."""
    return float(np.interp(progress, *VOLUME_CURVE))
