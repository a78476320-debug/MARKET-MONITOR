import json, pathlib, shutil, subprocess, sys
import numpy as np, pandas as pd, pytest
sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent.parent))
import practice, trainer, universe
from monitor import patterns, plan, settings as s, themes

ROOT = pathlib.Path(__file__).resolve().parent.parent


# ---------- my plan ----------

def setup(rest=12, wide=0.01, low_step=0.05, top=50.0, last=None):
    """A stock that ran from 30 to `top`, then rested `rest` days under it with slowly rising lows."""
    dates = pd.bdate_range(end="2026-12-30", periods=200)
    n = 200 - rest
    close = np.r_[np.full(n - 30, 30.0), np.linspace(30, top * .99, 30), np.full(rest, top * .97) + low_step * np.arange(rest)]
    high, low = close * 1.002, close * .98
    high[n - 1] = top
    high[n:], low[n:] = close[n:] * (1 + wide), close[n:] * (1 - wide)
    if last:
        close[-1], high[-1] = last, max(high[-1], last)
    return high, low, close, dates


def run(mom=99, adr=4.0, **k):
    r = plan.check(*setup(**k), adr, mom)
    return r, {name for name, ok, _ in r["rules"] if not ok}


def test_a_textbook_setup_passes_every_rule():
    r, missed = run()
    assert not missed and r["missed"] == 0
    assert (r["top"], r["days"], r["short"]) == (50.0, 12, False) and r["skip"] == pytest.approx(52.0)


@pytest.mark.parametrize("changes,name", [
    ({"mom": 97}, "Strong"), ({"rest": 4}, "Rested"), ({"low_step": -0.03}, "Higher lows"), ({"wide": 0.03}, "Tightening"), ({"top": 133.0}, "Right price")])
def test_each_rule_can_fail_alone(changes, name):
    if name == "Right price":
        high, low, close, dates = setup()
        r = plan.check(high * 2.66, low * 2.66, close * 2.66, dates, 4.0, 99)
        assert {n for n, ok, _ in r["rules"] if not ok} == {name}
    else:
        assert run(**changes)[1] == {name}


def test_a_short_base_counts_from_its_highest_day():
    assert run(rest=6)[0]["short"] and run(rest=6)[0]["days"] == 6
    high, low, close, dates = setup(rest=7)
    high[-2] = 50.05                               # a little new high two days ago starts the count again
    r = plan.check(high, low, close, dates, 4.0, 99)
    assert r["days"] == 1 and not dict((n, ok) for n, ok, _ in r["rules"])["Rested"]
    high, low, close, dates = setup(rest=15)
    high[-2] = 50.05                               # but not in a range that has lasted 2 weeks
    assert plan.check(high, low, close, dates, 4.0, 99)["days"] == 15


def test_a_stock_too_new_to_check_is_left_out():
    high, low, close, dates = (a[-50:] for a in setup())
    assert plan.check(high, low, close, dates, 4.0, 99) is None


# ---------- the 10:30 order, in the browser ----------

@pytest.mark.skipif(not shutil.which("node"), reason="needs Node")
def test_order_matches_the_worked_example_of_the_plan():
    cases = [dict(top=50, adr=5, high=50.40, low=49, account=2000), dict(top=50, adr=5, high=50.40, low=49, now=51, account=2000), dict(top=50, adr=3, high=50.40, low=49, account=2000),
             dict(top=50, adr=5, high=50.40, low=49, account=600), dict(top=50, adr=5, high=53, low=52, account=2000), dict(top=50, adr=5, high=49, low=49.5), dict(top=50, adr=5, high=50.4, low=49)]
    script = f"const f=require({json.dumps(str(ROOT / 'web' / 'order.js'))});console.log(JSON.stringify({json.dumps(cases)}.map(f)))"
    plain, above, wide, small, far, wrong, no_cash = json.loads(subprocess.run(["node", "-e", script], capture_output=True, text=True, check=True).stdout)
    assert (plain["level"], plain["limit"], plain["stop"], plain["risk"], plain["shares"], plain["skip"]) == (50.45, 50.70, 48.95, 1.75, 7, [])
    assert above["limit"] == 51 and above["already"] and not plain["already"]
    assert "stop" in wide["skip"][0] and "2 shares" in small["skip"][0] and "range top" in far["skip"][0]
    assert wrong is None and no_cash["shares"] is None


# ---------- the trainer's trades ----------

def bars(*rows):
    return [np.array(c, dtype=float) for c in zip(*rows)]


