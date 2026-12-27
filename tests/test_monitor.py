import datetime as dt, json, pathlib, re, sys
import numpy as np, pandas as pd, pytest
sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent.parent))
import build
from monitor import calc, data, market, settings as s, stocks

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
        assert find(close, volume=volume) == {"breakout": {"ago": 0, "level": pytest.approx(101)}}
        assert find(close) == {}                              # no volume
        assert find(close, volume=volume, rs=60) == {}        # not a strong stock
        assert find(close, volume=volume, **{"50 SMA": -1.0}) == {}
        close, volume = breakout(days, after=[105, 103])
        assert find(close, volume=volume) == {"breakout": {"ago": 2, "level": pytest.approx(101)}}
        close, volume = breakout(days, after=[105, 100])      # fell back under it
        assert "breakout" not in find(close, volume=volume)
        close, volume = breakout(days, after=[105, 106, 107])
        assert "breakout" not in find(close, volume=volume)   # too long ago
    close, volume = breakout(48)                              # a base this long is no Qullamaggie setup
    assert find(close, volume=volume) == {}


def test_episodic_pivot():
    close = np.r_[np.full(80, 50.0), 56, 57]
    start = np.r_[np.full(80, 50.0), 55, 56]
    volume = np.r_[np.ones(80), 3, 1]
    assert find(close, start=start, volume=volume, rs=40)["gap"] == {"ago": 1, "gap": pytest.approx(10)}
    assert "gap" not in find(close, start=start, volume=np.ones(82))
    close[-1] = 54                                            # under the low of the gap day
    assert "gap" not in find(close, start=start, volume=volume)


def test_momentum_and_inside_day():
    close = np.linspace(80, 100, 80)
    high, low = close + 1, close - 1
    assert find(close, high, low, mom=98) == {"momentum": {}}
    assert find(close, high, low, mom=98, **{"50 SMA": -1.0}) == {}
    h, l = high.copy(), low.copy()
    h[-1], l[-1] = h[-2] - .1, l[-2] + .1
    assert find(close, h, l) == {"inside": {}}
    assert find(close, h, l, rs=70) == find(close, h, l, **{"21 EMA": -1.0}) == {}
    l[-1] = l[-2] - .1                                        # went lower than yesterday
    assert find(close, h, l) == {}


@pytest.mark.parametrize("cheap", [{"last": 4.0}, {"dollars": 5e6}, {"traded": False}])
def test_no_setups_in_stocks_that_barely_trade(cheap):
    assert find(np.linspace(80, 100, 80), mom=99, **cheap) == {}


def test_setups_list_the_newest_first_then_the_strongest():
    df = pd.DataFrame({"rs": [80, 95, 90], "setups": [{"gap": {"ago": 0, "gap": 9.0}}, {"gap": {"ago": 2, "gap": 12.0}, "inside": {}}, {"inside": {}, "gap": {"ago": 0, "gap": 8.0}}]}, ["A", "B", "C"])
    lists = stocks.setup_lists(df)
    assert [r["t"] for r in lists["gap"]] == ["C", "A", "B"] and lists["gap"][1] == {"t": "A", "ago": 0, "gap": 9.0}
    assert lists["inside"] == [{"t": "B"}, {"t": "C"}] and lists["breakout"] == []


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
                                   earnings=lambda ts: {ts[0]: "2026-01-20"})
    assert [i["name"] for i in page["market"]["indexes"]] == ["Nasdaq 100", "S&P 500"] and 0 < page["market"]["breadth"] <= 100
    done = slice(None, -1 if live else None)      # an unfinished day can't be a distribution day yet
    assert page["market"]["indexes"][0]["days"] == market.distribution_days(px["Close"]["^NDX"][done], px["Volume"]["^IXIC"][done]) != []
    assert len(page["main"]) == 11 and set(page["main"]) <= set(page["sectors"])
    sides = [t for g in page["leaders"].values() for side in g.values() for t in side]
    assert len(sides) == 20 and set(sides) == set(page["paths"]) and all(len(p) == s.COMPARE_DAYS + 1 for p in page["paths"].values())
    listed = {r["t"] for r in page["swing"]} | {r["t"] for rows in page["setups"].values() for r in rows}
    assert listed and listed == set(page["minis"]) and list(page["setups"]) == ["breakout", "gap", "momentum", "inside"]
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
    listed = [r["t"] for rows in (page["swing"], *page["setups"].values()) for r in rows]
    assert {*listed, *page["leaders"]["stocks"]["leading"], *page["leaders"]["stocks"]["lagging"]} <= budget
    assert (page["meta"]["stocks"], page["meta"]["shown"]) == (len(info), len(budget))
    df = stocks.measure({k: v[list(info)] for k, v in px.items()}, px["Close"][s.BENCHMARK], info)
    assert page["market"]["breadth"] == market.breadth(df)      # the market is still judged on every stock


def test_page_builds_when_no_stock_makes_the_swing_list(world, monkeypatch):
    px, info, etfs = world
    monkeypatch.setattr(s, "MIN_RS", 100)
    page, _ = build.assemble(px, info, etfs, live=False, volume_final=True, share=1)
    assert page["swing"] == [] and page["meta"]["passed"] == 0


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

def test_earnings_takes_the_next_date_and_gives_up_politely(monkeypatch):
    today = pd.Timestamp.now(tz="America/New_York").date()
    soon, later, past = (today + dt.timedelta(days=n) for n in (5, 95, -3))
    asked = []
    def ticker(t):
        asked.append(t)
        return type("T", (), {"calendar": {"Earnings Date": [past, later, soon]} if t == "A" else {}})()
    monkeypatch.setattr(data.yf, "Ticker", ticker)
    assert data.earnings(["A", "B"]) == {"A": soon.isoformat()} and asked == ["A", "B", "B"]      # a miss gets a second chance
    asked.clear()
    assert data.earnings([f"X{i}" for i in range(40)]) == {} and len(asked) == 5


def test_an_earnings_date_refused_at_first_is_asked_for_again(monkeypatch):
    soon, asked = pd.Timestamp.now(tz="America/New_York").date() + dt.timedelta(days=9), []
    def ticker(t):
        asked.append(t)
        if asked == ["A"]:
            raise RuntimeError("HTTP Error 401: Invalid Crumb")
        return type("T", (), {"calendar": {"Earnings Date": [soon]}})()
    monkeypatch.setattr(data.yf, "Ticker", ticker)
    assert data.earnings(["A", "B"]) == {"A": soon.isoformat(), "B": soon.isoformat()}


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
