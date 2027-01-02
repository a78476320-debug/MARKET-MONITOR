"""Downloads: index members from Wikipedia, prices and earnings dates from Yahoo Finance."""
import csv, io, pathlib, re, time
from concurrent.futures import ThreadPoolExecutor
import pandas as pd, requests, yfinance as yf

from . import settings as s

ROOT = pathlib.Path(__file__).resolve().parent.parent
FIELDS = ("Open", "High", "Low", "Close", "Volume")
WIKI = "https://en.wikipedia.org/wiki/List_of_"
LISTS = {"ndx": "NASDAQ-100_companies", "sp500": "S%26P_500_companies",
         "sp400": "S%26P_400_companies", "sp600": "S%26P_600_companies"}
BATCH, THREADS = 200, 6
WAITS = (20, 45, 60, 75, 90)   # seconds before each retry; Yahoo limits bursts to roughly 1,400 tickers


def table(name):
    with open(ROOT / name, newline="", encoding="utf-8") as f:
        return {r["ticker"]: r for r in csv.DictReader(f)}


def sectors():
    return table("sectors.csv")


def companies():
    """What each company does, in a few words. A stock that joined an index later isn't in the file."""
    return {t: r["does"] for t, r in table("companies.csv").items()}


def parse_members(html):
    """Ticker -> name, sector and industry, from the first big table that has a ticker column."""
    for t in pd.read_html(io.StringIO(html)):
        key = next((c for c in ("Symbol", "Ticker") if c in t.columns), None)
        if key is None or len(t) <= 90:
            continue
        find = lambda *names: next((c for c in t.columns if str(c).startswith(names)), None)
        cols = dict(name=find("Security", "Company"), sector=find("GICS Sector"), group=find("GICS Sub"))
        text = lambda v: re.sub(r"\[\d+\]", "", str(v)).strip()      # without footnote marks
        return {text(r[key]).replace(".", "-"): {k: text(r[c]) if c else "" for k, c in cols.items()} for _, r in t.iterrows()}
    raise RuntimeError("No ticker table found")


def members(extra=True):
    """All stocks to scan, each with the lists it belongs to. Those outside the indexes come from extra.csv and belong to none."""
    out = {}
    for key, page in LISTS.items():
        r = requests.get(WIKI + page, headers={"User-Agent": "market-portal/1.0"}, timeout=30)
        r.raise_for_status()
        for t, info in parse_members(r.text).items():
            row = out.setdefault(t, {"name": "", "sector": "", "group": "", "lists": []})
            row["lists"].append(key)
            for k, v in info.items():        # S&P pages carry the sector and industry, so let them win
                if v and (not row[k] or key != "ndx"):
                    row[k] = v
    if extra and (ROOT / "extra.csv").exists():
        for t, r in table("extra.csv").items():
            out.setdefault(t, {"name": r["name"], "sector": r["sector"], "group": r["group"], "lists": []})
    return out


def download(tickers, fetch=yf.download, sleep=time.sleep, **span):
    """Bars as {field: DataFrame}, two years of daily ones unless `span` says otherwise.
    Split-adjusted but not dividend-adjusted, like a TradingView chart."""
    span = span or {"period": "2y"}
    left, parts = list(tickers), []
    for wait in (0, *WAITS):
        if not left:
            break
        if wait:
            print(f"Yahoo returned nothing for {len(left)} tickers. Trying them again in {wait}s.")
            sleep(wait)
        for i in range(0, len(left), BATCH):
            raw = fetch(left[i:i + BATCH], auto_adjust=False, progress=False, threads=THREADS, **span)
            if raw is None or raw.empty:
                continue
            good = raw["Close"].columns[raw["Close"].notna().any()]
            if len(good):
                parts.append(raw.loc[:, [(f, t) for f in FIELDS for t in good]])
        have = {t for p in parts for t in p["Close"].columns}
        still = [t for t in left if t not in have]
        if wait and still == left and len(left) < 0.02 * len(tickers):
            break                      # a few that never come back have stopped trading; Yahoo's limit hits hundreds at once
        left = still
    if not parts:
        raise RuntimeError("Yahoo returned no prices")
    raw = pd.concat(parts, axis=1).sort_index()
    return {f: raw[f] for f in FIELDS}


def previous_close(ticker):
    """The official close before Yahoo's latest session."""
    t = yf.Ticker(ticker)
    t.history(period="1d")
    return t.history_metadata["chartPreviousClose"]


def splits_of(ticker):
    """Every split Yahoo knows of, as {day: shares for one}."""
    try:
        return {d.tz_localize(None).normalize(): float(n) for d, n in yf.Ticker(ticker).splits.items()}
    except Exception:       # the library raises all sorts of things when Yahoo refuses, and then the prices stay as they are
        return {}


