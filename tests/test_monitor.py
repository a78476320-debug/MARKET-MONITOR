import datetime as dt, json, pathlib, re, sys
import numpy as np, pandas as pd, pytest
sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent.parent))
import build
from monitor import calc, data, market, settings as s, stocks, writeup

DAYS = pd.bdate_range("2025-01-02", periods=300)


def frame(paths, spread=0.01, volume=1e6, days=DAYS):
    close = pd.DataFrame(paths, index=days, dtype=float)
    return {"Open": close.shift().fillna(close), "High": close * (1 + spread), "Low": close * (1 - spread), "Close": close,
            "Volume": close * 0 + volume, "Traded": close.notna()}


# ---------- averages, ratings, leading and lagging ----------

def test_averages_match_hand_calculation():
    c = pd.Series(range(1, 301), index=DAYS, dtype=float)
    a = calc.averages(c)
    assert a["50 SMA"].iloc[-1] == pytest.approx(np.mean(range(251, 301)))
    assert a["200 SMA"].iloc[-1] == pytest.approx(np.mean(range(101, 301)))
    e = 1.0
    for v in range(2, 301):
        e += (v - e) * 2 / 11
    assert a["10 EMA"].iloc[-1] == pytest.approx(e)
    assert a["200 SMA"].iloc[198:200].isna().tolist() == [True, False]


def test_rs_rating_orders_stocks_and_accepts_recent_listings():
    c = pd.DataFrame({"fast": np.linspace(10, 40, 300), "slow": np.linspace(10, 12, 300), "down": np.linspace(10, 5, 300)}, index=DAYS)
    c["new"] = np.where(np.arange(300) < 200, np.nan, np.linspace(1, 90, 300))
    r = calc.rs_rating(c)
    assert r["fast"] > r["slow"] > r["down"] and r.notna().all() and r.between(1, 99).all()


def test_leading_and_lagging():
    n = np.arange(300)
    bench = pd.Series(100 * 1.001 ** n, DAYS)
    c = pd.DataFrame({k: bench * (1 + np.interp(n, [236, 299], [0, v])) for k, v in {"up": .3, "flat": 0, "down": -.3}.items()}, DAYS)
    a = calc.against(c, bench)
    assert len(a) == s.COMPARE_DAYS + 1 and (a.iloc[0] == 0).all()                    # all level at the start
    assert a.iloc[-1].to_dict() == pytest.approx((calc.gain(c, 63) - calc.gain(bench, 63)).to_dict())
    many = pd.Series({**{f"s{i}": i for i in range(12)}, "new": np.nan})
    assert stocks.leaders(many) == {"leading": ["s11", "s10", "s9", "s8", "s7"], "lagging": ["s0", "s1", "s2", "s3", "s4"]}


def test_volume_share_grows_through_the_session():
    share = [calc.volume_share(x) for x in np.linspace(0, 1, 40)]
    assert share[0] == 0 and all(np.diff(share) > 0)
    assert 0.25 < calc.volume_share(0.5) < 0.35 and share[-1] < 0.8      # Yahoo's live count never gets to the full figure


# ---------- market environment ----------

def test_index_above_all_averages():
    up = pd.Series(np.linspace(100, 200, 300), DAYS)
    row = market.index_row("^GSPC", up)
    assert row["above"] == 4 and all(a["above"] and a["rising"] for a in row["avgs"])
    up.iloc[-1] = 150
    assert market.index_row("^GSPC", up)["above"] == 0


def test_distribution_days():
    d = DAYS[:60]
    c, v = pd.Series(100.0, d), pd.Series(1.0, d)
    def drop(i, vol):
        c.iloc[i:] = c.iloc[i - 1] * 0.99
        v.iloc[i] = vol
    drop(20, 2)      # too long ago
    drop(40, 2)      # counts
    drop(50, 0.5)    # lower volume, doesn't count
    drop(55, 2)      # counts
    assert market.distribution_days(c, v) == [d[40], d[55]]
    c.iloc[58:] = c.iloc[55] * 1.055   # 5% above the second one, about 3.4% above the first
    assert market.distribution_days(c, v) == [d[40]]


def rally(gain, bump=2.0):
    d = DAYS[:120]
    path = np.r_[np.full(80, 100.0), np.linspace(99, 88, 12), 88.5, 88.7, 88.9]
    path = np.r_[path, path[-1] * (1 + gain), np.full(24, path[-1] * (1 + gain))]
    c, v = pd.Series(path, d), pd.Series(1.0, d)
    v.iloc[95] = bump
    return c, v, d


def test_follow_through_day():
    c, v, d = rally(0.02)
    f = market.follow_through(c, c * .995, v)
    assert (f["state"], f["date"], f["day"], f["lost"]) == ("confirmed", d[95], 4, None)
    c.iloc[100:105], v.iloc[100] = c.iloc[99] * 1.02, 2.0                       # another strong day that then fails
    assert market.follow_through(c, c * .995, v)["date"] == d[95]              # doesn't replace one that holds
    c.iloc[110:] = 89.2      # back under the follow-through day's low, but above the rally low
    f = market.follow_through(c, c * .995, v)
    assert (f["date"], f["lost"]) == (d[95], d[110])     # and is still the one to name, as it held longest
    c.iloc[115:], v.iloc[115] = 91.0, 2.0     # a second one, which holds, counts instead
    f = market.follow_through(c, c * .995, v)
    assert (f["date"], f["lost"]) == (d[115], None)
    assert market.follow_through(*[(c, c, v) for c, v, _ in [rally(0.005)]][0])["state"] == "attempt"      # too small
    assert market.follow_through(*[(c, c, v) for c, v, _ in [rally(0.02, 1.0)]][0])["state"] == "attempt"  # no volume
    flat = pd.Series(100.0, d)
    assert market.follow_through(flat, flat, flat)["state"] == "none"


