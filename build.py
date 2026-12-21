"""Builds site/index.html from Yahoo Finance.  pip install yfinance pandas lxml requests"""
import io, json, pathlib, datetime as dt
from html import escape
import pandas as pd, requests, yfinance as yf

# Edit this to match your own 41 sectors (ticker: name)
SECTORS = dict(s.split(":") for s in """XLK:Technology|XLF:Financials|XLV:Health care|XLY:Consumer discretionary|XLP:Consumer staples|XLE:Energy|XLI:Industrials|XLB:Materials|XLU:Utilities|XLRE:Real estate|XLC:Communication services|SMH:Semiconductors|IGV:Software|CIBR:Cybersecurity|SKYY:Cloud computing|XBI:Biotech (equal weight)|IBB:Biotech|IHI:Medical devices|XPH:Pharmaceuticals|KBE:Banks|KRE:Regional banks|KIE:Insurance|IAI:Brokers and exchanges|XHB:Homebuilders|ITB:Home construction|XRT:Retail|XOP:Oil and gas exploration|OIH:Oil services|XME:Metals and mining|GDX:Gold miners|SIL:Silver miners|COPX:Copper miners|URA:Uranium|TAN:Solar|LIT:Lithium and batteries|JETS:Airlines|IYT:Transportation|ITA:Aerospace and defense|PAVE:Infrastructure|PEJ:Leisure and entertainment|FDN:Internet""".split("|"))
EMAS = (10, 21, 50)
TOP_SECTORS = 10        # rows in the main sector table
EMERGING = 5            # rows in the emerging sectors table
EMERGING_LOOKBACK = 10  # trading days over which "emerging" is measured
BREADTH_DAYS = 20       # window of the breadth charts
CHART_DAYS = 60         # daily candles stored per ticker (small charts show the last 40)


# ---------- data ----------

def members(url):
    """Ticker -> company name for an index, read from its Wikipedia page."""
    html = requests.get(url, headers={"User-Agent": "market-monitor/1.0"}, timeout=30).text
    for t in pd.read_html(io.StringIO(html)):
        for col in ("Symbol", "Ticker"):
            if col in t.columns and len(t) > 90:
                tickers = [str(s).strip().replace(".", "-") for s in t[col]]
                label = next((c for c in ("Company", "Security") if c in t.columns), col)
                return dict(zip(tickers, (str(s).strip() for s in t[label])))
    raise RuntimeError(f"No ticker table found at {url}")


def prices(tickers):
    """Daily open, high, low and close, one DataFrame each, sharing the same dates."""
    data = yf.download(tickers, period="1y", auto_adjust=True, progress=False)
    close = data["Close"].dropna(how="all").ffill(limit=3)
    good = close.columns[close.iloc[-64:].notna().all()]
    if len(good) < 0.9 * len(tickers):  # fail rather than publish partial data
        raise RuntimeError(f"Only {len(good)} of {len(tickers)} tickers downloaded")
    ohlc = {k: data[k].reindex(index=close.index, columns=good) for k in ("Open", "High", "Low")}
    return {**ohlc, "Close": close[good]}


def fund_names(tickers):
    """Full ETF names from Yahoo. Optional: a failed lookup just leaves the name out."""
    out = {}
    for t in tickers:
        try:
            meta = yf.Ticker(t).get_history_metadata()
            out[t] = meta.get("longName") or meta.get("shortName") or ""
        except Exception as e:
            print(f"No fund name for {t}: {e}")
    return out


def ema(c, n):
    return c.ewm(span=n, adjust=False, min_periods=n).mean()


def chart_data(px, tickers):
    """Candles for the browser to draw. EMAs are sent as one starting value each and rolled forward there."""
    close, start = px["Close"], -CHART_DAYS
    num = lambda v: None if pd.isna(v) else float(f"{v:.6g}")
    out = {}
    for t in tickers:
        out[t] = {k[0].lower(): [num(v) for v in px[k][t].iloc[start:]] for k in ("Open", "High", "Low", "Close")}
        out[t]["e"] = [num(ema(close[t], n).iloc[start - 1]) for n in EMAS]
    return out


# ---------- calculations ----------

