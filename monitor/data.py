"""Downloads: index members from Wikipedia, prices and earnings dates from Yahoo Finance."""
import csv, io, pathlib, time
import pandas as pd, requests, yfinance as yf

from . import settings as s

ROOT = pathlib.Path(__file__).resolve().parent.parent
FIELDS = ("Open", "High", "Low", "Close", "Volume")
WIKI = "https://en.wikipedia.org/wiki/List_of_"
LISTS = {"ndx": "NASDAQ-100_companies", "sp500": "S%26P_500_companies",
         "sp400": "S%26P_400_companies", "sp600": "S%26P_600_companies"}
BATCH, THREADS = 200, 6
WAITS = (20, 45, 60, 75, 90)   # seconds before each retry; Yahoo limits bursts to roughly 1,400 tickers


def sectors():
    with open(ROOT / "sectors.csv", newline="", encoding="utf-8") as f:
        return {r["ticker"]: r for r in csv.DictReader(f)}


def parse_members(html):
    """Ticker -> name, sector and industry, from the first big table that has a ticker column."""
    for t in pd.read_html(io.StringIO(html)):
        key = next((c for c in ("Symbol", "Ticker") if c in t.columns), None)
        if key is None or len(t) <= 90:
            continue
        find = lambda *names: next((c for c in t.columns if str(c).startswith(names)), None)
        cols = dict(name=find("Security", "Company"), sector=find("GICS Sector"), group=find("GICS Sub"))
        return {str(r[key]).strip().replace(".", "-"): {k: str(r[c]).strip() if c else "" for k, c in cols.items()}
                for _, r in t.iterrows()}
    raise RuntimeError("No ticker table found")


def members():
    """All stocks to scan, each with the lists it belongs to."""
    out = {}
    for key, page in LISTS.items():
        r = requests.get(WIKI + page, headers={"User-Agent": "market-monitor/1.0"}, timeout=30)
        r.raise_for_status()
        for t, info in parse_members(r.text).items():
            row = out.setdefault(t, {"name": "", "sector": "", "group": "", "lists": []})
            row["lists"].append(key)
            for k, v in info.items():        # S&P pages carry the sector and industry, so let them win
                if v and (not row[k] or key != "ndx"):
                    row[k] = v
    return out


def download(tickers, period="2y", fetch=yf.download, sleep=time.sleep):
    """Daily bars as {field: DataFrame}. Split-adjusted but not dividend-adjusted, like a TradingView chart."""
    left, parts = list(tickers), []
    for wait in (0, *WAITS):
        if not left:
            break
        if wait:
            print(f"Yahoo returned nothing for {len(left)} tickers. Trying them again in {wait}s.")
            sleep(wait)
        for i in range(0, len(left), BATCH):
            raw = fetch(left[i:i + BATCH], period=period, auto_adjust=False, progress=False, threads=THREADS)
            if raw is None or raw.empty:
                continue
            good = raw["Close"].columns[raw["Close"].notna().any()]
            parts.append(raw.loc[:, [(f, t) for f in FIELDS for t in good]])
        have = {t for p in parts for t in p["Close"].columns}
        left = [t for t in left if t not in have]
    if not parts:
        raise RuntimeError("Yahoo returned no prices")
    raw = pd.concat(parts, axis=1).sort_index()
    return {f: raw[f] for f in FIELDS}


def clean(px, tickers, required):
    """Line up the dates, drop stocks without enough history, and refuse to continue on a partial download."""
    # SPY decides what a trading day is: the VIX, for one, prints on Thanksgiving.
    close = px["Close"].loc[px["Close"][s.BENCHMARK].dropna().index]
    traded = close.notna()
    close = close.ffill(limit=3)
    good = close.columns[close.iloc[-64:].notna().all()]
    if len(good) < 0.9 * len(tickers):
        raise RuntimeError(f"Only {len(good)} of {len(tickers)} tickers downloaded")
    missing = [t for t in required if t not in good]
    if missing:
        raise RuntimeError(f"No prices for {', '.join(missing)}")
    out = {f: px[f].reindex(index=close.index, columns=good) for f in FIELDS}
    out["Close"], out["Traded"] = close[good], traded[good]
    return out


def session(now=None, ticker="SPY"):
    """Today's regular US session as (open, close) in New York time. Knows about half days."""
    now = now or pd.Timestamp.now(tz="America/New_York")
    day = now.normalize()
    default = day + pd.Timedelta(hours=9.5), day + pd.Timedelta(hours=16)
    try:
        reg = yf.Ticker(ticker).get_history_metadata()["currentTradingPeriod"]["regular"]
        ends = [pd.Timestamp(reg[k], unit="s", tz="UTC") if isinstance(reg[k], (int, float)) else pd.Timestamp(reg[k])
                for k in ("start", "end")]
        ends = [e.tz_convert("America/New_York") for e in ends]
        if ends[0].normalize() == day:
            return tuple(ends)
    except Exception as e:
        print(f"Using normal trading hours: {e}")
    return default


def earnings(tickers):
    """Next earnings date per ticker, as ISO text. Yahoo often refuses this; whatever is missing is left out."""
    out, misses = {}, 0
    today = pd.Timestamp.now(tz="America/New_York").date()
    for t in tickers:
        try:
            dates = [d for d in (yf.Ticker(t).calendar or {}).get("Earnings Date", []) if d >= today]
        except Exception:
            dates = []
        if dates:
            out[t], misses = min(dates).isoformat(), 0
        else:
            misses += 1
            if misses >= 5 and not out:
                print("Yahoo is not giving earnings dates right now, so they are left out.")
                break
    return out