def test_breadth_ignores_stocks_too_new_to_judge():
    assert market.breadth(pd.DataFrame({"50 SMA": [3.0, -1.0, 2.0, np.nan]})) == pytest.approx(200 / 3)


def test_two_of_three_signs_make_a_bullish_market():
    three, two = {"above": 3}, {"above": 2}
    assert market.signs([three, two], 60.0) == [True, False, True]
    assert market.signs([two, three], 50.4) == [False, True, False]       # shown as 50%, which is not more than half
    assert market.signs([two, two], 50.5) == [False, False, True]


# ---------- buy points ----------

def test_base_high_is_the_buy_point():
    high = np.r_[np.linspace(50, 100, 60), np.linspace(95, 80, 10), np.linspace(80, 96, 10)]
    b = stocks.buy_point(high, high * .98, high * .99, adr=2)
    assert b == {"price": 100, "days": 20, "kind": "base", "broke": False}


def test_tight_range_takes_priority():
    high = np.r_[np.linspace(50, 100, 60), np.linspace(95, 85, 5), np.full(9, 86.0)]
    b = stocks.buy_point(high, high - 1.5, high - .5, adr=2)
    assert b["kind"] == "range" and b["price"] == 86 and b["days"] >= 8


def test_breakout_happens_once():
    high = np.r_[np.linspace(50, 100, 60), np.full(12, 99.0), 104, 106]
    low, close = high - 1.5, high - .5
    today = stocks.buy_point(high[:-1], low[:-1], close[:-1], adr=2)
    assert today["broke"] and today["price"] == 100   # the range reaches back to the old high
    tomorrow = stocks.buy_point(high, low, close, adr=2)
    assert not (tomorrow and tomorrow["broke"])


def test_new_high_without_a_base_has_no_buy_point():
    high = np.linspace(50, 100, 80)
    assert stocks.buy_point(high, high * .97, high * .99, adr=1) is None


# ---------- Qullamaggie setups ----------

LEADER = dict(traded=True, last=100.0, dollars=5e7, adr=4.0, rs=90, mom=90,
              **{"10 EMA": 6.0, "21 EMA": 8.0, "50 SMA": 12.0, "200 SMA": 30.0})


def find(close, high=None, low=None, start=None, volume=None, **row):
    """Setups of a leader with these prices. Unless told otherwise each day opens at the last close, on usual volume."""
    close = np.asarray(close, float)
    high, low = close * 1.01 if high is None else high, close * .99 if low is None else low
    start = np.r_[close[0], close[:-1]] if start is None else start
    row = pd.Series({**LEADER, "last": close[-1], **row}, dtype=object)
    return stocks.find_setups(row, high, low, close, start, np.ones(len(close)) if volume is None else volume)


def breakout(days, after=()):
    """Up to 100, a dip and recovery that take `days`, then a close at 104 on twice the usual volume."""
    dip = np.interp(np.arange(1, days), [0, days - 4, days], [99, 75, 99])      # recovers too fast to be a tight range
    close = np.r_[np.linspace(50, 100, 60), dip, 104, after]
    volume = np.ones(len(close))
    volume[60 + days - 1] = 2
    return close, volume


def test_breakout_from_a_base_of_up_to_two_months():
    for days in (14, 30, 42):
        close, volume = breakout(days)
        assert find(close, volume=volume) == {"breakout": {"ago": 0, "level": pytest.approx(101), "vol": 2}}
        assert find(close) == {}                              # no volume
        assert find(close, volume=volume, rs=60) == {}        # not a strong stock
        assert find(close, volume=volume, **{"50 SMA": -1.0}) == {}
        close, volume = breakout(days, after=[105, 103])
        assert find(close, volume=volume) == {"breakout": {"ago": 2, "level": pytest.approx(101), "vol": 2}}
        close, volume = breakout(days, after=[105, 100])      # fell back under it
        assert "breakout" not in find(close, volume=volume)
        close, volume = breakout(days, after=[105, 106, 107, 108, 109])
        assert "breakout" not in find(close, volume=volume)   # too long ago
    close, volume = breakout(48)                              # a base this long is no Qullamaggie setup
    assert find(close, volume=volume) == {}


def test_episodic_pivot():
    close = np.r_[np.full(80, 50.0), 56, 57]
    start = np.r_[np.full(80, 50.0), 55, 56]
    volume = np.r_[np.ones(80), 3, 1]
    assert find(close, start=start, volume=volume, rs=40)["gap"] == {"ago": 1, "gap": pytest.approx(10), "vol": 3}
    late = [np.r_[a, np.full(s.GAP_DAYS - 2, a[-1])] for a in (close, start, volume)]
    assert find(late[0], start=late[1], volume=late[2])["gap"]["ago"] == s.GAP_DAYS - 1
    late = [np.r_[a, a[-1]] for a in late]                    # too long ago
    assert "gap" not in find(late[0], start=late[1], volume=late[2])
    assert "gap" not in find(close, start=start, volume=np.ones(82))
    close[-1] = 54                                            # under the low of the gap day
    assert "gap" not in find(close, start=start, volume=volume)


