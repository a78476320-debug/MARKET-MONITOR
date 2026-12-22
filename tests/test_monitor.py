import datetime as dt, json, sys, pathlib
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
    assert [calc.state(v) for v in (1, 0, -1, np.nan)] == ["Leading", "Leading", "Lagging", None]
    n = np.arange(300)
    bench = pd.Series(100 * 1.001 ** n, DAYS)
    c = pd.DataFrame({k: bench * (1 + np.interp(n, [236, 299], [0, v])) for k, v in {"up": .3, "flat": 0, "down": -.3}.items()}, DAYS)
    a = calc.against(c, bench)
    assert len(a) == s.COMPARE_DAYS + 1 and (a.iloc[0] == 0).all()                    # all level at the start
    assert a.iloc[-1].to_dict() == pytest.approx((calc.gain(c, 63) - calc.gain(bench, 63)).to_dict())
    assert calc.strength(c, bench).index.tolist() == ["up", "flat", "down"]
    many = pd.Series({**{f"s{i}": i for i in range(12)}, "new": np.nan})
    assert stocks.leaders(many) == {"leading": ["s11", "s10", "s9", "s8", "s7"], "lagging": ["s0", "s1", "s2", "s3", "s4"]}


def test_volume_share_runs_from_zero_to_one():
    assert calc.volume_share(0) == 0 and calc.volume_share(1) == 1 and 0.4 < calc.volume_share(0.5) < 0.6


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
    c.iloc[110:] = 89.2      # back under the follow-through day's low, but above the rally low
    assert market.follow_through(c, c * .995, v)["lost"] == d[110]
    assert market.follow_through(*[(c, c, v) for c, v, _ in [rally(0.005)]][0])["state"] == "attempt"      # too small
    assert market.follow_through(*[(c, c, v) for c, v, _ in [rally(0.02, 1.0)]][0])["state"] == "attempt"  # no volume
    flat = pd.Series(100.0, d)
    assert market.follow_through(flat, flat, flat)["state"] == "none"


def test_breadth_counts():
    c = pd.DataFrame({"a": np.linspace(10, 20, 300), "b": np.linspace(20, 10, 300)}, DAYS)
    b = market.stock_breadth(c)
    assert b.iloc[-1].to_dict() == {"50 SMA": 50, "200 SMA": 50} and len(b) == s.HISTORY_DAYS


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


# ---------- the whole page, on made-up prices ----------

@pytest.fixture(scope="module")
def world():
    rng = np.random.default_rng(4)
    names = [f"S{i}" for i in range(60)]
    etfs = {f"{'XL' if i < 11 else 'E'}{i}": {"name": f"Sector {i}", "fund": ""} for i in range(20)}
    all_t = [*names, *etfs, *s.INDEXES, s.BENCHMARK]
    drift = {t: 0.0005 + (i % 6) * .0008 if t in names else .0004 for i, t in enumerate(all_t)}
    px = frame({t: 50 * np.exp(np.cumsum(rng.normal(drift[t], .015, 300))) for t in all_t}, spread=.02)
    info = {t: {"name": t + " <b>&", "group": f"G{i % 8}", "lists": ["ndx", "sp500"]} for i, t in enumerate(names)}
    return px, info, etfs


@pytest.mark.parametrize("live", [False, True])
def test_page_builds(world, live, tmp_path, monkeypatch):
    px, info, etfs = world
    page, charted = build.assemble(px, info, etfs, live=live, volume_final=not live, share=.5 if live else 1,
                                   earnings=lambda ts: {ts[0]: "2026-01-20"})
    assert len(page["lists"]["ndx"]) == len(page["lists"]["sp500"]) == 15
    assert len(page["market"]["indexes"]) == 5 and len(page["main"]) == 11 and set(page["main"]) <= set(page["against"]["paths"])
    assert page["market"]["selling"][0]["through"] == px["Close"].index[-2 if live else -1]
    sides = [t for g in page["leaders"].values() for side in g.values() for t in side]
    assert len(sides) == 20 and set(sides) <= set(page["against"]["paths"])
    assert {r["t"] for r in page["lists"]["swing"]} | set(page["lists"]["ndx"]) <= set(page["minis"])
    monkeypatch.setattr(build, "SITE", tmp_path / "site")
    build.publish(page, charted, px)
    saved = json.loads((tmp_path / "site/data.json").read_text())
    assert len(saved["stocks"]["rows"][0]) == len(saved["stocks"]["cols"])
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
    assert data.earnings(["A", "B"]) == {"A": soon.isoformat()}
    asked.clear()
    assert data.earnings([f"X{i}" for i in range(40)]) == {} and len(asked) == 5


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
