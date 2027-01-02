"""Keeps score of the stocks Market Portal lists:   python track.py

record/signals.csv is the record: what the site's rules listed at each close. Lines are only ever added.
Sessions since the last run are worked out with the same code as the site, using prices up to that day only.
record/orders.csv is what each day's order did, from that day's 5-minute prices. Lines are only ever added. Yahoo drops
those prices after about 60 days, so run this at least monthly.
record/trades.csv is worked out afresh from both on every run, by the fixed rules below. Nobody placed these trades.

The rules are the breakout rules of the Breakout swing trading plan (Qullamaggie's), version 2026-12-26:
https://claude.ai/artifact/66LPwT858FXdeJYciYkeop

  Lists    the top swing stocks and new breakouts. One trade per stock at a time.
           Episodic pivots are recorded but not scored: they should be bought on the day of the gap, before the site lists them.
  Buy      at 10:30 New York time, set a level 5 cents above the higher of the 9:30-10:00 high and the site's buy point.
           Bought when the price reaches it before 15:50, at up to 0.5% more. Already higher at 10:30: bought at that price.
  Stop     5 cents below the day's low as of 10:30.
  Skip     the day, if the stop is over 1 average daily range (ADR) below the highest price to pay, or that price is over 1 ADR above the site's buy point.
  Retry    every day, until the range is over 2 months old or the stock closes below its 50-day average.
           A newer listing of the stock replaces the older one. No orders on days that close early.
  Day 4    if the close is above the entry: sell half there, and move the stop to the entry. The day of the purchase is day 0.
  Sell     the rest at the first close below the 10-day simple average, from day 4.
"shares" is what the plan buys with $2,000. Half is rounded down to whole shares, but stocks too dear for the plan's minimum of
2 shares are scored as well, with an exact half. Fees and slippage are left out."""
import pathlib
import pandas as pd

from monitor import calc, data, settings as s, stocks

START = pd.Timestamp("2026-12-24")
FOLDER = data.ROOT / "record"
WIDER = pd.Timestamp("2027-01-04")                      # first session with the stocks outside the indexes on the site, added on 1 January
LISTS = {"gap": "Episodic pivot", "breakout": "Breakout", "swing": "Top 10"}
SCORED = ("breakout", "swing")                          # a stock on both counts as a breakout

RANGE_END, ORDER_TIME, LAST_BUY = "10:00", "10:30", "15:50"
OFFSET, CHASE = 0.05, 1.005
HALF_DAY, TRAIL, KEEP = 4, 10, 50                       # KEEP: the average that keeps an unfilled setup alive
RANGE_AGE = 42                                          # sessions in 2 months
RISK, LARGEST = 20, 400                                 # dollars: 1% and 20% of the account


def listed(px, info, day):
    """What the site shows at the close of this day."""
    now = {k: v.loc[:day] for k, v in px.items()}
    if day < WIDER:
        info = {t: i for t, i in info.items() if i["lists"]}
    df = stocks.measure({k: v[[t for t in info if t in v]] for k, v in now.items()}, now["Close"][s.BENCHMARK], info)
    swing, _ = stocks.swing_list(df)
    rows = [("swing", t, r.status, r.buy) for t, r in swing.iterrows()]
    for key, found in stocks.setup_lists(df[stocks.in_budget(df)]).items():
        if key in LISTS:       # one line for a new setup; the first day also takes those already on the page
            rows += [(key, r["t"], "New", r.get("level")) for r in found if r["ago"] == 0 or day == START]
    return [{"date": f"{day:%Y-%m-%d}", "list": k, "ticker": t, "status": st, "buy": b, "close": df["last"][t], "adr": df.adr[t], "scored": "yes" if k in SCORED else "no"} for k, t, st, b in rows]


def live_orders(signals, px):
    """Every session on which a scored stock has an order waiting, unless it is already held. Uses prices up to the day before."""
    C, H, days = px["Close"], px["High"], list(px["Close"].index)
    keep, adr = calc.average(C, "sma", KEEP), calc.adr(px)
    found = {}
    for r in sorted(signals[signals.list.isin(SCORED)].to_dict("records"), key=lambda r: (r["date"], r["list"] == "breakout")):
        t, at = r["ticker"], days.index(pd.Timestamp(r["date"]))
        if t not in C or pd.isna(C[t].iloc[at]):
            print(f"No prices for {t}, listed {r['date']}: follow this one by hand"); continue
        top = r["buy"] * rescale(C[t].iloc[at] / r["close"])
        same = [i for i in range(max(0, at - 60), at + 1) if abs(H[t].iloc[i] / top - 1) < .0005]
        since = same[-1] if same else at                   # the day the range's top was made
        for i in range(at + 1, len(days)):
            if i - since > RANGE_AGE or C[t].iloc[i - 1] < keep[t].iloc[i - 1]:
                for later in [k for k in found if k[1] == t and k[0] >= days[i]]:
                    del found[later]                       # an older listing doesn't outlive a newer one
                break
            found[days[i], t] = {"day": f"{days[i]:%Y-%m-%d}", "ticker": t, "list": r["list"], "listed": r["date"], "top": top, "adr": adr[t].iloc[i - 1]}
    return found