def strength(close, spy, ago=0):
    """Performance vs SPY and an RS score out of 100: the share of the group this ticker matches or beats."""
    end = -1 - ago
    rel = lambda n: ((close.iloc[end] / close.iloc[end - n]) - (spy.iloc[end] / spy.iloc[end - n])) * 100
    df = pd.DataFrame({"m1": rel(21), "m3": rel(63)})
    df["avg"] = (df.m1 + df.m3) / 2
    df["score"] = df.avg.rank(pct=True) * 100
    df["rank"] = df.avg.rank(ascending=False, method="first")
    for n in EMAS:
        df[n] = close.iloc[end] > ema(close, n).iloc[end]
    return df.sort_values("avg", ascending=False)


def sector_tables(close, spy):
    """The leaders, then the sectors outside them whose RS score has risen the most.
    Sectors above their 21-day EMA come first, so a falling sector only appears if there is room."""
    now, before = strength(close, spy), strength(close, spy, ago=EMERGING_LOOKBACK)
    now["gain"] = now.score - before.score
    now["was"] = before["rank"]
    top, rest = now.head(TOP_SECTORS), now.iloc[TOP_SECTORS:]
    return top, rest[rest.gain > 0].sort_values([21, "gain"], ascending=False).head(EMERGING)


def breadth(close):
    """Percentage of the group above its 21 and 50-day EMA, per day."""
    return {n: (close > ema(close, n)).sum(axis=1) / close.shape[1] * 100 for n in (21, 50)}


# ---------- HTML ----------

def tone(v):
    return "up" if v > 0.004 else "dn" if v < -0.004 else ""


def signed(v, digits=0):
    return f"{round(v, digits) + 0.0:+.{digits}f}" if round(v, digits) else "0"


def ticker_table(df, names, subnames=None, emerging=False):
    rows = []
    for i, (t, r) in enumerate(df.iterrows(), 1):
        name, sub = escape(names.get(t, "")), escape((subnames or {}).get(t, ""))
        change = (f'<td class="n gain" data-l="Score change"><b class=up>{r.gain:+.0f}</b>'
                  f'<small>rank {r.was:.0f} to {r["rank"]:.0f}</small></td>') if emerging else ""
        chips = "".join(f'<span class="chip {"on" if r[n] else "off"}" title="{"Above" if r[n] else "Below"} the {n}-day EMA">'
                        f'<i aria-hidden=true>{"▲" if r[n] else "▽"}</i>{n}<span class=sr> {"above" if r[n] else "below"}</span></span>' for n in EMAS)
        rows.append(
            f'<tr><td class="n rank">{i}</td>'
            f'<th scope=row class=who><b>{t}</b><span>{name}</span>{f"<small>{sub}</small>" if sub else ""}</th>'
            f'<td class=spark><button class=mini data-t="{t}" data-name="{name}" aria-label="Enlarge the {t} daily chart"></button></td>'
            f'<td class="n score" data-l="RS score"><b>{r.score:.0f}</b><span class=bar><i style="width:{r.score:.0f}%"></i></span></td>{change}'
            f'<td class="n {tone(r.m1)}" data-l="1 month vs SPY">{signed(r.m1, 1)}%</td>'
            f'<td class="n {tone(r.m3)}" data-l="3 months vs SPY">{signed(r.m3, 1)}%</td>'
            f'<td class=chips>{chips}</td></tr>')
    head = ('<th class=n>#</th><th>Name</th><th>Daily chart, 40 days</th><th class=n>RS score</th>'
            + (f"<th class=n>Change, {EMERGING_LOOKBACK} days</th>" if emerging else "")
            + "<th class=n>1m vs SPY</th><th class=n>3m vs SPY</th><th>Price vs EMA</th>")
    return f"<table class=stocks><thead><tr>{head}</tr></thead><tbody>{''.join(rows)}</tbody></table>"


def block(title, note, body):
    return f"<div class=block><h2>{title}</h2><p class=note>{note}</p>{body}</div>"