def test_momentum_leader():
    close = np.linspace(80, 100, 80)
    high, low = close + 1, close - 1
    assert find(close, high, low, mom=98) == {"momentum": {}}
    assert find(close, high, low, mom=98, **{"50 SMA": -1.0}) == {}


@pytest.mark.parametrize("cheap", [{"last": 4.0}, {"dollars": 5e6}, {"traded": False}])
def test_no_setups_in_stocks_that_barely_trade(cheap):
    assert find(np.linspace(80, 100, 80), mom=99, **cheap) == {}


def test_setups_list_the_newest_first_then_the_strongest():
    df = pd.DataFrame({"rs": [80, 95, 90], "setups": [{"gap": {"ago": 0, "gap": 9.0}}, {"gap": {"ago": 2, "gap": 12.0}, "momentum": {}}, {"momentum": {}, "gap": {"ago": 0, "gap": 8.0}}]}, ["A", "B", "C"])
    lists = stocks.setup_lists(df)
    assert [r["t"] for r in lists["gap"]] == ["C", "A", "B"] and lists["gap"][1] == {"t": "A", "ago": 0, "gap": 9.0}
    assert lists["momentum"] == [{"t": "B"}, {"t": "C"}] and lists["breakout"] == []


# ---------- market leaders, and stocks near a breakout ----------

GOOD_STOCK = dict(LEADER, name="A", group="Tools", traded=True, day=1.0, volx=1.0, adr10=4.0, bars=300, rs=92.0, rs_was=90.0, g1=10.0, g3=40.0, g6=60.0, from_high=-5.0,
                  rising50=True, stacked=True, extended=3.0, m3=30.0, m1=5.0, line_high=False, setups={}, buy=102.0, buy_days=7, buy_kind="range", broke=False,
                  climb=50.0, rested=12, to_buy=2.0)


def many(**stocks_):
    """A table of good stocks that differ only in what is given here."""
    return pd.DataFrame([{**GOOD_STOCK, **changes} for changes in stocks_.values()], index=list(stocks_))


def test_market_leaders_are_the_strongest_stocks_of_the_strongest_industries():
    crowd = {f"{g}{i}": dict(group=g, rs=rs) for g, rs in {"Banks": 20, "Tools": 91, "Food": 40, "Steel": 60, "Toys": 30}.items() for i in range(3)}
    df = many(**crowd, TWO=dict(group="Pair", rs=99), BEST=dict(rs=97), WEAK=dict(rs=s.LEADER_RS - 1), FAR=dict(from_high=-s.LEADER_FROM_HIGH - 1), DOWN=dict(rising50=False), SLOW=dict(adr=2.0))
    groups = stocks.industries(df)
    assert list(groups["rank"].sort_values().index) == ["Tools", "Steel", "Food", "Toys", "Banks"] and "Pair" not in groups.index      # two stocks don't make an industry
    assert [r["t"] for r in stocks.market_leaders(df, groups)] == ["BEST", "Tools0", "Tools1", "Tools2"]


def test_near_breakout_wants_a_run_a_rest_and_a_buy_point_in_reach():
    df = many(OK=dict(to_buy=3.0), CLOSEST=dict(to_buy=0.4), SLOW=dict(climb=20.0), TIRED=dict(rested=50), FRESH=dict(rested=2), FAR=dict(to_buy=4.5), OUT=dict(to_buy=-1.0), NONE=dict(to_buy=np.nan), WEAK=dict(rs=60.0))
    assert [r["t"] for r in stocks.near_breakout(df)] == ["CLOSEST", "OK"]


def test_run_up_measures_from_the_low_before_the_high():
    high = np.r_[np.linspace(50, 40, 30), np.linspace(41, 80, 30), np.linspace(79, 70, 8)]
    gained, ago = stocks.run_up(high, high - 1)
    assert gained == pytest.approx((80 / 39 - 1) * 100) and ago == 8


# ---------- the write-ups ----------

TODAY = DAYS[-1].date()
REPORT = {"next": TODAY + dt.timedelta(days=60), "sure": True, "expect": .9, "dollars": True, "sales": 12.0,
          "past": [(TODAY - dt.timedelta(days=30 + 91 * i), False, 1.2 - i / 10, 1.0) for i in range(6)]}
PRICES = pd.Series(np.linspace(60, 100, 300), DAYS)


def write(report=REPORT, bullish=True, **changes):
    groups = pd.DataFrame({"rank": [2], "share": [.9]}, index=["Tools"])
    return writeup.note(pd.Series({**GOOD_STOCK, **changes}, dtype=object), does="Makes tools", report=report, groups=groups, bullish=bullish, today=TODAY, close=PRICES, volume=PRICES * 0 + 1e6)


