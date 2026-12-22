"""Builds the market monitor into site/.   pip install -r requirements.txt   then   python build.py

  python build.py             always builds, and fails loudly if data is missing
  python build.py --intraday  builds only while the US market is open; a failed download keeps the last page
"""
import argparse, datetime as dt, json, os, pathlib, shutil, sys
import numpy as np
import pandas as pd

from monitor import calc, data, market, settings as s, stocks

SITE = data.ROOT / "site"
MINI_DAYS = 40
PER_FILE = 15           # tickers per chart file
LEVELS = "".join(chr(i) for i in range(35, 127) if chr(i) not in "\\<&")   # one character per price in the small charts

STOCK_COLUMNS = ["t", "name", "sector", "group", "last", "day", "adr", "volx", "dollars", "rs", "rs_was", "mom", "g1", "g3", "g6",
                 "from_high", "10 EMA", "21 EMA", "50 SMA", "200 SMA", "extended", "state", "range5", "dry",
                 "buy", "buy_kind", "buy_days", "to_buy", "broke", "scans", "mini"]


# ---------- encoding ----------

def plain(v):
    """Anything pandas or numpy produces -> something JSON can hold, rounded to what the page shows."""
    if isinstance(v, dict):
        return {str(k): plain(x) for k, x in v.items()}
    if isinstance(v, (list, tuple, pd.Series, pd.Index, np.ndarray)):
        return [plain(x) for x in v]
    if isinstance(v, (bool, np.bool_)):
        return bool(v)
    if v is None or v is pd.NaT or (isinstance(v, (float, np.floating)) and not np.isfinite(v)):
        return None
    if isinstance(v, (pd.Timestamp, dt.date)):
        return f"{v:%Y-%m-%d}"
    if isinstance(v, (int, np.integer)):
        return int(v)
    if isinstance(v, (float, np.floating)):
        r = round(float(v), 2)
        return int(r) if r == int(r) else r
    return v


def mini(px, t):
    """40 daily candles as 160 characters: opens, highs, lows, then closes. A space means no trade."""
    bars = [px[k][t].iloc[-MINI_DAYS:].to_numpy(float) for k in ("Open", "High", "Low", "Close")]
    lo, hi = np.nanmin(bars[2]), np.nanmax(bars[1])
    top = len(LEVELS) - 1
    level = lambda v: " " if np.isnan(v) else LEVELS[round(min(1, max(0, (v - lo) / ((hi - lo) or 1))) * top)]
    return "".join(level(v) for series in bars for v in series)


def candles(px, t):
    """Two years of daily bars in cents. Closes are stored as changes, the rest as distances from the close."""
    cents = {k: px[k][t] * 100 for k in ("Open", "High", "Low", "Close")}
    start = cents["Close"].first_valid_index()
    cents = {k: v[start:].fillna(cents["Close"]).round().astype("int64") for k, v in cents.items()}
    c = cents["Close"]
    return {"skip": len(px["Close"]) - len(c), "c": [int(c.iloc[0]), *map(int, c.diff().iloc[1:])],
            **{k[0].lower(): (cents[k] - c).astype(int).tolist() for k in ("Open", "High", "Low")},
            "v": [int(v / 1000) for v in px["Volume"][t][start:].fillna(0)]}


def write(path, obj):
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(plain(obj), separators=(",", ":"), allow_nan=False), encoding="utf-8")


# ---------- the page's data ----------

