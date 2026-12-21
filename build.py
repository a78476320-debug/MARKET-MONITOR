"""Builds site/index.html from Yahoo Finance.  pip install yfinance pandas lxml requests"""
import io, pathlib, datetime as dt
import pandas as pd, requests, yfinance as yf

# Edit this to match your own 41 sectors (ticker: name)
SECTORS = dict(s.split(":") for s in """XLK:Technology|XLF:Financials|XLV:Health care|XLY:Consumer discretionary|XLP:Consumer staples|XLE:Energy|XLI:Industrials|XLB:Materials|XLU:Utilities|XLRE:Real estate|XLC:Communication services|SMH:Semiconductors|IGV:Software|CIBR:Cybersecurity|SKYY:Cloud computing|XBI:Biotech (equal weight)|IBB:Biotech|IHI:Medical devices|XPH:Pharmaceuticals|KBE:Banks|KRE:Regional banks|KIE:Insurance|IAI:Brokers and exchanges|XHB:Homebuilders|ITB:Home construction|XRT:Retail|XOP:Oil and gas exploration|OIH:Oil services|XME:Metals and mining|GDX:Gold miners|SIL:Silver miners|COPX:Copper miners|URA:Uranium|TAN:Solar|LIT:Lithium and batteries|JETS:Airlines|IYT:Transportation|ITA:Aerospace and defense|PAVE:Infrastructure|PEJ:Leisure and entertainment|FDN:Internet""".split("|"))
EMAS = (10, 21, 50)

def members(url):
    r = requests.get(url, headers={"User-Agent": "market-monitor/1.0"}, timeout=30)
    r.raise_for_status()
    best = None
    for t in pd.read_html(io.StringIO(r.text)):
        t.columns = [" ".join(map(str, c)) if isinstance(c, tuple) else str(c) for c in t.columns]
        col = next((c for c in t.columns if c.strip().lower() in ("ticker", "symbol")), None)
        if col is not None and (best is None or len(t) > len(best[0])):
            best = (t, col)
    if best is None or len(best[0]) < 50:
        raise RuntimeError(f"No ticker table found at {url}")
    t, col = best
    return [str(s).strip().replace(".", "-") for s in t[col].dropna()]


def prices(tickers):
    close = yf.download(tickers, period="1y", auto_adjust=True, progress=False)["Close"]
    close = close.dropna(how="all").ffill(limit=3)
    good = close.columns[close.iloc[-64:].notna().all()]
    if len(good) < 0.9 * len(tickers):  # fail rather than publish partial data
        raise RuntimeError(f"Only {len(good)} of {len(tickers)} tickers downloaded")
    return close[good]

def nasdaq100():
    ua = {"User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0 Safari/537.36",
          "Accept": "application/json, text/html"}
    errors = []
    try:
        r = requests.get("https://api.nasdaq.com/api/quote/list-type/nasdaq100", headers=ua, timeout=30)
        r.raise_for_status()
        d = r.json()["data"]
        rows = d.get("data", d)["rows"]
        tickers = [x["symbol"].strip().replace(".", "-") for x in rows]
        if len(tickers) >= 90:
            return tickers
        errors.append(f"nasdaq.com returned only {len(tickers)} tickers")
    except Exception as e:
        errors.append(f"nasdaq.com: {e}")
    try:
        r = requests.get("https://www.slickcharts.com/nasdaq100", headers=ua, timeout=30)
        r.raise_for_status()
        for t in pd.read_html(io.StringIO(r.text)):
            if "Symbol" in t.columns and len(t) >= 90:
                return [str(s).strip().replace(".", "-") for s in t["Symbol"].dropna()]
        errors.append("slickcharts: no ticker table found")
    except Exception as e:
        errors.append(f"slickcharts: {e}")
    raise RuntimeError("Could not get the Nasdaq-100 list. " + " | ".join(errors))

def ema(c, n):
    return c.ewm(span=n, adjust=False, min_periods=n).mean()


def rank(close, spy, names=None, top=None):
    rel = lambda n: ((close.iloc[-1] / close.iloc[-1 - n]) - (spy.iloc[-1] / spy.iloc[-1 - n])) * 100
    df = pd.DataFrame({"m1": rel(21), "m3": rel(63)})
    df["rs"] = (df.m1 + df.m3) / 2
    for n in EMAS:
        df[n] = close.iloc[-1] > ema(close, n).iloc[-1]
    df = df.sort_values("rs", ascending=False).head(top or len(df))
    rows = []
    for i, (t, r) in enumerate(df.iterrows(), 1):
        name = f"<td>{names.get(t, '')}</td>" if names else ""
        nums = "".join(f'<td class="n {"up" if r[k] >= 0 else "dn"}">{r[k]:+.1f}%</td>' for k in ("rs", "m1", "m3"))
        all_up = "Yes" if all(r[n] for n in EMAS) else "No"
        rows.append(f"<tr><td class=n>{i}</td><th>{t}</th>{name}{nums}{''.join(box(r[n]) for n in EMAS)}{box(all_up == 'Yes', all_up)}</tr>")
    head = ["#", "Ticker"] + (["Sector"] if names else []) + ["RS score", "1m vs SPY", "3m vs SPY", "10 EMA", "21 EMA", "50 EMA", "Above all"]
    return table(head, rows)


def box(up, text=None):
    return f'<td><span class="box {"yes" if up else "no"}">{text or ("Above" if up else "Below")}</span></td>'


def table(head, rows):
    return f"<div class=scroll><table><thead><tr>{''.join(f'<th>{h}</th>' for h in head)}</tr></thead><tbody>{''.join(rows)}</tbody></table></div>"