def test_write_up_of_a_good_stock():
    n = write()
    assert (n["verdict"], n["now"], n["does"]) == ("Good to trade", "At buy point", "Makes tools")
    assert n["say"] == "A leader resting after a 50% run, right under its buy point and likely to break out within a week."
    assert n["trend"][:3] == [True, "Strong uptrend", "Up 10% in a month and 60% in 6 months. 5% below its 52-week high."]
    assert n["strength"][:3] == [True, "RS rating 92", "30 points ahead of SPY over 3 months. Its industry ranks 2nd of 1."] and "Its industry, Tools, ranks" in n["strength"][3]
    assert n["earnings"][:2] == [True, "Earnings up 50%"] and n["earnings"][2].startswith("20% above estimates. Sales up 12%. Next report ")
    assert "$1.20 a share, from $0.80 a year ago" in n["earnings"][3] and "beaten estimates" not in n["earnings"][3]       # only twice in a row
    assert "The stock barely moved on the report of " in n["earnings"][3]
    assert n["breakout"][:3] == [True, "Breakout likely within a week", "$102.00 is the top of a 7-day range, 2% above the price."]
    assert n["breakout"][3].endswith("Half of the strong stocks this close broke out within a week.")


@pytest.mark.parametrize("changes,verdict,why", [
    (dict(adr10=.3), "Skip", "takeover"),
    ({"50 SMA": -9.0}, "Skip", "9% below its 50 SMA"),
    (dict(rs=40.0, from_high=-50.0), "Skip", "a weak stock, still 50% below"),
    (dict(adr=2.0), "Skip", "moves only 2% a day"),
    (dict(extended=8.0), "Wait", "run far without a rest"),
    ({"21 EMA": -3.0}, "Wait", "slipped below its 21 EMA"),
    (dict(rising50=False), "Wait", "sideways"),
    (dict(stacked=False), "Wait", "only starting to turn"),
    (dict(m3=-3.0), "Wait", "behind SPY"),
    (dict(rs=75.0), "Wait", "RS rating is 75"),
    (dict(from_high=-30.0), "Wait", "30% below its 52-week high"),
    (dict(to_buy=np.nan, buy=np.nan), "Wait", "no resting place"),
    (dict(to_buy=12.0), "Wait", "far below its buy point"),
    (dict(broke=True, to_buy=-5.0), "Wait", "run too far"),
    (dict(broke=True, to_buy=-1.0, volx=2.0), "Good to trade", "breaking out after a 50% run."),
    (dict(broke=True, to_buy=-1.0, volx=1.0), "Wait", "on light volume"),
    (dict(climb=10.0), "Good to trade", "A leader in an uptrend, right under"),
])
def test_verdicts(changes, verdict, why):
    n = write(**changes)
    assert n["verdict"] == verdict and why.lower() in n["say"].lower()
    assert n["now"] == "" or verdict == "Good to trade"         # nothing points at a buy point that isn't one to buy


def test_a_bearish_market_or_a_near_report_means_wait():
    n = write(bullish=False)
    assert n["verdict"] == "Wait for the market" and "bearish" in n["say"] and "likely" not in n["say"]
    n = write(report={**REPORT, "next": TODAY + dt.timedelta(days=s.REPORT_DAYS)})
    assert n["verdict"] == "Wait" and "reports earnings" in n["say"] and n["earnings"][1].startswith("Reports ") and not n["earnings"][0]
    assert write(report={**REPORT, "next": TODAY + dt.timedelta(days=s.REPORT_DAYS + 1)})["verdict"] == "Good to trade"


def test_earnings_say_what_is_weak_or_missing():
    past = lambda now, was: [(TODAY - dt.timedelta(days=20), True, now, None), (TODAY - dt.timedelta(days=384), True, was, None)]
    say = lambda now, was: write(report={**REPORT, "past": past(now, was)})
    assert say(.5, 1.0)["earnings"][:2] == [False, "Earnings down 50%"] and say(.5, 1.0)["say"].endswith("The weak spot: earnings are down 50%.")
    assert say(-.5, -1.0)["earnings"][1] == "Losses shrinking" and say(-.5, -1.0)["say"].endswith("The weak spot: it is making a loss.")
    assert [say(*v)["earnings"][:2] for v in ((.2, -.1), (-.1, .2), (-2, -1), (1, 1), (1.02, 1), (12, 1), (.3, .01), (1, None))] == [
        [True, "Turned a profit"], [False, "Turned to a loss"], [False, "Losses growing"], [False, "Earnings flat"], [False, "Earnings up 2%"], [True, "Earnings up 12-fold"],
        [True, "Earnings up from near zero"], [True, "Making a profit"]]
    nothing = write(report=None)
    assert nothing["earnings"][:2] == [False, "Earnings not known"] and nothing["say"].endswith("Check when it reports earnings first.")


def test_a_gap_is_told_with_its_date():
    n = write(setups={"gap": {"ago": 3, "gap": 12.0, "vol": 4.0}}, rs=60.0)
    assert n["say"].startswith(f"It gapped up 12% on {writeup.date(DAYS[-4])}, on 4.0× its usual volume, and has held the gap.") and n["verdict"] == "Good to trade"


