"""Finds two shapes in the range a stock rests in: the volatility contraction pattern (VCP) and the wedge.

They are labels for the eye, not rules of the plan. All places are given as bars back from the last one, which is 0.
"""
import numpy as np

from . import settings as s


def pullbacks(high, low, step):
    """The falls within a range, as [bar of the high, high, bar of the low, low]. A turn counts once price has moved `step` % from it."""
    legs, top, bottom = [], 0, None
    for i in range(1, len(high)):
        if bottom is None:                      # from a high, waiting for a fall
            if high[i] >= high[top]:
                top = i
            elif low[i] <= high[top] * (1 - step / 100):
                bottom = i
        elif low[i] < low[bottom]:
            bottom = i
        elif high[i] >= low[bottom] * (1 + step / 100) and i > bottom:
            legs.append([top, high[top], bottom, low[bottom]])
            top, bottom = i, None
    if bottom is not None:
        legs.append([top, high[top], bottom, low[bottom]])
    return legs


def vcp(high, low, volume, start, adr):
    """Two or more pullbacks, each clearly smaller than the one before, while volume dries up. Counted from the deepest."""
    if len(high) - 1 - start < s.VCP_DAYS:
        return None
    legs = pullbacks(high[start:], low[start:], adr * s.VCP_STEP)
    depth = [(1 - lo / hi) * 100 for _, hi, _, lo in legs]
    if len(legs) < 2:
        return None
    first = int(np.argmax(depth))
    legs, depth = legs[first:], depth[first:]
    dry = np.nanmean(volume[-5:]) / np.nanmean(volume[-50:]) if np.nansum(volume[-50:]) else np.nan
    if len(legs) < 2 or any(b > a * s.VCP_SHRINK for a, b in zip(depth, depth[1:])) or not dry < 1:
        return None
    end = len(high) - 1 - start
    return {"legs": [[end - a, float(hi), end - b, float(lo)] for a, hi, b, lo in legs], "depths": [round(float(d), 1) for d in depth], "dry": round(float(dry) * 100)}


def wedge(high, low, start, adr):
    """A falling line over the highs and a rising one under the lows, each touched at least twice, that have closed in on each other."""
    h, l = high[start:], low[start:]
    n = len(h)
    if n - 1 < s.WEDGE_DAYS:
        return None
    x, near = np.arange(n), adr * s.WEDGE_TOUCH / 100
    a = int(np.argmin(l[:-3]))
    if a > n / 2 or n - a < 5:                  # a low in the later half is a fall and a recovery, not a squeeze
        return None
    over = (h[3:] - h[0]) / x[3:]
    under = (l[a + 2:] - l[a]) / (x[a + 2:] - a)
    up, lo = h[0] + over.max() * x, l[a] + under.min() * (x - a)
    if over.max() >= 0 or under.min() <= 0 or (up[-1] - lo[-1]) > s.WEDGE_CLOSE * (up[a] - lo[a]) or up[-1] <= lo[-1]:
        return None
    apart = lambda hits: 1 + int((np.diff(hits) > 1).sum()) if len(hits) else 0         # days in a row are one touch
    if (h > up * (1 + near)).any() or apart(x[h >= up * (1 - near)]) < 2 or apart(x[a:][l[a:] <= lo[a:] * (1 + near)]) < 2:
        return None
    return {"up": [n - 1, float(up[0]), 0, float(up[-1])], "low": [n - 1 - a, float(lo[a]), 0, float(lo[-1])]}


def find(high, low, volume, days, adr):
    """Both shapes, for a range that began `days` bars ago. Empty if it has neither."""
    start = len(high) - 1 - days
    if days < 2 or start < 0 or not adr > 0 or np.isnan(high[start:]).any() or np.isnan(low[start:]).any():
        return {}
    return {k: v for k, v in (("vcp", vcp(high, low, volume, start, adr)), ("wedge", wedge(high, low, start, adr))) if v}