def breadth_panel(pct, count):
    days = pct[21].index[-BREADTH_DAYS:]
    stats = "".join(
        f'<div><span class="key s{n}"></span>Above {n}-day EMA <b>{s.iloc[-1]:.0f}%</b> '
        f'<span class={tone(s.iloc[-1] - s.iloc[-6])}>{signed(s.iloc[-1] - s.iloc[-6])} pts in 1 week</span> '
        f'<span class={tone(s.iloc[-1] - s[days[0]])}>{signed(s.iloc[-1] - s[days[0]])} pts since {days[0].day} {days[0]:%b}</span></div>'
        for n, s in pct.items())
    rows = "".join(f"<tr><th scope=row>{d:%a} {d.day} {d:%b}</th>" + "".join(
        f'<td class=n>{s[d]:.0f}%</td><td class="n {tone(c[d])}">{signed(c[d])}</td>' for s, c in ((s, s.diff()) for s in pct.values())) + "</tr>"
        for d in days[::-1])
    data = (f"<details><summary>Show the numbers</summary><table class=plain><thead><tr><th>Date</th><th class=n>Above 21 EMA</th><th class=n>Daily change</th>"
            f"<th class=n>Above 50 EMA</th><th class=n>Daily change</th></tr></thead><tbody>{rows}</tbody></table></details>")
    return (block("How many sectors are trending up", f"Share of the {count} tracked sectors trading above their moving average, last {BREADTH_DAYS} trading days.",
                  f"<div class=legend>{stats}</div><div class=chart id=breadth></div>")
            + block("Daily change in breadth", "Percentage points gained or lost each day. Bars above the line mean more sectors moved above their average.",
                    "<div class=pair><div><h3>21-day EMA</h3><div class=chart id=change21></div></div>"
                    "<div><h3>50-day EMA</h3><div class=chart id=change50></div></div></div>" + data))


INDEXES = {"^IXIC": "Nasdaq Composite", "^GSPC": "S&P 500"}


def index_facts(close, t):
    c = close[t].dropna()
    return c.iloc[-1], (c.iloc[-1] / c.iloc[-2] - 1) * 100, {n: c.iloc[-1] > ema(c, n).iloc[-1] for n in EMAS}


def index_panel(close):
    out = ""
    for t, name in INDEXES.items():
        last, day, above = index_facts(close, t)
        up = [str(n) for n, a in above.items() if a]
        down = [str(n) for n, a in above.items() if not a]
        said = [f"{word} its {' and '.join([', '.join(ns[:-1]), ns[-1]] if ns[1:] else ns)}-day EMA{'s' if ns[1:] else ''}" for word, ns in (("above", up), ("below", down)) if ns]
        out += block(escape(name), f'{last:,.2f} <span class={tone(day)}>{day:+.2f}% on the day</span>. Trading {" and ".join(said)}.',
                     f'<div class="chart candles" data-t="{t}"></div>')
    return out


def summary(close, pct):
    items = []
    for t, name in INDEXES.items():
        last, day, _ = index_facts(close, t)
        items.append((escape(name), f"{last:,.0f}", day, f"{day:+.2f}%"))
    for n, s in pct.items():
        d = s.iloc[-1] - s.iloc[-6]
        items.append((f"Sectors above {n} EMA", f"{s.iloc[-1]:.0f}%", d, f"{signed(d)} pts in 1 week"))
    return "".join(f"<div><dt>{k}</dt><dd>{v} <span class={tone(d)}>{txt}</span></dd></div>" for k, v, d, txt in items)