def test_a_stock_past_its_breakout():
    n = write(setups={"breakout": {"ago": 2, "level": 98.0, "vol": 1.8}}, to_buy=np.nan, buy=np.nan)
    assert n["breakout"][:2] == [True, f"Broke out {writeup.date(DAYS[-3])}"] and "went through $98.00 on 1.8× its usual volume, and is 2% above it" in n["breakout"][2]
    assert n["say"].startswith("A leader fresh out of its range after a 50% run.") and n["now"] == ""
    n = write(setups={"breakout": {"ago": 2, "level": 98.0, "vol": 1.8}})
    assert "run, and right under its next buy point." in n["say"] and n["now"] == "At buy point" and "The next buy point is $102.00" in n["breakout"][3]
    n = write(setups={"breakout": {"ago": 2, "level": 98.0, "vol": 1.8}}, broke=True, to_buy=-1.0, volx=.8)        # and through the next one, quietly
    assert n["verdict"] == "Good to trade" and n["say"] == "A leader fresh out of its range after a 50% run." and n["now"] == ""


def test_a_stock_listed_less_than_three_months_ago():
    late = {k: np.nan for k in ("m3", "m1", "rs_was", "g3", "g6", "50 SMA", "200 SMA")}
    n = write(**late, bars=40, stacked=False, rising50=False, setups={"gap": {"ago": 1, "gap": 12.0, "vol": 4.0}})
    assert n["verdict"] == "Wait" and n["say"].endswith("It has traded for less than 3 months, too short a time to judge it by.")
    assert n["trend"][:2] == [False, "New to the market"] and n["strength"][:2] == [False, "Too new to rate"]
    assert "nan" not in str(n) and n["trend"][3] == "Up 10% in a month. 5% below its highest price so far. It is above both of its averages."


def test_a_strong_uptrend_needs_a_real_gain():
    assert [write(g6=g)["trend"][1] for g in (60.0, 3.0, -11.0)] == ["Strong uptrend", "Uptrend", "Uptrend"]
    assert write(**{"200 SMA": np.nan, "g6": np.nan, "bars": 90})["trend"][2] == "Up 10% in a month and 40% in 3 months. 5% below its highest price so far."


def test_the_closer_to_the_buy_point_the_sooner():
    order = list(writeup.WITHIN.values())
    found = [writeup.timing(d) for d in (.1, .6, 1.1, 1.6, 2.0, 3.0, 6.0)]
    assert found[-1] is None and [order.index(name) for name, _ in found[:-1]] == sorted(order.index(name) for name, _ in found[:-1])
    assert all(50 <= chance <= 100 for _, chance in found[:-1])


def test_every_company_has_a_line_that_fits():
    said = data.companies()
    assert len(said) > 1500 and all(t == t.strip() and 5 < len(d) <= 70 and d[-1] not in ". " for t, d in said.items())


# ---------- the whole page, on made-up prices ----------

@pytest.fixture(scope="module")
def world():
    rng = np.random.default_rng(4)
    names = [f"S{i}" for i in range(60)]
    etfs = {f"{'XL' if i < 11 else 'E'}{i}": {"name": f"Sector {i}", "fund": ""} for i in range(20)}
    all_t = [*names, *etfs, *dict.fromkeys([*s.INDEXES, *s.VOLUME_OF.values()]), s.BENCHMARK]
    drift = {t: 0.0005 + (i % 6) * .0008 if t in names else .0004 for i, t in enumerate(all_t)}
    px = frame({t: 10 * np.exp(np.cumsum(rng.normal(drift[t], .015, 300))) for t in all_t}, spread=.02, volume=5e6)
    px["Volume"] = px["Volume"] * rng.uniform(.8, 1.2, px["Volume"].shape)
    px["Volume"]["^NDX"] = 0.0          # late, as it is on Yahoo on the day itself
    info = {t: {"name": t + " <b>&", "group": f"G{i % 8}", "lists": ["ndx", "sp500"]} for i, t in enumerate(names)}
    return px, info, etfs