def rescale(fit):
    return 1 if abs(fit - 1) < .02 else fit                # prices are restated after a split


def order(bars, top, room):
    """What the day's order did, from 5-minute bars indexed by start time ("09:30"). `room` is the ADR in %."""
    if bars.index[-1] < "13:00":
        return {"result": "early close"}
    before, after = bars[bars.index < ORDER_TIME], bars[(bars.index >= ORDER_TIME) & (bars.index < LAST_BUY)]
    opening = before[before.index < RANGE_END]
    if opening.empty or after.empty:
        return {"result": "no trading by 10:30"}
    level, stop, now = max(opening.high.max(), top) + OFFSET, before.low.min() - OFFSET, after.open.iloc[0]
    most = now if now >= level else level * CHASE
    out = {"level": level, "stop": stop}
    if (1 - stop / most) * 100 > room:
        return {**out, "result": "stop too wide"}
    if most > top * (1 + room / 100):
        return {**out, "result": "too far above the range"}
    if now >= level:
        at, entry = after.index[0], now
    else:
        reached = after[(after.high >= level).cummax()]
        reached = reached[reached.low <= most]             # one that jumps past the highest price can still come back to it
        if reached.empty:
            return {**out, "result": "never filled"}
        at, first = reached.index[0], reached.open.iloc[0]
        jumped = first > most or at != after.index[after.high >= level][0]
        entry = min(first, most) if jumped else max(level, first)
    stopped = (bars.low[bars.index >= at] <= stop).any()   # in the bar of the purchase too: the low may have come second
    return {**out, "result": "stopped" if stopped else "bought", "time": at, "entry": entry,
            "shares": int(min(RISK / (most - stop), LARGEST / most) + 1e-9)}


def new_orders(live, done, px, get=data.download):
    """Work out the orders not in the record yet, from Yahoo's 5-minute bars, kept within the day's own high and low."""
    want = {k: v for k, v in live.items() if (v["day"], v["ticker"]) not in done}
    oldest = pd.Timestamp.now().normalize() - pd.Timedelta(days=58)                    # Yahoo refuses the whole request beyond 60 days
    late = [k for k in want if k[0] < oldest]
    if late:
        print(f"{len(late)} orders are too old for 5-minute prices and stay unknown")
    want = {k: v for k, v in want.items() if k[0] >= oldest}
    if not want:
        return []
    dates = [d for d, _ in want]
    raw = get(sorted({t for _, t in want}), start=min(dates), end=max(dates) + pd.Timedelta(days=1), interval="5m")
    raw = {k: v.tz_convert("America/New_York") for k, v in raw.items()}
    out = []
    for (day, t), v in sorted(want.items()):
        b = pd.DataFrame({k.lower(): raw[k][t] for k in ("Open", "High", "Low", "Close")}) if t in raw["Close"] else pd.DataFrame()
        if len(b):
            b = b[b.index.normalize().tz_localize(None) == day].dropna()
            b.index = b.index.strftime("%H:%M")
            b = b[(b.index >= "09:30") & (b.index < "16:00")]
            b = b.clip(px["Low"][t].get(day), px["High"][t].get(day))      # a stray print outside the day's range is no trade
        if b.empty:
            print(f"No 5-minute prices for {t} on {v['day']}. The next run tries again"); continue
        out.append({**v, **order(b, v["top"], v["adr"]), "close": b.close.iloc[-1]})
    return out


def follow(i, entry, stop, half, O, L, C, avg):
    """Daily bars after a purchase on day `i`. Returns the sales as (day, share of the position, price, reason)."""
    sales, left, why = [], 1.0, "Stop"
    for j in range(i + 1, len(C)):
        if pd.isna(O[j]) or pd.isna(C[j]):
            continue
        if L[j] <= stop:
            return sales + [(j, left, min(stop, O[j]), why)]
        if j - i >= HALF_DAY and C[j] < avg[j]:
            return sales + [(j, left, C[j], f"Closed below {TRAIL}-day average")]
        if j - i == HALF_DAY and C[j] > entry:
            sales, left, stop, why = [(j, half, C[j], "Half on day 4")], 1 - half, entry, "Stop at entry"
    return sales