PAGE = r"""<!doctype html><html lang=en><head><meta charset=utf-8>
<meta name=viewport content="width=device-width,initial-scale=1"><title>Market monitor</title>
<link href="https://fonts.googleapis.com/css2?family=IBM+Plex+Sans+Condensed:wght@400;500;600&display=swap" rel=stylesheet>
<style>
:root{color-scheme:light dark;--bg:#f3f5f8;--card:#fff;--ink:#132238;--mute:#5a687d;--line:#dde3eb;--up:#08755a;--dn:#b3263e;--s1:#257de0;--s2:#f47230;--s3:#6a4ce2}
@media(prefers-color-scheme:dark){:root{--bg:#0d1523;--card:#141f32;--ink:#e6ecf5;--mute:#9aa8bd;--line:#26344b;--up:#4fd1a5;--dn:#ff8095;--s1:#338ced;--s2:#e76624;--s3:#9887ef}}
*{box-sizing:border-box}
body{margin:0;background:var(--bg);color:var(--ink);font:16px/1.4 "IBM Plex Sans Condensed",system-ui,sans-serif}
.wrap{max-width:1120px;margin:0 auto;padding:0 24px}
header .wrap{display:flex;flex-wrap:wrap;align-items:flex-end;justify-content:space-between;gap:20px 40px;padding-top:28px;padding-bottom:22px}
h1{margin:0;font-size:30px;line-height:1.1;font-weight:600}
.stamp,.note,footer{color:var(--mute)}.stamp{margin:6px 0 0;font-size:14px}
dl{display:flex;flex-wrap:wrap;gap:14px 32px;margin:0}dt{font-size:14px;color:var(--mute)}dd{margin:0;font-size:20px;font-weight:600}dd span{font-size:14px;font-weight:500}
nav{position:sticky;top:0;z-index:5;background:var(--ink);color:var(--bg)}
nav .wrap{display:flex;overflow-x:auto;scrollbar-width:none}
nav button{font:inherit;font-weight:500;color:inherit;background:none;border:0;border-bottom:3px solid transparent;border-top:3px solid transparent;padding:10px 16px;opacity:.72;white-space:nowrap;cursor:pointer}
nav button:first-child{margin-left:-16px}nav button:hover{opacity:1}nav button[aria-selected=true]{opacity:1;border-bottom-color:var(--s1)}
nav button:focus-visible{outline-offset:-4px}:focus-visible{outline:2px solid var(--s1);outline-offset:2px}
main.wrap{padding-top:24px;padding-bottom:24px}
.block{background:var(--card);border-radius:8px;padding:22px 24px;margin-bottom:20px}
h2{margin:0;font-size:21px;font-weight:600;line-height:1.25}h3{margin:0 0 6px;font-size:15px;font-weight:500}.note{margin:4px 0 16px;max-width:110ch}
table{border-collapse:collapse;width:100%;font-variant-numeric:tabular-nums}
thead th{font-size:14px;font-weight:500;color:var(--mute);white-space:nowrap;padding-top:0}
th,td{padding:9px 10px;border-bottom:1px solid var(--line);text-align:left}tbody tr:last-child>*{border-bottom:0}
th:first-child,td:first-child{padding-left:0}th:last-child,td:last-child{padding-right:0}
.stocks tbody tr:hover{background:color-mix(in srgb,var(--s1) 6%,transparent)}
.n{text-align:right;white-space:nowrap}.up{color:var(--up)}.dn{color:var(--dn)}.rank{color:var(--mute);width:28px}
.who{font-weight:400;line-height:1.25}.who b{font-weight:600;display:inline-block;min-width:50px;margin-right:6px}.who small{display:block;color:var(--mute);font-size:13px}
.mini{display:block;width:172px;height:48px;padding:2px;border:0;border-radius:4px;background:none;cursor:zoom-in}.mini:hover{background:color-mix(in srgb,var(--s1) 12%,transparent)}
.score b{font-size:20px;font-weight:600}.bar{display:block;width:72px;height:4px;margin:1px 0 0 auto;border-radius:2px;background:var(--line)}.bar i{display:block;height:100%;border-radius:2px;background:var(--s1)}
.gain b{font-size:18px;font-weight:600}.gain small{display:block;color:var(--mute);font-size:13px}
.chips{white-space:nowrap}.chip{display:inline-block;min-width:42px;text-align:center;font-size:14px;font-weight:500;padding:1px 6px;margin-right:4px;border-radius:4px;border:1px solid}
.chip i{font-style:normal;font-size:10px;margin-right:3px}.chip:last-child{margin:0}.on{color:var(--up);background:color-mix(in srgb,var(--up) 13%,transparent);border-color:transparent}.off{color:var(--dn)}
.legend{display:flex;flex-wrap:wrap;gap:6px 36px;margin-bottom:10px}.legend b{font-size:20px;font-weight:600;margin:0 6px}.legend div>span:not(.key){margin-right:8px;font-size:15px}
.key{display:inline-block;width:16px;height:3px;border-radius:2px;margin-right:7px;vertical-align:middle}.s21,.e0{background:var(--s1)}.s50,.e1{background:var(--s2)}.e2{background:var(--s3)}
.pair{display:grid;grid-template-columns:1fr 1fr;gap:28px}.chart{min-width:0}
svg{display:block}svg text{fill:var(--mute);font-size:13px;font-family:inherit}svg .end{fill:var(--ink);font-weight:600}
.emas{display:flex;flex-wrap:wrap;gap:4px 20px;font-size:14px;margin-bottom:6px}
details{margin-top:16px}summary{cursor:pointer;color:var(--mute);width:max-content}.plain{margin-top:12px;max-width:640px}.plain tbody th{font-weight:400}
#tip{position:fixed;z-index:20;pointer-events:none;background:var(--ink);color:var(--bg);padding:7px 10px;border-radius:5px;font-size:14px;line-height:1.4;white-space:pre;font-variant-numeric:tabular-nums}
dialog{width:min(980px,calc(100vw - 24px));max-width:none;border:0;border-radius:10px;padding:20px 24px 24px;background:var(--card);color:var(--ink)}dialog::backdrop{background:#0009}
dialog form{display:flex;justify-content:space-between;align-items:flex-start;gap:16px;margin-bottom:12px}dialog form button{font:inherit;font-weight:500;color:inherit;background:none;border:1px solid var(--line);border-radius:5px;padding:5px 14px;cursor:pointer}
footer.wrap{font-size:14px;padding-bottom:36px}footer p{margin:0 0 4px;max-width:90ch}
.sr{position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%)}[hidden]{display:none!important}
@media(max-width:860px){
 .wrap{padding-left:16px;padding-right:16px}.block{padding:18px 16px}.pair{grid-template-columns:1fr}
 dl{display:grid;grid-template-columns:1fr 1fr;width:100%}
 .stocks,.stocks tbody{display:block}.stocks thead{display:none}
 .stocks tr{display:grid;grid-template-columns:22px 1fr 1fr 1fr;gap:6px 10px;padding:14px 0;border-bottom:1px solid var(--line)}.stocks tr:last-child{border:0}
 .stocks tr>*{padding:0;border:0;text-align:left}
 .stocks .who{grid-column:2/-1}.stocks .spark{grid-column:2/-1}.mini{width:100%;height:64px}.stocks .chips{grid-column:2/-1}
 .stocks td[data-l]{grid-column:span 1}.stocks td.score{grid-column:2}
 .stocks td[data-l]::before{content:attr(data-l);display:block;font-size:13px;color:var(--mute);white-space:nowrap}.stocks .bar{margin-left:0;width:56px}
 .stocks td.gain{grid-column:span 2}.stocks .gain+td[data-l]{grid-column:2}.score b,.gain b,.stocks td[data-l]{font-size:17px}
}
@media(max-width:480px){.plain th,.plain td{padding:7px 5px;font-size:13px}.plain thead th{white-space:normal}}
</style></head><body>
<header><div class=wrap><div><h1>Market monitor</h1><p class=stamp>@@STAMP@@</p></div><dl>@@SUMMARY@@</dl></div></header>
<nav><div class=wrap role=tablist aria-label="Market views">@@TABS@@</div></nav>
<main class=wrap>@@PANELS@@</main>
<footer class=wrap>@@FOOT@@</footer>
<dialog aria-labelledby=dt><form method=dialog><div><h2 id=dt></h2><span class=note>Daily candles, last @@CHARTDAYS@@ trading days</span></div><button>Close</button></form><div class="chart candles"></div></dialog>
<div id=tip hidden></div>
<script>
const D=@@DATA@@;
const $=(s,r=document)=>r.querySelector(s),$$=(s,r=document)=>[...r.querySelectorAll(s)];
const day=s=>new Date(s+'T12:00').toLocaleDateString('en-GB',{day:'numeric',month:'short'});
const tip=$('#tip'),sign=v=>(v>0?'+':'')+Math.round(v);
const price=v=>v.toLocaleString('en-US',{minimumFractionDigits:2,maximumFractionDigits:2});
const line=(x1,y1,x2,y2,c='--line')=>`<path d="M${x1} ${y1}L${x2} ${y2}" stroke="var(${c})" fill="none"/>`;
const text=(x,y,s,a='start',c='')=>`<text x="${x}" y="${y}" text-anchor="${a}" class="${c}">${s}</text>`;
const curve=(pts,c)=>`<path d="${pts.map((p,i)=>(i?'L':'M')+p[0].toFixed(1)+' '+p[1].toFixed(1)).join('')}" stroke="var(${c})" stroke-width="2" stroke-linejoin="round" stroke-linecap="round" fill="none"/>`;

function svg(el,w,h,body,label){el.innerHTML=`<svg viewBox="0 0 ${w} ${h}" width="${w}" height="${h}" role="img" aria-label="${label}">${body}</svg>`;return el.firstChild}

// Crosshair and tooltip: snaps to the nearest day.
function hover(s,n,x,top,bottom,say){
  const c=document.createElementNS(s.namespaceURI,'path');c.setAttribute('stroke','var(--mute)');s.append(c);
  s.onpointermove=e=>{
    const left=s.getBoundingClientRect().left,i=Math.max(0,Math.min(n-1,Math.round((e.clientX-left-x(0))/(x(1)-x(0)))));
    c.setAttribute('d',`M${x(i)} ${top}V${bottom}`);tip.textContent=say(i);tip.hidden=false;
    ($('dialog').open?$('dialog'):document.body).append(tip);
    const w=tip.offsetWidth,px=e.clientX+14+w>innerWidth?e.clientX-w-14:e.clientX+14;
    tip.style.left=Math.max(4,px)+'px';tip.style.top=Math.max(4,e.clientY-tip.offsetHeight-10)+'px'};
  s.onpointerleave=()=>{tip.hidden=true;c.setAttribute('d','')};
}

function candles(d,from,n,x,y,bw){
  const p={up:['',''],dn:['','']};
  for(let i=from;i<n;i++){const o=d.o[i],h=d.h[i],l=d.l[i],c=d.c[i];if([o,h,l,c].includes(null))continue;
    const k=c>=o?'up':'dn',cx=x(i-from),a=y(Math.max(o,c)),b=Math.max(y(Math.min(o,c)),a+1);
    p[k][0]+=`M${cx.toFixed(1)} ${y(h).toFixed(1)}V${y(l).toFixed(1)}`;p[k][1]+=`M${(cx-bw/2).toFixed(1)} ${a.toFixed(1)}h${bw.toFixed(1)}V${b.toFixed(1)}h${(-bw).toFixed(1)}z`}
  return Object.entries(p).map(([k,[w,b]])=>`<path d="${w}" stroke="var(--${k})"/><path d="${b}" fill="var(--${k})"/>`).join('');
}
const span=(d,from,extra=[])=>{const v=[...d.h.slice(from),...d.l.slice(from),...d.c.slice(from),...extra].filter(z=>z!=null);return[Math.min(...v),Math.max(...v)]};

function mini(el){
  const d=D.charts[el.dataset.t];if(!d)return;const w=el.clientWidth-4,h=el.clientHeight-4,n=d.c.length,from=Math.max(0,n-40),m=n-from;
  const[lo,hi]=span(d,from),y=v=>2+(hi-v)/(hi-lo||1)*(h-4),x=i=>(i+.5)*w/m;
  svg(el,w,h,candles(d,from,n,x,y,Math.max(1.5,Math.min(5,w/m*.62))),el.dataset.t+' daily chart');
}

function big(el,t){
  const d=D.charts[t],n=d.c.length,W=el.clientWidth,H=Math.max(260,Math.min(400,W*.42)),L=4,R=64,T=8,B=26;
  const em=D.emas.map((p,j)=>{let e=d.e[j];const k=2/(p+1);return d.c.map(c=>e==null||c==null?e:(e=c*k+e*(1-k)))});
  const[lo,hi]=span(d,0,em.flat()),y=v=>T+(hi-v)/(hi-lo||1)*(H-T-B),x=i=>L+(i+.5)*(W-L-R)/n;
  const raw=(hi-lo)/5,mag=10**Math.floor(Math.log10(raw)),step=[1,2,5,10].find(s=>s*mag>=raw)*mag;let g='';
  for(let v=Math.ceil(lo/step)*step;v<=hi;v+=step)g+=line(L,y(v),W-R,y(v))+text(W-R+8,y(v)+4,v.toLocaleString('en-US',{maximumFractionDigits:step<1?2:0,minimumFractionDigits:step<1?2:0}));
  const every=W<560?20:10;for(let i=n-1;i>=0;i-=every)if(x(i)>20)g+=text(x(i),H-6,day(D.dates[i]),i==n-1?'end':'middle');
  g+=candles(d,0,n,x,y,Math.min(9,(W-L-R)/n*.62));
  em.forEach((e,j)=>g+=curve(e.map((v,i)=>v==null?null:[x(i),y(v)]).filter(Boolean),'--s'+(j+1)));
  el.innerHTML='<div class=emas>'+D.emas.map((p,j)=>`<span><span class="key e${j}"></span>${p}-day EMA</span>`).join('')+'</div><div></div>';
  hover(svg(el.lastChild,W,H,g,t+' daily candles with moving averages'),n,x,T,H-B,i=>d.c[i]==null||d.o[i]==null?day(D.dates[i])+'\nNo trade':
    `${day(D.dates[i])}\nOpen   ${price(d.o[i])}\nHigh   ${price(d.h[i])}\nLow   ${price(d.l[i])}\nClose  ${price(d.c[i])}`);
}

function breadthLines(el){
  const b=D.breadth,n=b.dates.length,W=el.clientWidth,H=300,L=40,R=52,T=10,B=28,x=i=>L+i*(W-L-R)/(n-1),y=v=>T+(100-v)/100*(H-T-B);let g='';
  for(const v of[0,25,50,75,100])g+=line(L,y(v),W-R,y(v))+text(L-8,y(v)+4,v+'%','end');
  const every=W<560?6:3;for(let i=n-1;i>=0;i-=every)g+=text(x(i),H-6,day(b.dates[i]),'middle');
  const ends=[b.p21,b.p50].map(s=>y(s[n-1]));let[a,c]=ends;if(Math.abs(a-c)<16){const m=(a+c)/2,s=a<=c?-8:8;a=m+s;c=m-s}
  [['--s2',b.p50,c],['--s1',b.p21,a]].forEach(([k,s,ly])=>g+=curve(s.map((v,i)=>[x(i),y(v)]),k)+`<circle cx="${x(n-1)}" cy="${y(s[n-1])}" r="5" fill="var(${k})" stroke="var(--card)" stroke-width="2"/>`+text(x(n-1)+11,ly+5,Math.round(s[n-1])+'%','start','end'));
  hover(svg(el,W,H,g,'Percentage of sectors above their 21 and 50-day EMA'),n,x,T,H-B,i=>`${day(b.dates[i])}\nAbove 21 EMA  ${Math.round(b.p21[i])}%\nAbove 50 EMA  ${Math.round(b.p50[i])}%`);
}

function changeBars(el,k){
  const b=D.breadth,s=b['c'+k],n=s.length,W=el.clientWidth,H=190,L=40,R=4,T=8,B=28,m=Math.max(10,Math.ceil(Math.max(...b.c21.map(Math.abs),...b.c50.map(Math.abs))/10)*10);
  const sl=(W-L-R)/n,x=i=>L+(i+.5)*sl,y=v=>T+(m-v)/(2*m)*(H-T-B),w=Math.min(18,sl-2);let g='';
  for(const v of[m,0,-m])g+=line(L,y(v),W-R,y(v),v?'--line':'--mute')+text(L-8,y(v)+4,sign(v),'end');
  s.forEach((v,i)=>{const h=Math.abs(y(v)-y(0)),r=Math.min(3,h,w/2),q=v>0?-1:1;if(h>.2)g+=`<path fill="var(--${v>0?'up':'dn'})" d="M${x(i)-w/2} ${y(0)}v${q*(h-r)}q0 ${q*r} ${r} ${q*r}h${w-2*r}q${r} 0 ${r} ${-q*r}v${-q*(h-r)}z"/>`});
  for(let i=n-1;i>=0;i-=6)g+=text(x(i),H-6,day(b.dates[i]),i==n-1?'end':'middle');
  hover(svg(el,W,H,g,`Daily change in the percentage of sectors above the ${k}-day EMA`),n,x,T,H-B,i=>`${day(b.dates[i])}\n${sign(s[i])} pts`);
}

// Charts are drawn when their tab is visible, so they can use the real width.
function draw(){
  const p=$('main>section:not([hidden])');$$('.mini',p).forEach(mini);$$('.candles',p).forEach(e=>big(e,e.dataset.t));
  if($('#breadth',p)){breadthLines($('#breadth'));changeBars($('#change21'),21);changeBars($('#change50'),50)}
  const o=$('dialog');if(o.open)big($('.candles',o),o.dataset.t);
}
const tabs=$$('[role=tab]'),panels=$$('main>section');
function show(i,push){tabs.forEach((x,j)=>{x.setAttribute('aria-selected',i==j);x.tabIndex=i==j?0:-1});panels.forEach((x,j)=>x.hidden=i!=j);
  if(push){scrollTo(0,Math.min(scrollY,$('header').offsetHeight));history.replaceState(null,'','#'+panels[i].dataset.id);tabs[i].scrollIntoView({block:'nearest',inline:'nearest'})}draw()}
tabs.forEach((x,i)=>{x.onclick=()=>show(i,1);x.onkeydown=e=>{const s={ArrowRight:1,ArrowLeft:-1}[e.key];if(s){const j=(i+s+tabs.length)%tabs.length;show(j,1);tabs[j].focus()}}});
const byHash=()=>show(Math.max(0,panels.findIndex(p=>'#'+p.dataset.id==location.hash)));addEventListener('hashchange',byHash);byHash();
$$('.mini').forEach(b=>b.onclick=()=>{const o=$('dialog');o.dataset.t=b.dataset.t;$('#dt').textContent=b.dataset.t+'  '+b.dataset.name;o.showModal();big($('.candles',o),b.dataset.t)});
$('dialog').onclick=e=>{if(e.target==e.currentTarget)e.target.close()};$('dialog').onclose=()=>{tip.hidden=true};
let was=innerWidth,wait;addEventListener('resize',()=>{if(innerWidth!=was){was=innerWidth;clearTimeout(wait);wait=setTimeout(draw,120)}});
</script></body></html>"""