@pytest.mark.parametrize("live", [False, True])
def test_page_builds(world, live, tmp_path, monkeypatch):
    px, info, etfs = world
    closes = pd.Timestamp("2026-12-24 13:00", tz="America/New_York")
    page, charted = build.assemble(px, info, etfs, live=live, volume_final=not live, share=.5 if live else 1, closes=closes,
                                   reports=lambda ts: {ts[0]: {**REPORT, "next": dt.date(2026, 1, 20)}}, does={"S1": "Makes <b>tools</b>"}, today=dt.date(2025, 12, 24))
    assert [i["name"] for i in page["market"]["indexes"]] == ["Nasdaq 100", "S&P 500"] and 0 < page["market"]["breadth"] <= 100
    done = slice(None, -1 if live else None)      # an unfinished day can't be a distribution day yet
    assert page["market"]["indexes"][0]["days"] == market.distribution_days(px["Close"]["^NDX"][done], px["Volume"]["^IXIC"][done]) != []
    assert len(page["main"]) == 11 and set(page["main"]) <= set(page["sectors"])
    sides = [t for g in page["leaders"].values() for side in g.values() for t in side]
    assert len(sides) == 10 and set(sides) == set(page["paths"]) and all(len(p) == s.COMPARE_DAYS + 1 for p in page["paths"].values())
    listed = {r["t"] for rows in page["setups"].values() for r in rows}
    assert listed and listed == set(page["minis"]) and list(page["setups"]) == ["leader", "near", "breakout", "gap", "momentum", "plan", "almost"]
    assert set(page["notes"]) == listed | set(page["leaders"]["stocks"]["leading"]) | set(page["leaders"]["stocks"]["lagging"])
    assert list(page["earnings"].values()) == [dt.date(2026, 1, 20)] and len(page["market"]["signs"]) == 3
    for rows in page["setups"].values():      # the ones to trade now come first
        assert [writeup.ORDER.index(page["notes"][r["t"]]["verdict"]) for r in rows] == sorted(writeup.ORDER.index(page["notes"][r["t"]]["verdict"]) for r in rows)
    assert all(n["does"] == ("Makes <b>tools</b>" if t == "S1" else info[t]["group"]) for t, n in page["notes"].items())      # a company without a line gets its industry
    monkeypatch.setattr(build, "SITE", tmp_path / "site")
    build.publish(page, charted, px)
    saved = json.loads((tmp_path / "site/data.json").read_text())
    assert len(saved["stocks"]["rows"][0]) == len(saved["stocks"]["cols"])
    # The first screen's figures are written into the page itself.
    now = json.loads(re.search(r"const NOW = (.*?)</script>", (tmp_path / "site/index.html").read_text()).group(1).rstrip("; \n"))
    assert now["built"] == saved["meta"]["built"] and now["live"] is live and now["closes"] == ("2026-12-24T18:00:00Z" if live else None)
    assert now["indexes"] == [[i["name"], i["day"]] for i in saved["market"]["indexes"]]
    assert all((tmp_path / "site" / f).stat().st_size for f in ("globe.bin", "type.json", "front.js", "app.js", "style.css"))
    t = charted[-1]
    bars = json.loads((tmp_path / f"site/charts/{(len(charted) - 1) // build.PER_FILE}.json").read_text())[t]
    close = np.cumsum(bars["c"]) / 100
    assert close == pytest.approx(px["Close"][t].to_numpy(), abs=.006)
    assert (close + np.array(bars["h"]) / 100) == pytest.approx(px["High"][t].to_numpy(), abs=.011)
    assert all(len(m) == 160 for m in saved["minis"].values())


def test_swing_list_obeys_its_own_rules(world):
    px, info, _ = world
    sub = {k: v[list(info)] for k, v in px.items()}
    df = stocks.measure(sub, px["Close"][s.BENCHMARK], info)
    picks, _ = stocks.swing_list(df)
    assert 0 < len(picks) <= s.TOP_SWING and picks.score.is_monotonic_decreasing and picks.score.between(0, 100).all()
    assert (picks.rs >= s.MIN_RS).all() and (picks["50 SMA"] > 0).all() and (picks["200 SMA"] > 0).all()
    assert (picks.dist <= s.MAX_TO_BUY).all() and (picks.from_high >= -s.MAX_FROM_HIGH).all()


def test_page_only_has_stocks_in_budget(world):
    px, info, etfs = world
    page, charted = build.assemble(px, info, etfs, live=False, volume_final=True, share=1)
    last = px["Close"].iloc[-1]
    budget = {t for t in info if s.MIN_PRICE <= last[t] <= s.MAX_PRICE}
    assert 0 < len(budget) < len(info)
    assert {r[0] for r in page["stocks"]["rows"]} == budget == set(charted) & set(info)
    listed = [r["t"] for rows in page["setups"].values() for r in rows]
    assert {*listed, *page["leaders"]["stocks"]["leading"], *page["leaders"]["stocks"]["lagging"]} <= budget
    assert (page["meta"]["stocks"], page["meta"]["shown"]) == (len(info), len(budget))
    df = stocks.measure({k: v[list(info)] for k, v in px.items()}, px["Close"][s.BENCHMARK], info)
    assert page["market"]["breadth"] == market.breadth(df)      # the market is still judged on every stock


def test_page_builds_with_a_stock_listed_two_months_ago(world):
    px, info, etfs = world
    px = {k: v.copy() for k, v in px.items()}
    for k in ("Open", "High", "Low", "Close"):          # it gapped up on heavy volume yesterday, which puts it on a list
        px[k].loc[DAYS[-2]:, "S1"] *= 1.2
    px["Volume"].loc[DAYS[-2], "S1"] *= 6
    for k in px:
        px[k]["S1"] = px[k]["S1"].where(np.arange(len(DAYS)) >= len(DAYS) - 45, False if k == "Traded" else np.nan)
    page, _ = build.assemble(px, info, etfs, live=False, volume_final=True, share=1)
    assert "S1" in {r["t"] for r in page["setups"]["gap"]} and page["notes"]["S1"]["verdict"] == "Wait"


def test_page_builds_when_no_stock_is_in_a_setup(world, monkeypatch):
    px, info, etfs = world
    for name in ("LEADER_RS", "BREAKOUT_MIN_RS", "MOMENTUM_TOP", "GAP_PCT"):
        monkeypatch.setattr(s, name, 101)
    page, _ = build.assemble(px, info, etfs, live=False, volume_final=True, share=1)
    assert not any(page["setups"].values()) and page["minis"] == {} and len(page["notes"]) == 2 * s.TOP_LEADERS


# ---------- downloads ----------

def fake_yahoo(limit):
    calls = []
    def fetch(tickers, **_):
        calls.append(list(tickers))
        ok = tickers if len(calls) > 1 else tickers[:limit]
        cols = pd.MultiIndex.from_product([data.FIELDS, tickers])
        out = pd.DataFrame(np.nan, DAYS[:5], cols)
        for t in ok:
            out.loc[:, (slice(None), t)] = 1.0
        return out
    return fetch, calls


