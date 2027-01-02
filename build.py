"""Builds Market Portal into site/.   pip install -r requirements.txt   then   python build.py

  python build.py             always builds, and fails loudly if data is missing
  python build.py --intraday  builds only while the US market is open; a failed download keeps the last page
"""
import argparse, datetime as dt, json, os, pathlib, shutil, sys
import numpy as np
import pandas as pd

from monitor import calc, data, market, patterns, plan, settings as s, stocks, themes, writeup

SITE = data.ROOT / "site"
MINI_DAYS = 40
PER_FILE = 15           # tickers per chart file
LEVELS = "".join(chr(i) for i in range(35, 127) if chr(i) not in "\\<&")   # one character per price in the small charts

STOCK_COLUMNS = ["t", "name", "group", "last", "day", "adr", "volx", "rs", "m3", "buy", "to_buy"]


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

def shapes(px, df, tickers):
    """The VCP or wedge that each stock is resting in, for those that have one."""
    out = {}
    for t in tickers:
        high, low, volume = (px[k][t].to_numpy(float) for k in ("High", "Low", "Volume"))
        if len(high) < 64 or np.isnan(high[-64:]).any() or not df.adr[t] > 0:
            continue
        start = plan.base(high, low, px["Close"].index, df.adr[t])[1]
        found = patterns.find(high, low, volume, len(high) - 1 - start, df.adr[t])
        if found:
            out[t] = found
    return out