def main():
    ndx = members("https://en.wikipedia.org/wiki/List_of_NASDAQ-100_companies")
    spx = members("https://en.wikipedia.org/wiki/List_of_S%26P_500_companies")
    px = prices(sorted({*ndx, *spx, *SECTORS, *INDEXES, "SPY"}))
    close = px["Close"]
    spy = close["SPY"]
    pick = lambda group: close[[t for t in group if t in close.columns]]

    sectors = pick(SECTORS)
    top, emerging = sector_tables(sectors, spy)
    funds = fund_names([*top.index, *emerging.index])
    ndx_top = strength(pick(ndx), spy).head(50)
    spx_top = strength(pick(spx), spy).head(50)
    pct = breadth(sectors)

    how = "Select any chart to enlarge it."
    panels = {
        "Breadth history": breadth_panel(pct, sectors.shape[1]),
        "Indexes": index_panel(close),
        "Sector ranking": (
            block(f"Top {TOP_SECTORS} sectors by relative strength", f"The strongest of {sectors.shape[1]} sector ETFs over the last 1 and 3 months, compared with SPY. {how}",
                  ticker_table(top, SECTORS, funds))
            + block(f"Top {EMERGING} emerging sectors", f"Outside the top {TOP_SECTORS}, but with the biggest rise in RS score over the last {EMERGING_LOOKBACK} trading days. Sectors above their 21-day EMA are listed first.",
                    ticker_table(emerging, SECTORS, funds, emerging=True))),
        "Nasdaq-100 top 50": block("Strongest Nasdaq-100 stocks", f"Top 50 by relative strength. Scores compare each stock with the rest of the Nasdaq-100. {how}", ticker_table(ndx_top, ndx)),
        "S&P 500 top 50": block("Strongest S&P 500 stocks", f"Top 50 by relative strength. Scores compare each stock with the rest of the S&P 500. {how}", ticker_table(spx_top, spx)),
    }

    days = pct[21].index[-BREADTH_DAYS:]
    iso = lambda index: [f"{d:%Y-%m-%d}" for d in index]
    data = {
        "emas": EMAS, "dates": iso(close.index[-CHART_DAYS:]),
        "breadth": {"dates": iso(days), **{f"p{n}": s[days].round(1).tolist() for n, s in pct.items()}, **{f"c{n}": s.diff()[days].round(1).tolist() for n, s in pct.items()}},
        "charts": chart_data(px, dict.fromkeys([*INDEXES, *top.index, *emerging.index, *ndx_top.index, *spx_top.index])),
    }
    last, built = close.index[-1], dt.datetime.now(dt.timezone.utc)
    stamp = f"Prices through {last.day} {last:%B %Y}. Built {built.day} {built:%b %H:%M} UTC."
    foot = ("<p>RS score: each ticker's average 1-month and 3-month performance vs SPY, ranked against its own group and scaled so 100 is the strongest.</p>"
            f"<p>{sectors.shape[1]} of {len(SECTORS)} sectors loaded. Prices from Yahoo Finance, index members from Wikipedia.</p>")
    ids = ["breadth-history", "indexes", "sector-ranking", "nasdaq-100", "sp-500"]
    parts = {
        "STAMP": stamp, "SUMMARY": summary(close, pct), "FOOT": foot, "CHARTDAYS": str(CHART_DAYS),
        "TABS": "".join(f'<button role=tab id="tab-{i}" aria-controls="panel-{i}">{escape(k)}</button>' for i, k in zip(ids, panels)),
        "PANELS": "".join(f'<section role=tabpanel id="panel-{i}" data-id="{i}" aria-labelledby="tab-{i}">{v}</section>' for i, v in zip(ids, panels.values())),
        "DATA": json.dumps(data, separators=(",", ":"), allow_nan=False).replace("<", "\\u003c"),
    }
    html = PAGE
    for k, v in parts.items():
        html = html.replace(f"@@{k}@@", v)
    pathlib.Path("site").mkdir(exist_ok=True)
    pathlib.Path("site/index.html").write_text(html, encoding="utf-8")
    print("Wrote site/index.html")


if __name__ == "__main__":
    main()