def test_throttled_tickers_are_retried():
    fetch, calls = fake_yahoo(3)
    waits = []
    px = data.download(list("ABCDE"), fetch=fetch, sleep=waits.append)
    assert calls[1] == ["D", "E"] and len(waits) == 1
    assert sorted(px["Close"].columns) == list("ABCDE") and px["Close"].notna().all().all()


def test_a_few_dead_tickers_dont_hold_up_the_download():
    names = [f"T{i}" for i in range(200)]
    def fetch(tickers, **_):
        out = pd.DataFrame(1.0, DAYS[:5], pd.MultiIndex.from_product([data.FIELDS, tickers]))
        out.loc[:, (slice(None), [t for t in tickers if t == "T7"])] = np.nan
        return out
    waits = []
    px = data.download(names, fetch=fetch, sleep=waits.append)
    assert len(px["Close"].columns) == 199 and len(waits) == 1


# ---------- a day that Yahoo lost ----------

def lossy_yahoo(lost, days=DAYS[:30]):
    """Daily bars without one of the days, and the hourly bars they can be rebuilt from: seven a day, two thirds of the volume."""
    names = ["SPY", "A", "^GSPC"]
    px = frame({t: np.linspace(100, 129, 30) + i for i, t in enumerate(names)}, volume=1050, days=days)
    asked = []
    def hourly(tickers, start=None, end=None, **span):
        asked.append((list(tickers), span))
        some = [d for d in days if (start is None or d >= start) and (end is None or d < end)]
        at = pd.DatetimeIndex([d + pd.Timedelta(hours=9.5 + h) for d in some for h in range(7)], tz="America/New_York").tz_convert("UTC")
        close = pd.DataFrame({t: [px["Close"][t][d] - (6 - h) / 10 for d in some for h in range(7)] for t in tickers}, at)
        return {"Open": close - .05, "High": close + .2, "Low": close - .2, "Close": close, "Volume": close * 0 + 100}
    return px, {f: px[f].drop(index=lost) for f in data.FIELDS}, hourly, asked


def test_lost_day_is_rebuilt_from_hourly_bars():
    whole, px, hourly, _ = lossy_yahoo(DAYS[28])
    out = data.fill_gaps(px, ["SPY", "^GSPC"], get=hourly, previous={"SPY": 500.0, "^GSPC": 600.0}.get, today=DAYS[29])
    day = {f: out[f].loc[DAYS[28]] for f in data.FIELDS}
    assert out["Close"].index.equals(whole["Close"].index)
    assert day["Close"]["A"] == whole["Close"]["A"][DAYS[28]] and day["Open"]["A"] == pytest.approx(day["Close"]["A"] - .65)
    assert day["High"]["A"] == pytest.approx(day["Close"]["A"] + .2) and day["Low"]["A"] == pytest.approx(day["Close"]["A"] - .8)
    assert day["Volume"]["A"] == pytest.approx(1050)          # scaled up by what hourly bars missed on the days around it
    assert day["Close"][["SPY", "^GSPC"]].tolist() == [500, 600] and np.isnan(day["Volume"]["^GSPC"])
    pd.testing.assert_series_equal(out["Close"]["A"].drop(DAYS[28]), px["Close"]["A"], check_names=False, check_freq=False)


def test_official_close_is_only_for_the_day_before_the_last():
    whole, px, hourly, _ = lossy_yahoo(DAYS[26])
    out = data.fill_gaps(px, ["SPY"], get=hourly, previous=lambda t: 1 / 0, today=DAYS[29])
    assert out["Close"]["SPY"][DAYS[26]] == whole["Close"]["SPY"][DAYS[26]]


def test_nothing_lost_means_one_small_question_and_no_change():
    whole, _, hourly, asked = lossy_yahoo(DAYS[28])
    assert data.fill_gaps(whole, ["SPY"], get=hourly, today=DAYS[29]) is whole
    assert [t for t, _ in asked] == [["SPY"]]


def test_clean_ignores_days_the_market_was_closed():
    px = frame({"SPY": np.linspace(1, 2, 300), "^VIX": 15.0, "A": 5.0})
    holiday = DAYS[250]
    for f in data.FIELDS:
        px[f].loc[holiday, ["SPY", "A"]] = np.nan
    out = data.clean(px, ["SPY", "^VIX", "A"], ["SPY"])
    assert holiday not in out["Close"].index and out["Traded"].all().all()


def test_clean_refuses_partial_data():
    px = frame({"SPY": np.linspace(1, 2, 300), "A": np.nan, "B": np.nan})
    with pytest.raises(RuntimeError, match="Only 1 of 3"):
        data.clean(px, ["SPY", "A", "B"], ["SPY"])


def test_members_table():
    rows = "".join(f"<tr><td>T.{i}</td><td>Name {i}</td><td>Energy</td><td>Oil</td></tr>" for i in range(100))
    html = f"<table><tr><th>Symbol</th><th>Security</th><th>GICS Sector</th><th>GICS Sub-Industry</th></tr>{rows}</table>"
    assert data.parse_members(html)["T-3"] == {"name": "Name 3", "sector": "Energy", "group": "Oil"}


# ---------- earnings, trading hours, and failed updates ----------

