import pandas as pd, pytest
import track

def intraday(then=(), opening=(100, 101, 99, 100), last="15:55"):
    """5-minute bars: `opening` until 10:30, then the bars in `then`, the last of which repeats until the close."""
    times = pd.date_range("2026-01-01 09:30", f"2026-01-01 {last}", freq="5min").strftime("%H:%M")
    rows = [opening] * 12 + list(then)
    rows += [rows[-1]] * (len(times) - len(rows))
    return pd.DataFrame(rows[:len(times)], index=times, columns=["open", "high", "low", "close"], dtype=float)

UP = (100, 102, 100, 102)
LEVEL, STOP = 101.05, 98.95                                 # from the opening above, if the buy point is lower

def did(bars, top=100.5, room=5):
    o = track.order(bars, top, room); return o["result"], o.get("entry")

def test_level_and_stop():
    o = track.order(intraday([UP]), 100.5, 5); assert (o["level"], o["stop"], o["time"]) == (LEVEL, STOP, "10:30")
    assert did(intraday([UP])) == ("bought", LEVEL)
    assert did(intraday([UP]), top=101.5) == ("bought", 101.55)                        # the buy point is the higher one
    assert did(intraday([(100, 101, 100, 100)])) == ("never filled", None)

def test_already_higher_at_half_past_ten():
    assert did(intraday([(103, 104, 102, 103)])) == ("bought", 103)
    assert did(intraday([(105, 106, 104, 105)])) == ("stop too wide", None)            # 5.8% below that price

def test_the_stop_is_measured_from_the_highest_price():
    most = LEVEL * 1.005; width = (1 - STOP / most) * 100
    assert did(intraday([UP]), room=width - .01)[0] == "stop too wide" and did(intraday([UP]), room=width + .01)[0] == "bought"

def test_too_far_above_the_range_skips_the_day():
    calm = (52, 52.2, 51.9, 52)                                                        # the plan's example: $50 and 5% make $52.50
    assert did(intraday([(52, 52.5, 52, 52.4)], calm), top=50)[0] == "too far above the range"      # 52.25 + 0.5% is 52.51
    assert did(intraday([(52, 52.5, 52, 52.4)], calm), top=50.02) == ("bought", 52.25)
    assert did(intraday([(52.5, 52.6, 52.4, 52.5)], calm), top=50) == ("bought", 52.5)              # already higher at 10:30: that price counts
    assert did(intraday([(52.51, 52.6, 52.4, 52.5)], calm), top=50)[0] == "too far above the range"

def test_a_jump_past_the_highest_price_waits_for_it_to_come_back():
    quiet, jump = (100, 100.5, 100, 100), (103, 104, 102.5, 103)
    assert did(intraday([quiet, jump])) == ("never filled", None)
    assert did(intraday([quiet, jump, (103, 103, 101, 101)])) == ("bought", pytest.approx(LEVEL * 1.005))

def test_the_stop_is_fixed_at_half_past_ten():
    assert did(intraday([(100, 100, 98, 100), UP]))[0] == "bought"                     # a lower low before the purchase changes nothing
    assert did(intraday([UP, (100, 100, 98, 98)]))[0] == "stopped"
    assert did(intraday([(100, 102, 98, 102), UP]))[0] == "stopped"                    # same bar: counts as stopped

def test_no_purchase_in_the_last_ten_minutes_or_on_short_days():
    b = intraday(); b.loc["15:50":] = (100, 105, 100, 105); assert did(b)[0] == "never filled"
    assert did(intraday([UP], last="12:55"))[0] == "early close"

def test_the_worked_example_of_the_plan():
    o = track.order(intraday([(50, 50.6, 49.5, 50.5)], (50, 50.40, 49, 50)), 50, 5)
    assert (o["level"], o["stop"], o["entry"], o["shares"]) == pytest.approx((50.45, 48.95, 50.45, 7))

def test_shares():
    assert track.order(intraday([UP]), 100.5, 5)["shares"] == 3                        # $400 / 101.56; by risk it would be 7
    assert track.order(intraday([UP]) * 5, 502, 5)["shares"] == 0
    dear = lambda price: track.order(intraday([(price,) * 4], (198, 198.5, 197, 198)), 198, 5)["shares"]
    assert (dear(200), dear(200.01)) == (2, 1)                                         # the plan's ceiling: two shares within $400