def play(orders, px):
    """Follow every purchase in the orders. Returns the trades, and why the other orders came to nothing."""
    O, L, C = (px[k] for k in ("Open", "Low", "Close"))
    avg, bench, days = calc.average(C, "sma", TRAIL), s.BENCHMARK, list(C.index)
    sold, trades, missed = {}, [], {}
    for r in orders.sort_values("day", kind="stable").to_dict("records") if len(orders) else []:
        t, i = r["ticker"], days.index(pd.Timestamp(r["day"]))
        if t in sold and days.index(pd.Timestamp(r["listed"])) < sold[t]:
            continue                                       # held, or a listing from before the last trade ended
        if r["result"] not in ("bought", "stopped"):
            missed[r["result"]] = missed.get(r["result"], 0) + 1; continue
        if t not in C or pd.isna(C[t].iloc[i]):
            print(f"No prices for {t}, bought {r['day']}: follow this one by hand"); continue
        fit = rescale(C[t].iloc[i] / r["close"])
        entry, stop, n = r["entry"] * fit, r["stop"] * fit, int(r["shares"])
        sales = [(i, 1.0, stop, "Stop")] if r["result"] == "stopped" else \
            follow(i, entry, stop, n // 2 / n if n > 1 else .5, *(f[t].tolist() for f in (O, L, C, avg)))
        left = 0 if sales and not sales[-1][3].startswith("Half") else 1 - sum(x[1] for x in sales)
        end, last = (len(days) - 1, C[t].iloc[-1]) if left else (sales[-1][0], sales[-1][2])
        sold[t] = len(days) if left else end
        gain = (sum(x[1] * x[2] for x in sales) + left * last - entry) / entry * 100
        trades.append({"ticker": t, "list": LISTS[r["list"]], "listed": r["listed"], "bought": r["day"], "entry": entry, "stop": stop, "shares": n,
                       "state": "Closed" if not left else "Half sold" if sales else "Open", "sold": "" if left else f"{days[end]:%Y-%m-%d}", "exit": last,
                       "why": "; ".join(x[3] for x in sales), "gain %": gain, "R": gain / ((1 - stop / entry) * 100),
                       "SPY %": (C[bench].iloc[end] / C[bench].iloc[i - 1] - 1) * 100})
    return pd.DataFrame(trades), missed


def report(trades, missed, signals, last):
    print(f"\nRecord from {signals.date.min()} to {last:%Y-%m-%d}: {len(signals)} listings, {len(trades)} trades, {sum(missed.values())} orders without one {missed or ''}")
    if trades.empty:
        return
    done = trades[trades.state == "Closed"]
    for name, d in [("All closed", done), *(("Closed, " + LISTS[k], done[done.list == LISTS[k]]) for k in SCORED), ("Closed, 2 shares or more for $2,000", done[done.shares > 1]), ("Still held", trades[trades.state != "Closed"])]:
        if len(d):
            print(f"{name}: {len(d)}, {(d['gain %'] > 0).mean():.0%} up, average {d['gain %'].mean():+.2f}% ({d.R.mean():+.2f}R), SPY over the same days {d['SPY %'].mean():+.2f}%")
    print(trades.round(2).to_string(index=False))


def main():
    file = FOLDER / "signals.csv"
    old = pd.read_csv(file) if file.exists() else pd.DataFrame()
    info = data.members()
    needed = list(dict.fromkeys([*s.INDEXES, *s.VOLUME_OF.values(), s.BENCHMARK]))
    followed = [] if old.empty else list(old.ticker.unique())
    tickers = list(dict.fromkeys([*needed, *info, *followed]))
    raw = data.fill_gaps(data.download(tickers), needed)
    px = data.clean(raw, tickers, needed)
    gone = [t for t in followed if t not in px["Close"] and t in raw["Close"]]          # stopped trading: keep the prices there are
    if gone:
        px = {k: v.join(raw[k][gone].reindex(v.index)) if k in raw else v for k, v in px.items()}
    now, (_, closes) = pd.Timestamp.now(tz="America/New_York"), data.session()
    if px["Close"].index[-1].date() == now.date() and now < closes + pd.Timedelta(minutes=30):
        px = {k: v.iloc[:-1] for k, v in px.items()}           # today isn't over
    seen = START - pd.Timedelta(days=1) if old.empty else pd.Timestamp(old.date.max())
    new = [d for d in px["Close"].index if d > seen]
    rows = [r for d in new for r in listed(px, info, d)]
    signals = pd.concat([old, pd.DataFrame(rows)], ignore_index=True) if rows else old
    FOLDER.mkdir(exist_ok=True)
    signals.to_csv(file, index=False, float_format="%.4f")
    log = FOLDER / "orders.csv"
    orders = pd.read_csv(log) if log.exists() else pd.DataFrame()
    done = set() if orders.empty else set(zip(orders.day, orders.ticker))
    rows = new_orders(live_orders(signals, px), done, px)
    if rows:
        orders = pd.concat([orders, pd.DataFrame(rows)], ignore_index=True)
        orders.to_csv(log, index=False, float_format="%.4f")
    trades, missed = play(orders, px)
    trades.to_csv(FOLDER / "trades.csv", index=False, float_format="%.2f")
    print("Sessions added:", ", ".join(f"{d:%Y-%m-%d}" for d in new) or "none")
    report(trades, missed, signals, px["Close"].index[-1])


if __name__ == "__main__":
    main()
