"""Everything measured per stock: ratings, buy points, scans and the top swing trading list."""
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
    close, high, low, open_, vol = (px[k] for k in ("Close", "High", "Low", "Open", "Volume"))
    last = close.iloc[-1]
    avgs = calc.averages(close)
    ranges = calc.adr(px)
    adr = ranges.iloc[-1]
    done = vol.iloc[:-1] if live else vol
    usual = vol.shift().rolling(50, min_periods=20).mean()
    relative = vol / usual
    relative.iloc[-1] = relative.iloc[-1] / share

    df = pd.DataFrame({
        "last": last, "day": gain_or_nan(close, 1), "adr": adr,
        "dollars": (close * vol).iloc[-21:-1].mean(), "volx": relative.iloc[-1],
        "dry": done.iloc[-5:].mean() / done.iloc[-50:].mean(),
        "rs": calc.rs_rating(close), "rs_was": calc.rs_rating(close, ago=s.EMERGING_LOOKBACK),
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
    x, y = calc.rotation(close, bench)
    df["x"], df["y"] = x.iloc[-1], y.iloc[-1]
    df["state"] = [calc.state(a, b) for a, b in zip(df.x, df.y)]
    line = close.div(bench, axis=0).iloc[-252:]
    df["rs_high"] = line.iloc[-1] >= line.max()
    for k in ("name", "sector", "group"):
        df[k] = [info[t][k] for t in df.index]

    H, L, C, O = (f.to_numpy() for f in (high, low, close, open_))
    R = relative.to_numpy()
    buys, scans = {}, {}
    for j, t in enumerate(df.index):
        row, h, l, c, o, rv = df.loc[t], H[:, j], L[:, j], C[:, j], O[:, j], R[:, j]
        buys[t] = buy_point(h, l, c, row.adr) if row.adr == row.adr else None
        scans[t] = find_setups(row, h, l, c, o, rv)
    df["buy"] = [b["price"] if b else np.nan for b in buys.values()]
    df["buy_kind"] = [b["kind"] if b else None for b in buys.values()]
    df["buy_days"] = [b["days"] if b else 0 for b in buys.values()]
    df["broke"] = [bool(b and b["broke"]) for b in buys.values()]
    df["to_buy"] = (df.buy / df["last"] - 1) * 100
    df["scans"] = pd.Series(scans)
    return df


def gain_or_nan(close, n):
    return calc.gain(close, n) if len(close) > n else pd.Series(np.nan, close.columns)


def find_setups(row, h, l, c, o, rv):
    """Which scans a stock belongs to, as {scan: trading days ago}."""
    out = {}
    if not row.traded or row["last"] < s.MIN_PRICE:
        return out
    above50 = row["50 SMA"] > 0
    leader = row.rs >= s.MIN_RS and above50
    for ago in range(s.BREAKOUT_DAYS):
        e = len(c) - ago
        b = buy_point(h[:e], l[:e], c[:e], row.adr) if above50 and row.rs >= 70 and rv[e - 1] >= s.BREAKOUT_VOLUME else None
        if b and b["broke"]:
            if c[-1] >= b["price"]:
                out["breakout"] = ago
            break
    for ago in range(s.GAP_DAYS):
        i = len(c) - 1 - ago
        if (o[i] / c[i - 1] - 1) * 100 >= s.GAP_PCT and rv[i] >= s.GAP_VOLUME and c[-1] > l[i]:
            out["gap"] = ago
            break
    if row.rs_high and row.from_high < -1 and above50:
        out["rsline"] = 0
    # Touched the 10 or 21 EMA today and held it, after a lower high than yesterday's 5-day high.
    near = any(row[k] >= 0 and (l[-1] / (c[-1] / (1 + row[k] / 100)) - 1) * 100 <= 0.25 * row.adr for k in ("10 EMA", "21 EMA"))
    if leader and near and h[-1] < np.nanmax(h[-6:-1]):
        out["pullback"] = 0
    if leader and h[-1] <= h[-2] and l[-1] >= l[-2] and row["21 EMA"] > 0:
        out["inside"] = 0
    if row.mom >= s.MOMENTUM_TOP and above50:
        out["momentum"] = 0
    if h[-1] >= np.nanmax(h[-252:]):
        out["high"] = 0
    return out


# ---------- industry groups ----------

def groups(df):
    """Industry groups ranked by the average RS rating of their stocks."""
    g = df[df.group != ""].groupby("group")
    out = pd.DataFrame({"n": g.size(), "rs": g.rs.mean(), "was": g.rs_was.mean(), "sector": g.sector.first(),
                        "above50": g["50 SMA"].apply(lambda v: (v > 0).mean() * 100),
                        "best": g.apply(lambda d: d.rs.nlargest(3).index.tolist(), include_groups=False)})
    out = out[out.n >= s.GROUP_MIN_STOCKS].sort_values("rs", ascending=False)
    out["rank"] = range(1, len(out) + 1)
    out["rank_was"] = out.was.rank(ascending=False, method="first").astype(int)
    return out


# ---------- top swing trading stocks ----------

def swing_list(df, group_table):
    """Leaders in an uptrend, close to a buy point. The filters are pass or fail; the score only sets the order."""
    ok = (df.traded & (df["last"] >= s.MIN_PRICE) & (df.dollars >= s.MIN_DOLLAR_VOLUME) & (df.adr >= s.MIN_ADR)
          & (df.rs >= s.MIN_RS) & (df.mom >= s.MIN_MOMENTUM)
          & (df["50 SMA"] > 0) & (df["200 SMA"] > 0) & df.rising50 & df.stacked
          & (df["21 EMA"] > -0.5 * df.adr) & (df.from_high >= -s.MAX_FROM_HIGH) & (df.extended < s.EXTENDED_ADR))
    d = df[ok].copy()
    d["dist"] = d.to_buy / d.adr                       # ADRs below the buy point; negative once through it
    d = d[(d.dist <= s.MAX_TO_BUY) & (d.dist >= -s.MAX_PAST_BUY)]
    rank = group_table.rs.rank(pct=True)
    clip = lambda v: v.clip(0, 1)
    d["p_strength"] = 25 * d.rs / 99 + 15 * d.mom / 99
    d["p_close"] = 20 * clip(1 - d.dist.abs() / s.MAX_TO_BUY)
    d["p_tight"] = 20 * clip((3 - d.range5) / 2)       # full marks at 1 ADR for the week, none at 3
    d["p_volume"] = 10 * clip((1.2 - d.dry) / 0.6)     # full marks at 0.6x usual volume, none at 1.2x
    d["p_group"] = 10 * d.group.map(rank).fillna(0.5)
    parts = [c for c in d if c.startswith("p_")]
    d["score"] = d[parts].sum(axis=1)
    d["status"] = np.select([d.broke, d.dist <= 0.5], ["Breaking out", "At buy point"], "Setting up")
    return d.sort_values("score", ascending=False).head(s.TOP_SWING), len(d)