def assemble(px, info, etfs, *, live, volume_final, share, closes=None, reports=lambda tickers: {}, does={}, today=None, groups_of=None):
    close = px["Close"]
    bench = close[s.BENCHMARK]
    group_of = lambda tickers: {k: v[[t for t in tickers if t in close.columns]] for k, v in px.items()}
    members = group_of(info)
    df = stocks.measure(members, bench, info, share, live).sort_values("dollars", ascending=False)   # the search offers the most traded first
    shown = df[stocks.in_budget(df)]        # ratings, industry ranks and breadth use every stock, the page only has these
    groups = stocks.industries(df)
    setups = {"leader": stocks.market_leaders(shown, groups), "near": stocks.near_breakout(shown), **stocks.setup_lists(shown), **plan.scan(members, shown)}

    funds = group_of(etfs)["Close"]
    fund_avgs = calc.averages(funds)
    fund_paths = calc.against(funds, bench)
    ahead = fund_paths.iloc[-1]
    sectors = {t: {"t": t, "name": etfs[t]["name"], "last": funds[t].iloc[-1], "day": (funds[t].iloc[-1] / funds[t].iloc[-2] - 1) * 100, "m3": ahead[t],
                   **{k: (funds[t].iloc[-1] / a[t].iloc[-1] - 1) * 100 for k, a in fund_avgs.items()}} for t in funds}

    leaders = {"stocks": stocks.leaders(shown.m3[stocks.liquid(shown)])}
    extremes = [*leaders["stocks"]["leading"], *leaders["stocks"]["lagging"]]
    listed = list(dict.fromkeys(r["t"] for rows in setups.values() for r in rows))
    shortlist = list(dict.fromkeys([*listed, *extremes]))   # these get a write-up. Earnings are asked for one stock at a time, so not for all
    paths = calc.against(close[extremes], bench)

    # Distribution days need final volume, so an unfinished day is left out.
    def selling(t):
        c, low, v = (d.dropna() if volume_final else d.iloc[:-1].dropna() for d in (close[t], px["Low"][t], px["Volume"][s.VOLUME_OF[t]]))
        v = v.reindex(c.index)
        return {"days": market.distribution_days(c, v), "window": s.DIST_WINDOW, "rally": market.follow_through(c, low.reindex(c.index), v)}

    indexes, breadth = [{**market.index_row(t, close[t]), **selling(t)} for t in s.INDEXES], market.breadth(df[[bool(info[t]["lists"]) for t in df.index]])       # index members only, so that the market call means what it always has
    signs = market.signs(indexes, breadth)
    said = reports(shortlist)
    today = today or pd.Timestamp.now(tz="America/New_York").date()
    notes = {t: writeup.note(df.loc[t], does=does.get(t) or info[t]["group"], report=said.get(t), groups=groups, bullish=sum(signs) >= 2, today=today,
                             close=close[t], volume=px["Volume"][t]) for t in shortlist}
    first = lambda rows: sorted(rows, key=lambda r: writeup.ORDER.index(notes[r["t"]]["verdict"]))      # those to trade now lead each list

    charted = list(dict.fromkeys([*s.INDEXES, s.BENCHMARK, *funds, *listed, *shortlist, *shown.index]))
    utc = lambda t: f"{t:%Y-%m-%dT%H:%M:%SZ}"
    page = {
        "meta": {"through": close.index[-1], "built": utc(dt.datetime.now(dt.timezone.utc)), "live": live,
                 "closes": utc(closes.tz_convert("UTC")) if live else None,      # after this the page no longer says the market is open
                 "stocks": len(df), "shown": len(shown), "wanted": len(info), "averages": [list(a) for a in s.AVERAGES],
                 "rules": {k: getattr(s, k) for k in ("MIN_PRICE", "MAX_PRICE", "MIN_DOLLAR_VOLUME", "MIN_ADR", "MIN_RS", "MAX_TO_BUY", "BREAKOUT_VOLUME",
                                                     "BREAKOUT_DAYS", "BREAKOUT_MIN_RS", "LONG_BASE", "GAP_PCT", "GAP_VOLUME", "GAP_DAYS", "MOMENTUM_TOP",
                                                     "LEADER_RS", "LEADER_GROUP", "LEADER_FROM_HIGH", "NEAR_CLIMB", "NEAR_TO_BUY", "BASE_MIN_BARS",
                                                     "REPORT_DAYS", "THEME_TURN", "BULLISH_ABOVE", "BULLISH_BREADTH")}},
        "market": {"indexes": indexes, "breadth": breadth, "signs": signs},
        "main": [t for t in funds if t.startswith("XL")],       # the 11 sectors of the S&P 500
        "setups": {k: first(rows) for k, rows in setups.items()}, "notes": notes,
        "themes": themes.rank(df, close[df.index], bench, groups_of or {}), "leaders": leaders, "sectors": sectors, "paths": {t: paths[t] for t in paths},
        "minis": {t: mini(px, t) for t in listed}, "shapes": shapes(px, df, listed),
        "earnings": {t: r["next"] for t, r in said.items() if r["next"]},
        "stocks": {"cols": STOCK_COLUMNS, "rows": shown.assign(t=shown.index)[STOCK_COLUMNS].astype(object).to_numpy().tolist()},
        "charts": {"list": charted, "per_file": PER_FILE, "dates": list(close.index)},
    }
    return page, charted


def publish(page, charted, px):
    shutil.rmtree(SITE, ignore_errors=True)
    shutil.copytree(data.ROOT / "web", SITE)
    version = page["meta"]["built"]
    index = SITE / "index.html"
    # The first screen needs only this much, so it is written into the page and doesn't wait for data.json.
    now = {k: page["meta"][k] for k in ("built", "live", "closes", "through")} | {"indexes": [[i["name"], i["day"]] for i in page["market"]["indexes"]]}
    text = index.read_text(encoding="utf-8").replace("@@V@@", version.replace(":", ""))
    index.write_text(text.replace('"@@NOW@@"', json.dumps(plain(now))), encoding="utf-8")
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
        needed = list(dict.fromkeys([*s.INDEXES, *s.VOLUME_OF.values(), s.BENCHMARK]))
        tickers = list(dict.fromkeys([*needed, *etfs, *info]))
        px = data.clean(data.fix_splits(data.fill_gaps(data.download(tickers), needed)), tickers, needed)
        today = px["Close"].index[-1].date() == now.date()
        live = bool(today and now < closes)
        page, charted = assemble(px, info, etfs, live=live, closes=closes,
                                 volume_final=not today or now >= closes + pd.Timedelta(hours=1),
                                 share=calc.volume_share((now - opens) / (closes - opens)) if live else 1.0,
                                 reports=data.reports, does=data.companies(), groups_of=themes.load())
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