def fix_splits(px, splits=splits_of):
    """Yahoo sometimes lists a split without adjusting the prices before it (EMBJ in November 2026), which looks like a crash.
    Where a jump is the size of a split within a few days of it, the older prices are adjusted. Any other jump is real."""
    change = px["Close"].ffill() / px["Close"].ffill().shift()
    change = change.iloc[-260:]         # older ones no longer touch a rating or an average
    for t in change.columns[((change < .6) | (change > 1.7)).any()]:
        for day, n in splits(t).items():
            near = change[t][(abs(change.index - day) <= pd.Timedelta(days=4)).tolist()]
            hit = near[(near * n - 1).abs() < .12]
            if n > 0 and len(hit) == 1 and not .6 <= 1 / n <= 1.7:
                old = px["Close"].index < hit.index[0]
                for f in ("Open", "High", "Low", "Close"):
                    px[f].loc[old, t] /= n
                px["Volume"][t] = px["Volume"][t].astype(float).where(~old, px["Volume"][t] * n)
                print(f"{t}: adjusted the prices before its {n:g}-for-1 split of {day:%d %B %Y}")
    return px


def fill_gaps(px, exact, get=download, previous=previous_close, today=None):
    """Now and then Yahoo has no daily bar for a whole session, and every move would then be measured from the day before it.
    Such a day is put together from its hourly bars, whose last price is within about 0.03% of the official close. They miss
    the volume of the opening and closing auctions, so that is scaled up by how much they missed on the days around it.
    The tickers in `exact` get the official one if the lost day is the latest but one."""
    ny = "America/New_York"
    today = today or pd.Timestamp.now(tz=ny).normalize().tz_localize(None)
    dates = lambda raw: raw.index.tz_convert(ny).normalize().tz_localize(None)
    have = px["Close"][s.BENCHMARK].dropna().index
    lost = [d for d in sorted(set(dates(get([s.BENCHMARK], period="1mo", interval="1h")["Close"]))) if d < today and d not in have]
    if not lost:
        return px
    print(f"Yahoo has no daily bars for {', '.join(f'{d:%d %B}' for d in lost)}, so hourly ones are used.")
    hours = get(list(px["Close"].columns), start=lost[0] - pd.Timedelta(days=7), end=lost[-1] + pd.Timedelta(days=1), interval="1h")
    how = {"Open": "first", "High": "max", "Low": "min", "Close": "last", "Volume": "sum"}
    built = {f: hours[f].groupby(dates(hours[f])).agg(how[f]).reindex(columns=px[f].columns) for f in FIELDS}
    days = {f: built[f].reindex(lost) for f in FIELDS}
    missed = (px["Volume"].reindex(built["Volume"].index) / built["Volume"].where(built["Volume"] > 0))[lambda v: v.index < today].median()
    days["Volume"] = days["Volume"] * missed.clip(1, 3).fillna(1)
    if days["Close"][s.BENCHMARK].isna().any():
        raise RuntimeError("Yahoo has no prices for one of the last sessions")
    days["Volume"][[t for t in px["Volume"] if t.startswith("^")]] = float("nan")       # hourly index volume is less than half the real figure
    if len(have) and lost[-1] < have[-1] and not any(lost[-1] < d < have[-1] for d in have):
        for t in exact:
            days["Close"].loc[lost[-1], t] = previous(t)
    return {f: pd.concat([px[f].drop(index=lost, errors="ignore"), days[f]]).sort_index() for f in FIELDS}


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


def report(ticker, today):
    """One stock's earnings: the `next` date, whether the company has confirmed it (`sure`), the profit a share analysts `expect` then,
    the growth of its `sales` in %, and `past` reports, the newest first, as (day, after noon?, profit a share, expected).
    What Yahoo doesn't say is None, and if it says nothing at all the answer is empty."""
    stock = yf.Ticker(ticker)

    def ask(question):
        try:
            return question()
        except Exception:       # the library raises all sorts of things when Yahoo refuses
            return None

    info, found = ask(lambda: stock.info) or {}, ask(lambda: stock.get_earnings_dates(limit=9))
    number = lambda v: None if v is None or v != v else float(v)
    rows = [] if found is None else [(at.date(), at.hour >= 12, number(eps), number(expected))
                                     for at, eps, expected in zip(found.index, found["Reported EPS"], found["EPS Estimate"])]
    ahead = [(day, expected) for day, _, eps, expected in rows if day >= today and eps is None]
    if not ahead and info.get("earningsTimestampStart"):
        day = pd.Timestamp(info["earningsTimestampStart"], unit="s", tz="America/New_York").date()
        ahead = [(day, None)] if day >= today else []
    if not rows and not ahead:
        return {}
    day, expected = min(ahead, key=lambda a: a[0]) if ahead else (None, None)
    sales = number(info.get("revenueGrowth"))
    return {"next": day, "sure": info.get("isEarningsDateEstimate") is False, "expect": expected, "dollars": info.get("financialCurrency", "USD") == "USD",
            "sales": None if sales is None else sales * 100, "past": sorted((r for r in rows if r[0] < today or r[2] is not None), key=lambda r: r[0], reverse=True)}


def reports(tickers, today=None, ask=report):
    """Past and next earnings per ticker. Yahoo sometimes refuses this; whatever is missing is left out."""
    today, out = today or pd.Timestamp.now(tz="America/New_York").date(), {}
    first, rest = list(tickers[:5]), list(tickers[5:])
    with ThreadPoolExecutor(THREADS) as pool:
        for part in (first, rest, None):
            if part is None:                    # Yahoo often refuses the first question and answers the same one later
                part = [t for t in tickers if t not in out]
            out.update({t: got for t, got in zip(part, pool.map(lambda t: ask(t, today), part)) if got})
            if part and not out:
                print("Yahoo is not giving earnings right now, so they are left out.")
                break
    return out
