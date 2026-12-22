"""Everything measured per stock: ratings, buy points and the top swing trading list."""
import numpy as np
import pandas as pd

from . import calc, settings as s


# ---------- buy points ----------

def tight_range(high, low, close, adr):
    """(high, days) of the longest recent stretch, 5 to 15 days, that stayed inside 2 ADRs. None if there is none."""
    best = None
    for n in range(s.RANGE_BARS[0], min(s.RANGE_BARS[1], len(high)) + 1):
        top = np.nanmax(high[-n:])
        if (top - np.nanmin(low[-n:])) / close[-1] * 100 > s.RANGE_MAX_ADR * adr:
            break
        best = top, n
    return best


def level(high, low, close, adr):
    """The price a breakout would start from: the high of a tight range, or else the high of the base."""
    found = tight_range(high, low, close, adr)
    if found:
        return {"price": found[0], "days": found[1], "kind": "range"}
    window = high[-s.BASE_WINDOW:]
    days = int(np.nanargmax(window[::-1]))      # bars since the latest high of the window
    return {"price": window[-1 - days], "days": days, "kind": "base"} if days >= s.BASE_MIN_BARS else None


def buy_point(high, low, close, adr):
    """The level to watch. If the latest close is the first one above the level that stood
    before today, today is the breakout, and that level is returned with broke=True."""
    before = level(high[:-1], low[:-1], close[:-1], adr)
    if before and close[-1] > before["price"] >= close[-2]:
        return {**before, "broke": True}
    now = level(high, low, close, adr)
    return {**now, "broke": False} if now else None


# ---------- one row per stock ----------

def measure(px, bench, info, share=1.0, live=False):
    """`share` is how much of a normal day's volume should have traded by now; `live` means today isn't finished."""
    close, high, low, vol = (px[k] for k in ("Close", "High", "Low", "Volume"))
    last = close.iloc[-1]
    avgs = calc.averages(close)
    ranges = calc.adr(px)
    adr = ranges.iloc[-1]
    done = vol.iloc[:-1] if live else vol
    usual = vol.shift().rolling(50, min_periods=20).mean()

    df = pd.DataFrame({
        "last": last, "day": gain_or_nan(close, 1), "adr": adr,
        "dollars": (close * vol).iloc[-21:-1].mean(), "volx": vol.iloc[-1] / usual.iloc[-1] / share,
        "dry": done.iloc[-5:].mean() / done.iloc[-50:].mean(),
        "rs": calc.rs_rating(close),
        "g1": gain_or_nan(close, 21), "g3": gain_or_nan(close, 63), "g6": gain_or_nan(close, 126),
        "from_high": (last / high.iloc[-252:].max() - 1) * 100,
        "range5": (high.iloc[-5:].max() - low.iloc[-5:].min()) / last * 100 / adr,
        "traded": px["Traded"].iloc[-1],
    })
    df["mom"] = pd.concat([calc.percentile(df[k]) for k in ("g1", "g3", "g6")], axis=1).max(axis=1)
    for label, a in avgs.items():
        df[label] = (last / a.iloc[-1] - 1) * 100       # NaN when the stock is too new
    df["rising50"] = avgs["50 SMA"].iloc[-1] > avgs["50 SMA"].iloc[-11]
    df["stacked"] = avgs["50 SMA"].iloc[-1] > avgs["200 SMA"].iloc[-1]
    df["extended"] = df["50 SMA"] / adr
    df["m3"] = calc.against(close, bench).iloc[-1]
    df["state"] = df.m3.map(calc.state)
    for k in ("name", "group"):
        df[k] = [info[t][k] for t in df.index]

    H, L, C = (f.to_numpy() for f in (high, low, close))
    buys = [buy_point(H[:, j], L[:, j], C[:, j], a) if a == a else None for j, a in enumerate(adr)]
    df["buy"] = [b["price"] if b else np.nan for b in buys]
    df["broke"] = [bool(b and b["broke"]) for b in buys]
    df["to_buy"] = (df.buy / df["last"] - 1) * 100
    return df


def gain_or_nan(close, n):
    return calc.gain(close, n) if len(close) > n else pd.Series(np.nan, close.columns)


# ---------- top swing trading stocks ----------

def swing_list(df):
    """Leaders in an uptrend, close to a buy point. The filters are pass or fail; the score only sets the order."""
    ok = (df.traded & (df["last"] >= s.MIN_PRICE) & (df.dollars >= s.MIN_DOLLAR_VOLUME) & (df.adr >= s.MIN_ADR)
          & (df.rs >= s.MIN_RS) & (df.mom >= s.MIN_MOMENTUM)
          & (df["50 SMA"] > 0) & (df["200 SMA"] > 0) & df.rising50 & df.stacked
          & (df["21 EMA"] > -0.5 * df.adr) & (df.from_high >= -s.MAX_FROM_HIGH) & (df.extended < s.EXTENDED_ADR))
    d = df[ok].copy()
    d["dist"] = d.to_buy / d.adr                       # ADRs below the buy point; negative once through it
    d = d[(d.dist <= s.MAX_TO_BUY) & (d.dist >= -s.MAX_PAST_BUY)]
    group = df[df.group != ""].groupby("group").rs
    rank = group.mean()[group.size() >= s.GROUP_MIN_STOCKS].rank(pct=True)
    clip = lambda v: v.clip(0, 1)
    d["score"] = (25 * d.rs / 99 + 15 * d.mom / 99                  # strength
                  + 20 * clip(1 - d.dist.abs() / s.MAX_TO_BUY)      # close to the buy point
                  + 20 * clip((3 - d.range5) / 2)                   # tight: full marks at 1 ADR for the week, none at 3
                  + 10 * clip((1.2 - d.dry) / 0.6)                  # quiet: full marks at 0.6x usual volume, none at 1.2x
                  + 10 * d.group.map(rank).fillna(0.5))             # strong industry group
    d["status"] = np.select([d.broke, d.dist <= 0.5], ["Breaking out", "At buy point"], "Setting up")
    return d.sort_values("score", ascending=False).head(s.TOP_SWING), len(d)


def leaders(ahead):
    """The strongest and weakest against SPY, best and worst first."""
    order = ahead.dropna().sort_values(ascending=False).index
    return {"leading": list(order[:s.TOP_LEADERS]), "lagging": list(order[::-1][:s.TOP_LEADERS])}
