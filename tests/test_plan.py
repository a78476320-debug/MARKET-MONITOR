import json, pathlib, shutil, subprocess, sys
import numpy as np, pandas as pd, pytest
sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent.parent))
import trainer, universe
from monitor import plan, settings as s, themes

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