NOON = pd.Timestamp("2026-12-28 12:00", tz="America/New_York")


def yahoo_stock(rows, **info):
    """A stock as the library gives it. `rows` are (days from now, hour, profit a share, expected)."""
    at = pd.DatetimeIndex([(NOON.normalize() + pd.Timedelta(days=d, hours=h)) for d, h, _, _ in rows])
    table = pd.DataFrame({"EPS Estimate": [r[3] for r in rows], "Reported EPS": [r[2] for r in rows]}, at, dtype=float)
    return type("T", (), {"info": info, "get_earnings_dates": lambda self, limit: table if len(rows) else None})()


def test_report_reads_past_and_next_earnings(monkeypatch):
    stock = yahoo_stock([(120, 16, np.nan, 1.3), (30, 16, np.nan, 1.1), (-60, 16, 1.0, .9), (-150, 8, .8, np.nan)], revenueGrowth=.25, isEarningsDateEstimate=False, financialCurrency="CAD")
    monkeypatch.setattr(data.yf, "Ticker", lambda t: stock)
    r = data.report("A", NOON.date())
    day = lambda n: (NOON + pd.Timedelta(days=n)).date()
    assert (r["next"], r["sure"], r["expect"], r["dollars"], r["sales"]) == (day(30), True, 1.1, False, 25)
    assert r["past"] == [(day(-60), True, 1.0, .9), (day(-150), False, .8, None)]


def test_report_falls_back_on_the_date_in_the_profile(monkeypatch):
    soon = NOON + pd.Timedelta(days=9)
    monkeypatch.setattr(data.yf, "Ticker", lambda t: yahoo_stock([], earningsTimestampStart=soon.timestamp()))
    r = data.report("A", NOON.date())
    assert (r["next"], r["sure"], r["sales"], r["past"]) == (soon.date(), False, None, [])
    monkeypatch.setattr(data.yf, "Ticker", lambda t: yahoo_stock([]))
    assert data.report("A", NOON.date()) == {}

    class Refused:
        info = property(lambda self: 1 / 0)
        get_earnings_dates = lambda self, limit: 1 / 0
    monkeypatch.setattr(data.yf, "Ticker", lambda t: Refused())
    assert data.report("A", NOON.date()) == {}


def test_reports_ask_twice_and_give_up_politely():
    asked = []
    def ask(t, today):
        asked.append(t)
        return {"next": today} if t == "A" or asked.count("B") == 2 and t == "B" else {}
    assert sorted(data.reports(list("ABCDEFG"), today=TODAY, ask=ask)) == ["A", "B"]
    assert asked.count("A") == 1 and all(asked.count(t) == 2 for t in "BCDEFG")      # a miss gets a second chance
    asked.clear()
    assert data.reports([f"X{i}" for i in range(40)], ask=ask) == {} and len(asked) == 5       # Yahoo is refusing everything
    assert data.reports([], ask=ask) == {}


def test_session_knows_half_days(monkeypatch):
    now = pd.Timestamp("2026-12-24 11:00", tz="America/New_York")
    hours = {"start": pd.Timestamp("2026-12-24 09:30", tz="America/New_York"), "end": pd.Timestamp("2026-12-24 13:00", tz="America/New_York")}
    fake = type("T", (), {"get_history_metadata": lambda self: {"currentTradingPeriod": {"regular": hours}}})
    monkeypatch.setattr(data.yf, "Ticker", lambda t: fake())
    assert data.session(now)[1].hour == 13
    hours["start"] = hours["end"] = pd.Timestamp("2026-12-28 09:30", tz="America/New_York")   # Yahoo already shows the next session
    assert data.session(now)[1].hour == 16


@pytest.mark.parametrize("args,fails", [(["--intraday"], False), ([], True)])
def test_failed_download(monkeypatch, tmp_path, args, fails):
    now = pd.Timestamp.now(tz="America/New_York")
    monkeypatch.setattr(sys, "argv", ["build.py", *args])
    monkeypatch.setenv("GITHUB_OUTPUT", str(tmp_path / "out"))
    monkeypatch.setattr(build.data, "session", lambda n: (now - pd.Timedelta(hours=2), now + pd.Timedelta(hours=2)))
    monkeypatch.setattr(build.data, "members", lambda: (_ for _ in ()).throw(RuntimeError("no data")))
    if fails:
        with pytest.raises(RuntimeError):
            build.main()
    else:
        build.main()
    assert not (tmp_path / "out").exists()      # nothing is published either way


def test_a_split_yahoo_forgot_is_adjusted_but_a_crash_is_not():
    days = pd.bdate_range("2026-11-02", periods=20)
    made = lambda v: pd.DataFrame({"SPLIT": [80.0] * 11 + [v] * 9, "CRASH": [80.0] * 11 + [20.0] * 9, "FINE": 50.0}, index=days)
    px = {k: made(20.0) for k in ("Open", "High", "Low", "Close")} | {"Volume": made(20.0)}
    asked = []
    out = data.fix_splits(px, lambda t: asked.append(t) or ({days[10]: 4.0} if t == "SPLIT" else {}))
    assert sorted(asked) == ["CRASH", "SPLIT"]
    assert (out["Close"]["SPLIT"] == 20).all() and out["Volume"]["SPLIT"].iloc[0] == 320 and out["Close"]["CRASH"].iloc[0] == 80