def breadth(close):
    pct = {n: (close > ema(close, n)).sum(axis=1) / close.shape[1] * 100 for n in (21, 50)}
    now = []
    for n, s in pct.items():
        cur, prev = s.iloc[-1], s.iloc[-6]
        now.append(f'<tr><th>Above {n}-day EMA</th><td class="n big">{cur:.0f}%</td><td class=n>{prev:.0f}%</td><td class="n {"up" if cur >= prev else "dn"}">{cur - prev:+.0f} pts</td></tr>')
    hist = []
    for d in close.index[-20:][::-1]:
        cells = "".join(f'<td class="n heat" style="--p:{pct[n][d]:.0f}%">{pct[n][d]:.0f}%</td>' for n in (21, 50))
        hist.append(f"<tr><th>{d:%a %d %b}</th>{cells}</tr>")
    return (table(["Sectors", "Now", "1 week ago", "Change"], now)
            + "<h2>Last 20 trading days</h2>" + table(["Date", "Above 21 EMA", "Above 50 EMA"], hist))


def indexes(close):
    rows = []
    for t, name in (("^IXIC", "Nasdaq Composite"), ("^GSPC", "S&P 500")):
        c = close[t].dropna()
        rows.append(f"<tr><th>{name}</th><td class=n>{c.iloc[-1]:,.2f}</td>" + "".join(box(c.iloc[-1] > ema(c, n).iloc[-1]) for n in EMAS) + "</tr>")
    return table(["Index", "Last", "10 EMA", "21 EMA", "50 EMA"], rows)


PAGE = """<!doctype html><html lang=en><head><meta charset=utf-8>
<meta name=viewport content="width=device-width,initial-scale=1"><title>Market monitor</title>
<link href="https://fonts.googleapis.com/css2?family=IBM+Plex+Sans+Condensed:wght@400;600&display=swap" rel=stylesheet>
<style>
:root{color-scheme:light dark;--bg:#f5f7fa;--ink:#132238;--line:#cdd5e0;--up:#08755a;--dn:#b3263e}
@media(prefers-color-scheme:dark){:root{--bg:#101a2b;--ink:#e6ecf5;--line:#2c3b54;--up:#4fd1a5;--dn:#ff8095}}
body{margin:0 auto;max-width:960px;padding:20px;background:var(--bg);color:var(--ink);font:16px "IBM Plex Sans Condensed",system-ui,sans-serif}
h1{margin:0}h2{font-size:18px;margin-top:28px}
nav{display:flex;flex-wrap:wrap;gap:4px;margin:18px 0;border-bottom:2px solid var(--ink)}
button{font:inherit;border:0;background:none;color:inherit;padding:8px 14px;cursor:pointer}
button[aria-selected=true]{background:var(--ink);color:var(--bg)}
.scroll{overflow-x:auto}table{border-collapse:collapse;width:100%;font-variant-numeric:tabular-nums}
th,td{padding:7px 10px;border-bottom:1px solid var(--line);text-align:left;white-space:nowrap}
.n{text-align:right}.up{color:var(--up)}.dn{color:var(--dn)}.big{font-size:28px;font-weight:600}
.box{display:inline-block;min-width:52px;text-align:center;padding:2px 6px;border:1px solid;font-weight:600}
.yes{color:var(--up)}.no{color:var(--dn)}
.heat{background:linear-gradient(90deg,color-mix(in srgb,var(--up) 25%,transparent) var(--p),transparent var(--p))}
</style></head><body><h1>Market monitor</h1><p>@@STAMP@@</p><nav role=tablist>@@TABS@@</nav>@@PANELS@@
<script>
const b=[...document.querySelectorAll('[role=tab]')],p=[...document.querySelectorAll('section')];
function show(i){b.forEach((x,j)=>x.setAttribute('aria-selected',i==j));p.forEach((x,j)=>x.hidden=i!=j)}
b.forEach((x,i)=>x.onclick=()=>show(i));show(0);
</script></body></html>"""


def main():
    ndx = nasdaq100()
    spx = members("https://en.wikipedia.org/wiki/List_of_S%26P_500_companies")
    close = prices(sorted(set(ndx + spx + list(SECTORS) + ["SPY", "^IXIC", "^GSPC"])))
    spy = close["SPY"]
    pick = lambda group: close[[t for t in group if t in close.columns]]
    sectors = pick(SECTORS)
    panels = {
        "Breadth history": breadth(sectors),
        "Indexes": indexes(close),
        "Sector ranking": rank(sectors, spy, names=SECTORS),
        "Nasdaq-100 top 50": rank(pick(ndx), spy, top=50),
        "S&P 500 top 50": rank(pick(spx), spy, top=50),
    }
    stamp = (f"Prices through {close.index[-1]:%d %B %Y}. Built {dt.datetime.now(dt.timezone.utc):%d %b %H:%M} UTC. "
             f"{sectors.shape[1]} of {len(SECTORS)} sectors loaded. RS score is the average of 1m and 3m performance vs SPY.")
    html = (PAGE.replace("@@STAMP@@", stamp)
            .replace("@@TABS@@", "".join(f"<button role=tab>{k}</button>" for k in panels))
            .replace("@@PANELS@@", "".join(f"<section>{v}</section>" for v in panels.values())))
    pathlib.Path("site").mkdir(exist_ok=True)
    pathlib.Path("site/index.html").write_text(html, encoding="utf-8")
    print("Wrote site/index.html")


if __name__ == "__main__":
    main()
