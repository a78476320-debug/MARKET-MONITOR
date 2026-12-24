"""Keeps score of the stocks Market Portal lists:   python track.py

record/signals.csv is the record: what the site's rules listed at each close. Lines are only ever added.
Sessions since the last run are worked out with the same code as the site, using prices up to that day only.
record/trades.csv is worked out afresh from it on every run, by the fixed rules below. Nobody placed these trades.

  Lists    the top swing stocks, and new breakouts and episodic pivots. One trade per stock at a time.
  Buy      a swing stock below its buy point: the next day, if it trades through the buy point, at that price or the open if higher.
           a swing stock breaking out, a breakout or a pivot: at the next open.
           Never more than 1 average daily range (ADR) above the buy point.
  Stop     1 ADR below the entry. If the stop is hit on the day of entry, it counts, even if the low may have come first.
  Sell     at the open after the first close below the 10 EMA.
Fees and slippage are left out."""
import pathlib
import pandas as pd

from monitor import calc, data, settings as s, stocks

START = pd.Timestamp("2026-12-24")
FOLDER = data.ROOT / "record"
LISTS = {"gap": "Episodic pivot", "breakout": "Breakout", "swing": "Top 10"}     # a stock on several counts under the first


def listed(px, info, day):
    """What the site shows at the close of this day."""
    now = {k: v.loc[:day] for k, v in px.items()}
    df = stocks.measure({k: v[[t for t in info if t in v]] for k, v in now.items()}, now["Close"][s.BENCHMARK], info)
    swing, _ = stocks.swing_list(df)
    rows = [("swing", t, r.status, r.buy) for t, r in swing.iterrows()]
    for key, found in stocks.setup_lists(df).items():
        if key in LISTS:       # one line for a new setup; the first day also takes those already on the page
            rows += [(key, r["t"], "New", r.get("level")) for r in found if r["ago"] == 0 or day == START]
    return [{"date": f"{day:%Y-%m-%d}", "list": k, "ticker": t, "status": st, "buy": b, "close": df["last"][t], "adr": df.adr[t]} for k, t, st, b in rows]


def play(signals, px):
    """Follow every signal. Returns the trades, and how many orders were never filled."""
    O, H, L, C = (px[k] for k in ("Open", "High", "Low", "Close"))
    ema, bench, days = calc.average(C, "ema", 10), s.BENCHMARK, list(C.index)
    free, trades, unfilled = {}, [], 0
    order = {k: i for i, k in enumerate(LISTS)}
    for r in sorted(signals.to_dict("records"), key=lambda r: (r["date"], order[r["list"]])):
        t, at = r["ticker"], days.index(pd.Timestamp(r["date"]))
        if at + 1 >= len(days) or at + 1 < free.get(t, 0):
            continue                                           # no session since, or already in this stock
        if t not in C or pd.isna(C[t].iloc[at]):
            print(f"No prices for {t}, listed {r['date']}: follow this one by hand"); continue
        fit = C[t].iloc[at] / r["close"]                       # prices are restated after a split
        if abs(fit - 1) < .02:
            fit = 1
        i, buy, room = at + 1, r["buy"] * fit, r["adr"] / 100
        first = O[t].iloc[i]
        waits = r["status"] in ("At buy point", "Setting up")
        price = max(first, buy) if waits else first
        if pd.isna(first) or waits and H[t].iloc[i] < buy or buy == buy and price > buy * (1 + room):
            unfilled += 1; continue
        stop, out, sold, why = price * (1 - room), None, None, ""
        for j in range(i, len(days)):
            if pd.isna(O[t].iloc[j]):
                continue
            if j > i and C[t].iloc[j - 1] < ema[t].iloc[j - 1]:
                out, sold, why = j, O[t].iloc[j], "Closed below 10 EMA"; break
            if L[t].iloc[j] <= stop:
                out, sold, why = j, stop if j == i else min(stop, O[t].iloc[j]), "Stop"; break
        free[t] = len(days) if out is None else out + 1
        end = len(days) - 1 if out is None else out
        worth = sold if out is not None else C[t].iloc[-1]
        gain = (worth / price - 1) * 100
        trades.append({"ticker": t, "list": LISTS[r["list"]], "listed": r["date"], "bought": f"{days[i]:%Y-%m-%d}", "entry": price, "stop": stop,
                       "state": "Open" if out is None else "Closed", "sold": "" if out is None else f"{days[out]:%Y-%m-%d}", "exit": worth, "why": why,
                       "gain %": gain, "R": gain / r["adr"], "SPY %": (C[bench].iloc[end] / C[bench].iloc[i - 1] - 1) * 100})
    return pd.DataFrame(trades), unfilled


def report(trades, unfilled, signals, last):
    print(f"\nRecord from {signals.date.min()} to {last:%Y-%m-%d}: {len(signals)} listings, {len(trades)} trades, {unfilled} orders never filled")
    if trades.empty:
        return
    done = trades[trades.state == "Closed"]
    for name, d in [("All closed", done), *(("Closed, " + k, done[done.list == k]) for k in LISTS.values()), ("Open", trades[trades.state == "Open"])]:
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
    trades, unfilled = play(signals, px)
    FOLDER.mkdir(exist_ok=True)
    signals.to_csv(file, index=False, float_format="%.4f")
    trades.to_csv(FOLDER / "trades.csv", index=False, float_format="%.2f")
    print("Sessions added:", ", ".join(f"{d:%Y-%m-%d}" for d in new) or "none")
    report(trades, unfilled, signals, px["Close"].index[-1])


if __name__ == "__main__":
    main()
