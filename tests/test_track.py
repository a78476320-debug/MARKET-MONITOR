import pandas as pd, pytest
import track

def run(bars, status="At buy point", buy=100, listed_as="swing", close=99, adr=5.0, extra=()):
    """`bars`: open, high, low, close from the day after the listing. Before it, 30 flat days at 99."""
    rows = [(99, 99, 99, 99)] * 30 + list(bars); days = pd.bdate_range("2026-12-24", periods=len(bars) + 1)
    days = pd.bdate_range(end="2026-12-23", periods=29).append(days)
    px = {k: pd.DataFrame({"X": [r[i] for r in rows], "SPY": 100.0}, index=days) for i, k in enumerate(("Open", "High", "Low", "Close"))}
    one = {"date": "2026-12-24", "list": listed_as, "ticker": "X", "status": status, "buy": buy, "close": close, "adr": adr}
    return track.play(pd.DataFrame([one, *({**one, **e} for e in extra)]), px)

def test_waits_for_the_buy_point():
    t, missed = run([(98, 99.5, 97, 99)]); assert t.empty and missed == 1
    t, _ = run([(99, 103, 98, 102)]); assert t.entry[0] == 100 and t.state[0] == "Open" and t["gain %"][0] == pytest.approx(2)

def test_gap_over_the_buy_point_fills_at_the_open_but_never_far_above():
    assert run([(103, 104, 102, 104)])[0].entry[0] == 103
    assert run([(106, 108, 105, 107)])[1] == 1

def test_stop_and_a_gap_through_it():
    t, _ = run([(99, 103, 98, 102), (101, 101, 94, 96)]); assert t.exit[0] == 95 and t.R[0] == pytest.approx(-1)
    t, _ = run([(99, 103, 98, 102), (90, 91, 89, 90)]); assert t.exit[0] == 90
    assert run([(99, 103, 94, 102)])[0].state[0] == "Closed"          # unclear which came first: counts as stopped

def test_sells_at_the_open_after_a_close_below_the_average():
    t, _ = run([(99, 103, 98, 102), (102, 102, 97, 97), (98, 99, 97, 98)]); assert (t.exit[0], t.why[0]) == (98, "Closed below 10 EMA")

def test_breakouts_and_pivots_buy_the_open():
    assert run([(101, 104, 100, 103)], "New", 100, "breakout")[0].entry[0] == 101
    assert run([(101, 104, 100, 103)], "New", float("nan"), "gap")[0].entry[0] == 101

def test_one_trade_per_stock_and_splits():
    t, _ = run([(101, 104, 100, 103)] * 2, "New", 100, "breakout", extra=[{"list": "swing"}, {"date": "2026-12-25"}]); assert len(t) == 1 and t.list[0] == "Breakout"
    t, _ = run([(99, 103, 98, 102)], buy=200, close=198); assert t.entry[0] == 100
    assert run([])[0].empty