# ---------- from the purchase on ----------

def prices(rows, before=30, at=99):
    rows = [(at,) * 4] * before + list(rows); days = pd.bdate_range("2026-01-01", periods=len(rows))
    return {k: pd.DataFrame({"X": [float(r[i]) for r in rows], "SPY": 100.0}, index=days) for i, k in enumerate(("Open", "High", "Low", "Close"))}

def held(later, before=99, day0=102, shares=4, **o):
    """Bought at 101 with a stop at 99 the day after a listing. `later`: daily open, high, low, close from day 1."""
    px = prices([(99,) * 4, (100, day0, 99, day0), *later], at=before); d = px["Close"].index
    one = {"day": f"{d[31]:%Y-%m-%d}", "ticker": "X", "list": "swing", "listed": f"{d[30]:%Y-%m-%d}", "result": "bought", "entry": 101.0, "stop": 99.0, "shares": shares, "close": day0, **o}
    return px, one

def run(later, **k):
    px, one = held(later, **k); return track.play(pd.DataFrame([one]), px)[0]

RISE = [(103, 104, 102, 103)] * 3 + [(105, 106, 104, 106)]

def test_half_on_day_4_then_the_entry_is_the_stop():
    t = run(RISE); assert t.state[0] == "Half sold" and t["gain %"][0] == pytest.approx(5 / 1.01)
    t = run(RISE + [(104, 104, 100, 103)]); assert (t.state[0], t.exit[0], t.why[0]) == ("Closed", 101, "Half on day 4; Stop at entry")
    assert t.R[0] == pytest.approx(1.25)                                               # half of 5 points, on a risk of 2
    assert run(RISE[:3]).state[0] == "Open"

def test_half_is_rounded_down():
    sold = lambda n: run(RISE + [(104, 104, 100, 103)], shares=n).R[0] / 2.5
    assert sold(7) == pytest.approx(3 / 7) and sold(1) == sold(0) == pytest.approx(.5)

def test_down_on_day_4_sells_nothing_and_keeps_the_stop():
    flat = [(100.5, 100.9, 100, 100.8)] * 4
    t = run(flat + RISE[-1:]); assert t.state[0] == "Open" and t.why[0] == ""
    t = run(flat + [(100, 100, 98, 100)]); assert (t.exit[0], t.why[0], t.R[0]) == (99, "Stop", pytest.approx(-1))

def test_stops():
    assert run([(90, 91, 89, 90)]).exit[0] == 90                                       # a gap through it sells at the open
    t = run([], result="stopped"); assert t.R[0] == pytest.approx(-1) and t.sold[0] == t.bought[0]

def test_the_average_counts_from_day_4():
    weak = [(100, 100, 99.5, 99.6)] * 4                                                # below the 10-day average from day 1
    assert run(weak[:3], before=110).state[0] == "Open"
    t = run(weak, before=110); assert (t.exit[0], t.why[0]) == (99.6, "Closed below 10-day average")
    t = run(RISE + [(104, 104, 101.5, 101.5)], before=110); assert t.state[0] == "Closed" and t["gain %"][0] == pytest.approx((.5 * 5 + .5 * .5) / 1.01)

def test_a_split_after_the_purchase():
    t = run([], entry=202.0, stop=198.0, close=204.0); assert (t.entry[0], t.stop[0]) == (101, 99)

def test_one_trade_at_a_time():
    px, one = held([(90, 91, 89, 90)] + [(100, 102, 99, 102)] * 3); d = [f"{x:%Y-%m-%d}" for x in px["Close"].index]
    again = lambda day, listed: {**one, "day": d[day], "listed": d[listed]}
    trades = lambda *o: len(track.play(pd.DataFrame([one, *o]), px)[0])
    assert trades(again(32, 31)) == 1 and trades(again(33, 31)) == 1                   # held, then a listing from before the sale
    assert trades(again(33, 32)) == 2
    t, m = track.play(pd.DataFrame([{**one, "result": "never filled"}]), px); assert t.empty and m == {"never filled": 1}
    assert track.play(pd.DataFrame(), px)[0].empty

# ---------- what the site listed ----------