def test_a_trade_follows_the_exits_of_the_plan():
    calm = (49, 49.5, 48.5, 49)
    out = (50, 51, 49.5, 50.8)                      # breaks 50.05 on bar 1; the stop is 4% below, 48.05
    up = [(51, 52, 50.5, 51.5), (51.5, 53, 51, 52.5), (52.5, 54, 52, 53.5), (53.5, 55, 53, 54.05)]
    o, h, l, c = bars(calm, out, *up, (54, 54, 52, 52.05))
    t = trainer.trade(o, h, l, c, np.array([0, 0, 0, 0, 0, 53, 53.]), 0, 50.0, 4.0)
    risk = 50.05 * .04
    assert (t["end"], t["on"], t["sale"], t["at"]) == ("trail", 1, 5, 6)
    assert t["r"] == pytest.approx((4 / 3 + 2 / 3 * 2) / risk - trainer.COST / .04)
    o, h, l, c = bars(calm, (50, 51, 48, 50.8), *up)         # touched both on the first day, so it counts as a loss
    t = trainer.trade(o, h, l, c, np.zeros(6), 0, 50.0, 4.0)
    assert t["end"] == "stop" and t["at"] == 1 and t["r"] == pytest.approx(-1 - trainer.COST / .04)
    o, h, l, c = bars(calm, (53, 54, 52, 53), *up)
    assert trainer.trade(o, h, l, c, np.zeros(6), 0, 50.0, 4.0)["end"] == "gap"
    o, h, l, c = bars(*[calm] * 15)
    assert trainer.trade(o, h, l, c, np.zeros(15), 0, 50.0, 4.0)["end"] == "none"