def assemble(px, info, etfs, *, live, volume_final, share, earnings=lambda tickers: {}):
    close = px["Close"]
    bench = close[s.BENCHMARK]
    group_of = lambda tickers: {k: v[[t for t in tickers if t in close.columns]] for k, v in px.items()}
    members = group_of(info)
    df = stocks.measure(members, bench, info, share, live)
    ranked_groups = stocks.groups(df)
    swing, passed = stocks.swing_list(df, ranked_groups)

    # The same list one day earlier, to mark what is new.
    before = stocks.measure({k: v.iloc[:-1] for k, v in members.items()}, bench.iloc[:-1], info)
    swing_before, _ = stocks.swing_list(before, stocks.groups(before))

    def top(key):
        r = calc.strength(close[[t for t in df.index if key in info[t]["lists"]]], bench).head(s.TOP_STOCKS)
        return [{"t": t, "score": v.score, "m1": v.m1, "m3": v.m3} for t, v in r.iterrows()]

    # Sectors
    funds = group_of(etfs)["Close"]
    now, was = calc.strength(funds, bench), calc.strength(funds, bench, ago=s.EMERGING_LOOKBACK)
    now["gain"], now["was"] = now.score - was.score, was["rank"]
    fund_avgs = calc.averages(funds)
    fund_states = calc.states(funds, bench)
    sector_rows = {t: {"t": t, "name": etfs[t]["name"], "fund": etfs[t]["fund"], "last": funds[t].iloc[-1],
                       "day": (funds[t].iloc[-1] / funds[t].iloc[-2] - 1) * 100,
                       **{k: (funds[t].iloc[-1] / a[t].iloc[-1] - 1) * 100 for k, a in fund_avgs.items()},
                       **now.loc[t, ["m1", "m3", "score", "rank", "gain", "was"]].to_dict(),
                       "state": fund_states[t], "mini": mini(px, t)} for t in now.index}
    rest = now.iloc[s.TOP_SECTORS:]
    rest = rest.assign(up=[sector_rows[t]["21 EMA"] > 0 for t in rest.index])
    emerging = rest[rest.gain > 0].sort_values(["up", "gain"], ascending=False).head(s.EMERGING)

    # Lists, and the race against SPY that the leading and lagging page replays
    lists = {"swing": [{"t": t, **{k: r[k] for k in ("score", "status", "dist", "p_strength", "p_close", "p_tight", "p_volume", "p_group")},
                        "new": t not in swing_before.index} for t, r in swing.iterrows()],
             "ndx": top("ndx"), "sp500": top("sp500")}
    shortlist = list(dict.fromkeys(row["t"] for rows in lists.values() for row in rows))
    race = calc.race(close[[*now.index, *shortlist]], bench)
    spy = (bench[race.index] / bench[race.index[0]] - 1) * 100

    # Market environment. Distribution days need final volume, so an unfinished day is left out.
    def selling(t):
        c, low, v = (px[k][t].dropna() if volume_final else px[k][t].iloc[:-1].dropna() for k in ("Close", "Low", "Volume"))
        v = v.reindex(c.index)
        return {"t": t, "name": s.INDEXES[t], "days": market.distribution_days(c, v), "window": c.index[-s.DIST_WINDOW:],
                "rally": market.follow_through(c, low.reindex(c.index), v), "through": c.index[-1]}
    vix = close[s.VIX].dropna() if s.VIX in close else None
    breadth, sector_share = market.stock_breadth(members["Close"]), market.sector_breadth(funds)
    hist = close.index[-s.HISTORY_DAYS:]
    env = {"dates": list(hist), "indexes": [market.index_row(t, close[t]) for t in s.INDEXES],
           "selling": [selling(t) for t in s.VOLUME_INDEXES],
           "vix": {"last": vix.iloc[-1], "day": (vix.iloc[-1] / vix.iloc[-2] - 1) * 100} if vix is not None else None,
           "breadth": {k: breadth[k].tolist() for k in breadth},
           "sectors": {k: sector_share[k][hist].tolist() for k in sector_share}}

    df = df.assign(t=df.index, mini=[mini(px, t) for t in df.index])
    charted = [*s.INDEXES, *now.index, s.BENCHMARK, *df.index]
    charted = list(dict.fromkeys(charted))
    page = {
        "meta": {"through": close.index[-1], "built": f"{dt.datetime.now(dt.timezone.utc):%Y-%m-%dT%H:%M:%SZ}", "live": live,
                 "stocks": len(df), "wanted": len(info), "sectors": len(now), "passed": passed, "averages": [list(a) for a in s.AVERAGES],
                 "rules": {k: getattr(s, k) for k in ("MIN_PRICE", "MIN_DOLLAR_VOLUME", "MIN_ADR", "MIN_RS", "MIN_MOMENTUM", "MAX_FROM_HIGH",
                                                     "MAX_TO_BUY", "EXTENDED_ADR", "BREAKOUT_VOLUME", "GAP_PCT", "GAP_VOLUME", "MOMENTUM_TOP", "TOP_STOCKS")}},
        "env": env, "lists": lists,
        "sectors": sector_rows, "top_sectors": list(now.index[:s.TOP_SECTORS]), "emerging": list(emerging.index),
        "groups": [{"name": g, **r[["n", "rs", "rank", "rank_was", "above50", "best", "sector"]].to_dict()}
                   for g, r in ranked_groups.head(s.TOP_GROUPS).iterrows()],
        "race": {"dates": list(race.index), "spy": spy, "change": s.RACE_CHANGE, "paths": {t: race[t] for t in race}},
        "earnings": earnings(shortlist),
        "stocks": {"cols": STOCK_COLUMNS, "rows": df[STOCK_COLUMNS].astype(object).to_numpy().tolist()},
        "charts": {"list": charted, "per_file": PER_FILE, "dates": list(close.index)},
    }
    return page, charted


def publish(page, charted, px):
    shutil.rmtree(SITE, ignore_errors=True)
    shutil.copytree(data.ROOT / "web", SITE)
    version = page["meta"]["built"]
    index = SITE / "index.html"
    index.write_text(index.read_text(encoding="utf-8").replace("@@V@@", version.replace(":", "")), encoding="utf-8")
    write(SITE / "data.json", page)
    write(SITE / "version.json", {"built": version})
    for i in range(0, len(charted), PER_FILE):
        write(SITE / "charts" / f"{i // PER_FILE}.json", {t: candles(px, t) for t in charted[i:i + PER_FILE]})


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--intraday", action="store_true")
    intraday = ap.parse_args().intraday
    now = pd.Timestamp.now(tz="America/New_York")
    opens, closes = data.session(now)
    if intraday and not opens + pd.Timedelta(minutes=10) <= now < closes:
        return print("The US market is closed, so there is nothing to update.")
    try:
        info, etfs = data.members(), data.sectors()
        tickers = list(dict.fromkeys([*s.INDEXES, s.BENCHMARK, s.VIX, *etfs, *info]))
        px = data.clean(data.download(tickers), tickers, [*s.INDEXES, s.BENCHMARK])
        today = px["Close"].index[-1].date() == now.date()
        live = bool(today and now < closes)
        page, charted = assemble(px, info, etfs, live=live,
                                 volume_final=not today or now >= closes + pd.Timedelta(hours=1),
                                 share=calc.volume_share((now - opens) / (closes - opens)) if live else 1.0,
                                 earnings=data.earnings)
    except Exception as e:
        if not intraday:
            raise
        return print(f"::warning::Skipped this update, the last page stays up: {e}")
    publish(page, charted, px)
    print(f"Wrote site/ with {page['meta']['stocks']} of {len(info)} stocks, prices through {page['meta']['through']:%d %B %Y}")
    if out := os.environ.get("GITHUB_OUTPUT"):
        with open(out, "a") as f:
            f.write("built=true\n")


if __name__ == "__main__":
    sys.exit(main())