def test_only_what_the_site_showed_is_listed(monkeypatch):
    asked = []
    def measure(px, bench, info):
        asked.append(sorted(info)); return pd.DataFrame({"last": [50.0, 500.0], "adr": 4.0, "setups": [{"breakout": {"ago": 0, "level": 49}}] * 2, "rs": 90}, index=["IN", "DEAR"])
    monkeypatch.setattr(track.stocks, "measure", measure); monkeypatch.setattr(track.stocks, "swing_list", lambda df: (df.iloc[:0], 0))
    info = {"IN": {"lists": ["sp500"]}, "DEAR": {"lists": ["ndx"]}, "EXTRA": {"lists": []}}
    days = pd.to_datetime(["2026-12-31", "2027-01-04"]); px = {"Close": pd.DataFrame({t: 50.0 for t in [*info, "SPY"]}, index=days)}
    assert [[r["ticker"] for r in track.listed(px, info, d)] for d in days] == [["IN"], ["IN"]]        # too dear for the page
    assert asked == [["DEAR", "IN"], ["DEAR", "EXTRA", "IN"]]                          # the wider universe came on 1 January

# ---------- which orders are live ----------

def live(rows, listings, **k):
    px = prices(rows, **k); d = px["Close"].index
    signals = pd.DataFrame([{"date": f"{d[i]:%Y-%m-%d}", "list": l, "ticker": "X", "buy": b, "close": px["Close"]["X"].iloc[i]} for i, l, b in listings])
    return {d.get_loc(day): v for (day, _), v in track.live_orders(signals, px).items()}

def test_retries_until_the_50_day_average():
    flat = [(100, 101, 99, 100)] * 5
    assert list(live(flat, [(60, "swing", 101)], before=60)) == [61, 62, 63, 64]
    assert list(live(flat[:2] + [(95, 95, 95, 95)] + flat[3:], [(60, "swing", 101)], before=60)) == [61, 62]       # that close ends it
    assert live(flat, [(60, "gap", 101)], before=60) == {}

def test_retries_until_the_range_is_two_months_old():
    rows = [(100, 105, 99, 100)] + [(100, 101, 99, 100)] * 60
    assert max(live(rows, [(80, "swing", 105)], before=60)) == 60 + 42
    assert live(rows, [(110, "swing", 105)], before=60) == {}                          # already older when it was listed

def test_a_newer_listing_takes_over():
    flat = [(100, 101, 99, 100)] * 6; o = live(flat, [(60, "swing", 101), (62, "swing", 102), (62, "breakout", 103)], before=60)
    assert [v["top"] for v in o.values()] == [101, 101, 103, 103, 103][:len(o)] and o[63]["list"] == "breakout"

def test_orders_come_from_five_minute_prices_once():
    day = pd.bdate_range(end=pd.Timestamp.now().normalize(), periods=2)[0]; asked = []
    stamps = pd.date_range(day + pd.Timedelta(hours=9, minutes=30), periods=78, freq="5min", tz="America/New_York").tz_convert("UTC")
    b = intraday([UP])
    def get(tickers, **span):
        asked.append(tickers); return {k: pd.DataFrame({"X": b[k.lower()].to_numpy()}, index=stamps) for k in ("Open", "High", "Low", "Close")}
    row = lambda t, d=day: {"day": f"{d:%Y-%m-%d}", "ticker": t, "list": "swing", "listed": "", "top": 100.5, "adr": 5.0}
    old = day - pd.Timedelta(days=90)
    wait = {(day, "X"): row("X"), (day, "GONE"): row("GONE"), (old, "X"): row("X", old)}
    daily = lambda high: {"High": pd.DataFrame({"X": [high], "GONE": 1.0}, index=[day]), "Low": pd.DataFrame({"X": [99.0], "GONE": 1.0}, index=[day])}
    out = track.new_orders(wait, set(), daily(102.0), get); assert [(o["ticker"], o["result"], o["close"]) for o in out] == [("X", "bought", 102)]
    assert track.new_orders(wait, {(row("X")["day"], "X"), (row("X")["day"], "GONE")}, daily(102.0), get) == [] and asked == [["GONE", "X"]]
    assert track.new_orders(wait, set(), daily(101.0), get)[0]["result"] == "never filled"           # 5-minute highs the day never saw don't fill it