def test_cases_on_the_site_are_whole_and_stop_before_the_answer():
    about = json.loads((ROOT / "web/trainer/about.json").read_text())
    cases = [c for i in range(-(-about["cases"] // about["per_file"])) for c in json.loads((ROOT / f"web/trainer/{i}.json").read_text())]
    assert len(cases) == about["cases"]
    for c in cases:
        assert len({len(c[k]) for k in "ohlcv"}) == 1 and c["now"] == trainer.BEFORE - 1 < len(c["c"]) - 1
        assert max(c["h"][:c["now"] + 1][-43:]) <= c["top"] * 100 * (1 + s.PLAN_EDGE * c["adr"] / 100) + 1
        assert ("r" in c) == (c["end"] in ("stop", "even", "trail")) and c["at"] > c["now"]
        assert sum(not ok for _, ok, _ in c["rules"]) <= 1


# ---------- themes, and stocks outside the indexes ----------

def test_themes_are_ranked_by_their_middle_stock():
    days = pd.bdate_range("2026-01-01", periods=100)
    bench = pd.Series(100.0, days)
    end = {"a1": 130, "a2": 120, "a3": 110, "a4": 900, "b1": 90, "b2": 95, "b3": 80, "b4": 85, "c1": 500}
    close = pd.DataFrame({t: np.linspace(100, v, 100) for t, v in end.items()}, days)
    df = pd.DataFrame({"m1": close.iloc[-1] - close.iloc[-22], "m3": close.iloc[-1] - close.iloc[-64], "50 SMA": close.iloc[-1] - close.iloc[-50:].mean(), "from_high": 0.0})
    r = themes.rank(df, close, bench, {"Down": ["b1", "b2", "b3", "b4"], "Up": ["a1", "a2", "a3", "a4", "gone"], "Thin": ["c1"]})
    assert [x["name"] for x in r] == ["Up", "Down"]
    assert r[0]["n"] == 4 and r[0]["m3"] == pytest.approx((df.m3["a1"] + df.m3["a2"]) / 2) and r[0]["stocks"][0][0] == "a4"
    assert r[0]["above"] == 100 and r[1]["above"] == 0


def test_theme_lists_are_clean():
    for name, tickers in themes.load().items():
        assert len(tickers) >= s.THEME_MIN_STOCKS and all(t.replace("-", "").isalpha() and t.isupper() for t in tickers), name


def test_only_ordinary_stocks_are_kept():
    head = "Nasdaq Traded|Symbol|Security Name|ETF|Test Issue\n"
    rows = ["Y|NTSK|Netskope, Inc. - Class A Common Stock|N|N", "Y|AXS|Axis Capital Holdings Limited Common Stock|N|N", "Y|TSM|Taiwan Semiconductor Manufacturing Company Ltd. American Depositary Shares|N|N", "Y|QQQ|Invesco QQQ|Y|N",
            "Y|ABCW|Abc Corp. - Warrant|N|N", "Y|XYZU|Xyz Acquisition Corp - Units|N|N", "Y|ZZT|Test|N|Y", "Y|BAC$K|Bank Preferred|N|N", "N|OLD|Old Inc. Common Stock|N|N"]
    assert universe.parse_listed(head + "\n".join(rows)) == {"NTSK": "Netskope, Inc.", "AXS": "Axis Capital Holdings Limited", "TSM": "Taiwan Semiconductor Manufacturing Company Ltd."}


def test_busy_enough():
    days = pd.bdate_range("2026-01-01", periods=30)
    px = {"Close": pd.DataFrame({"ok": 20.0, "cheap": 3.0, "dear": 400.0, "theme": 400.0, "quiet": 20.0}, days), "Volume": pd.DataFrame({"ok": 1e6, "cheap": 1e7, "dear": 1e6, "theme": 1e6, "quiet": 1e5}, days)}
    assert universe.busy_enough(px, {"theme"}) == ["ok", "theme"]


# ---------- shapes, home runs and mornings ----------

def zigzag(*points):
    """Daily highs and lows along straight lines between (day, price) points."""
    mid = np.interp(np.arange(points[-1][0] + 1), *zip(*points))
    return mid * 1.005, mid * .995


def test_vcp_needs_shrinking_pullbacks_and_quiet_volume():
    high, low = zigzag((0, 100), (5, 85), (10, 98), (14, 90), (18, 97), (20, 94), (22, 96))
    quiet = np.r_[np.full(18, 100.), np.full(5, 40.)]
    v = patterns.vcp(high, low, quiet, 0, 2.0)
    assert len(v["depths"]) == 3 and v["depths"] == sorted(v["depths"], reverse=True)
    assert v["legs"][0][0] == 22 and v["legs"][0][2] == 17          # bars back from the last one
    assert patterns.vcp(high, low, quiet[::-1], 0, 2.0) is None     # volume rose
    grows = zigzag((0, 100), (5, 92), (10, 99), (16, 84), (22, 96))
    assert patterns.vcp(*grows, quiet, 0, 2.0) is None


def test_wedge_needs_lines_that_close_in():
    high, low = zigzag((0, 100), (4, 86), (8, 97.5), (12, 89), (16, 95), (19, 91.5), (21, 93))
    w = patterns.wedge(high, low, 0, 3.0)
    assert w and w["up"][1] > w["up"][3] > w["low"][3] > w["low"][1]
    box = zigzag((0, 100), (4, 90), (8, 100), (12, 90), (16, 100), (19, 90), (21, 95))
    assert patterns.wedge(*box, 0, 3.0) is None


def test_order_of_a_morning_is_the_order_of_the_plan():
    q = practice.order(50, 5, 50.40, 49, 50)
    assert (q["level"], q["limit"], q["stop"], q["skip"]) == (50.45, 50.70, 48.95, [])
    assert practice.order(50, 5, 50.40, 49, 51)["limit"] == 51
    assert practice.order(50, 3, 50.40, 49, 50)["skip"] == ["wide"] and "far" in practice.order(50, 5, 53, 52, 52)["skip"]


def test_fill_after_half_past_ten():
    n = practice.FULL
    flat = lambda: [np.full(n, 50.0), np.full(n, 50.1), np.full(n, 49.9), np.full(n, 50.0)]
    q = practice.order(50, 5, 50.40, 49, 50)
    assert practice.fill(*flat(), 50, q) is None
    o, h, l, c = flat()
    h[5] = 51                                                        # before 10:30 doesn't count
    assert practice.fill(o, h, l, c, 50, q) is None
    h[20] = 50.6
    assert practice.fill(o, h, l, c, 50, q) == (20, 50.45)
    o, h, l, c = flat()
    o[20:], h[20:], l[20:], c[20:] = 52, 52.1, 51.9, 52              # jumps over the limit, then comes back
    assert practice.fill(o, h, l, c, 50, q) is None
    l[30] = 50.5
    assert practice.fill(o, h, l, c, 50, q) == (30, 50.70)
    assert practice.fill(*flat(), 51, practice.order(50, 5, 50.40, 49, 51)) == (12, 51)


def test_home_runs_on_the_site():
    home = json.loads((ROOT / "web/trainer/home.json").read_text())
    quiz = [c for i in range(24) for c in json.loads((ROOT / f"web/trainer/{i}.json").read_text())]
    key = lambda c: (c["t"], c["from"])
    asked = set(map(key, quiz))
    for c in home["runs"]:
        assert c["r"] >= trainer.HOME_RUN and c["twin"]["end"] == "stop" and c["now"] > c["days"] >= s.PLAN_REST[0]
        assert ("n" in c) == (key(c) in asked) and ("n" not in c or key(quiz[c["n"]]) == key(c))
        assert key(c["twin"]) not in asked                           # it would give the answer away
    assert len({key(c["twin"]) for c in home["runs"]}) == len(home["runs"])


@pytest.mark.skipif(not shutil.which("node"), reason="needs Node")
def test_mornings_agree_with_the_order_calculator():
    mornings = json.loads((ROOT / "web/entries.json").read_text())
    ask = [{k: m[k] for k in ("top", "adr", "high", "low", "now")} for m in mornings]
    script = f"const f=require({json.dumps(str(ROOT / 'web' / 'order.js'))});console.log(JSON.stringify({json.dumps(ask)}.map(f)))"
    got = json.loads(subprocess.run(["node", "-e", script], capture_output=True, text=True, check=True).stdout)
    for m, q in zip(mornings, got):
        assert (q["level"], q["limit"], q["stop"], bool(q["skip"])) == (m["level"], m["limit"], m["stop"], bool(m["skip"])), m["t"]
        assert max(m["five"][1][78:84]) / 100 == m["high"] and min(m["five"][2][78:90]) / 100 == m["low"]
