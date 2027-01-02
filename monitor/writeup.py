"""The write-up of one stock: its trend, its strength, its earnings, how soon it may break out, and whether it is one to trade now.

All of it comes from prices and Yahoo's earnings figures, so it is as fresh as the page. It doesn't read the news.
Each part is [is it in the stock's favour, a few words, the main facts, all of them]: the lists show the main facts, the chart card all of them."""
import numpy as np
import pandas as pd

from . import settings as s

# How many in 100 strong stocks closed above their buy point within so many trading days, by how far below it they were, in ADRs.
# Measured on 160,434 closes of 1,414 stocks from March 2022 to October 2026, all with an RS rating of 80 or more, above their 50 SMA and
# with $10 million traded a day. Nothing else moved these by more than about 3: not the market, the trend, the length of the rest or volume.
WITHIN = {3: "3 days", 5: "a week", 10: "2 weeks", 15: "3 weeks", 21: "a month", 40: "2 months"}
BROKE_OUT = {0: (65, 72, 80, 84, 86, 91), .1: (63, 71, 79, 83, 86, 90), .25: (55, 65, 75, 79, 82, 88), .5: (43, 54, 67, 73, 77, 84), .75: (32, 44, 59, 67, 72, 80),
             1: (24, 36, 53, 61, 67, 77), 1.25: (18, 29, 46, 55, 61, 72), 1.5: (13, 23, 40, 49, 57, 68), 2: (7, 14, 30, 39, 47, 61), 2.5: (4, 9, 22, 32, 40, 55),
             3: (3, 6, 17, 26, 34, 50), 4: (1, 3, 9, 16, 23, 40), 5: (0, 1, 4, 10, 17, 33), 6: (0, 0, 1, 3, 8, 23)}
# Strong stocks at a high, without a buy point: 54% had rested and broken out within 3 weeks (88,922 closes).

ORDER = GOOD, MARKET, WAIT, SKIP = "Good to trade", "Wait for the market", "Wait", "Skip"


# ---------- wording ----------

def date(d):
    return f"{d.day} {d:%b}"


def pct(v):
    """The size of a move, 12% or 1.9%. The words around it say which way."""
    return f"{abs(v):.0f}%" if abs(v) >= 2.95 else f"{abs(v):.1f}%".replace(".0%", "%")


def by(v):
    """How far above or below something: 1.2%, or just."""
    return "just" if abs(v) < 0.05 else pct(v)


def join(words):
    return " and ".join([", ".join(words[:-1]), words[-1]]) if len(words) > 1 else "".join(words)


def averages(labels):
    """The 10 EMA, 21 EMA and 50 SMA -> "10 and 21 EMA and 50 SMA"."""
    kinds = {}
    for n, kind in map(str.split, labels):
        kinds.setdefault(kind, []).append(n)
    return " and ".join(f"{join(n)} {kind}" for kind, n in kinds.items())


def a(n):
    """The article before a number: a 7-day range, an 8-day range, an 85% run."""
    return "an" if str(n)[0] == "8" or str(n) in ("11", "18") else "a"


def nth(n):
    return f"{n}{'th' if n % 100 in (11, 12, 13) else {1: 'st', 2: 'nd', 3: 'rd'}.get(n % 10, 'th')}"


def grown(change):
    """Growth in %, or in times once a % says little."""
    return "flat" if abs(change) < 1 else f"up {change / 100 + 1:.0f}-fold" if change >= 1000 else f"{'up' if change > 0 else 'down'} {pct(change)}"


def sentences(*parts):
    """The parts that say something, each with a capital and a full stop."""
    return " ".join(p[0].upper() + p[1:] + "." for p in parts if p)


# ---------- trend ----------

def stage(r):
    """Where a stock is in its trend. Only "up" passes the trend rules of the swing list."""
    if r.m3 != r.m3:
        return "new"
    if not r["50 SMA"] > 0:
        return "down"
    if r["200 SMA"] == r["200 SMA"] and not (r["200 SMA"] > 0 and r.stacked):       # a stock of less than 200 days doesn't have one yet
        return "turning"
    if not r.rising50:
        return "sideways"
    if r["21 EMA"] <= -0.5 * r.adr:
        return "slipping"
    return "stretched" if r.extended >= s.EXTENDED_ADR else "up"


def trend(r):
    labels = [label for label, _, _ in s.AVERAGES if r[label] == r[label]]
    above, below = [k for k in labels if r[k] > 0], [k for k in labels if r[k] <= 0]
    in_order = all(r[a] <= r[b] for a, b in zip(labels, labels[1:]))         # the slower the average, the further below the price
    month, (longer, span) = r.g1, (r.g6, "6 months") if r.g6 == r.g6 else (r.g3, "3 months")
    words = {"new": "New to the market", "down": "Downtrend" if "200 SMA" in below else "Below its 50 SMA", "turning": "Turning up", "sideways": "Moving sideways", "slipping": "Pulling back",
             "stretched": "Stretched", "up": "Strong uptrend" if not below and in_order and longer >= s.STRONG_TREND else "Uptrend"}[stage(r)]
    way = lambda v: 0 if abs(v) < 1 else np.sign(v)
    moves = f"{grown(month)} {'in' if way(month) else 'over'} a month" if month == month else ""
    if longer == longer:
        moves += f" and {pct(longer)} in {span}" if way(month) == way(longer) != 0 else f"{' but' if way(month) * way(longer) < 0 else ' and'} {grown(longer)} {'in' if way(longer) else 'over'} {span}"
    high = "52-week high" if r.bars >= 252 else "highest price so far"
    count = {2: "both", 3: "all three", 4: "all four"}.get(len(labels))
    main = moves, f"at its {high}" if r.from_high > -0.5 else f"{pct(r.from_high)} below its {high}"
    return [stage(r) == "up", words, sentences(*main), sentences(
        *main, "" if not count else f"it is above {count} of its averages" if not below else f"it is below {count} of its averages" if not above else f"it is above its {averages(above)}, and below its {averages(below)}",
        f"at {r.extended:.0f} average daily ranges above its 50 SMA, it has run far without a rest" if r.extended >= s.EXTENDED_ADR else "")]


# ---------- strength ----------

def strength(r, groups):
    points = lambda v, spy="": f"level{spy and ' with' + spy}" if abs(v) < 0.5 else f"{abs(v):.0f} point{'' if round(abs(v)) == 1 else 's'} {'ahead' + (spy and ' of' + spy) if v > 0 else 'behind' + spy}"
    rank, change = groups["rank"].get(r.group), r.rs - r.rs_was if r.rs_was == r.rs_was else 0
    industry = lambda name="": f"its industry{name} ranks {nth(rank)} of {len(groups)}" if rank else ""
    if stage(r) == "new":
        return [False, "Too new to rate", *[sentences("it has traded for less than 3 months", where) for where in (industry(), industry(f", {r.group},"))]]
    return [bool(r.rs >= s.MIN_RS and r.m3 > 0), f"RS rating {r.rs:.0f}", sentences(f"{points(r.m3, ' SPY')} over 3 months", industry()), sentences(
        f"{points(r.m3, ' SPY')} over 3 months, and {points(r.m1)} over the last one", f"the rating {'rose' if change > 0 else 'fell'} from {r.rs_was:.0f} in a month" if abs(change) >= 3 else "",
        "it has not been this strong against SPY for a year" if r.line_high and r.bars >= 252 else "", industry(f", {r.group},"))]


# ---------- earnings ----------

def year_ago(past, day):
    """Profit a share for the same quarter a year earlier."""
    return next((eps for at, _, eps, _ in past if eps is not None and abs((day - at).days - 365) <= 45), None)


def growth(eps, was):
    """Profit a share against a year ago: (is that in the stock's favour, a few words)."""
    if was is None:
        return eps > 0, "Making a profit" if eps > 0 else "Making a loss"
    if eps > 0 and was > 0:
        change = (eps / was - 1) * 100
        return change >= s.GOOD_GROWTH, "Earnings up from near zero" if was < 0.05 and change > 200 else "Earnings " + grown(change)
    if eps > 0:
        return True, "Turned a profit"
    return eps > was, "Turned to a loss" if was > 0 else "Losses shrinking" if eps > was else "Losses growing"


def surprise(eps, expected):
    if expected is None:
        return ""
    gap = eps - expected
    if abs(gap) < max(0.006, 0.02 * abs(expected)):
        return "as expected"
    side = "above" if gap > 0 else "below"
    return f"far {side} estimates" if abs(expected) < 0.05 or abs(gap) > abs(expected) else f"{pct(gap / abs(expected) * 100)} {side} estimates"


def beaten(past):
    """How many reports in a row came in above what was expected, counting back from the latest."""
    n = 0
    for _, _, eps, expected in past:
        if eps is None or expected is None or eps <= expected:
            break
        n += 1
    return n


def reaction(close, volume, day, late):
    """The % move on the day the market judged a report. That is the busier of the day itself and the next one, as Yahoo's times aren't always right."""
    i = close.index.searchsorted(pd.Timestamp(day))
    if i + 1 < len(close) - 1:
        i += int(volume.iloc[i + 1] > volume.iloc[i])
    elif late:                  # too fresh to compare volume, so go by the time
        i += 1
    move = (close.iloc[i] / close.iloc[i - 1] - 1) * 100 if 0 < i < len(close) else None
    return None if move != move else move           # it wasn't listed yet


def soon(report, today):
    """Whether the next report is close enough to fall inside a swing trade."""
    return bool(report and report["next"] and 0 <= (report["next"] - today).days <= s.REPORT_DAYS)


def due(report):
    return ("" if report["sure"] else "around ") + date(report["next"])


def earnings(report, today, close, volume):
    if not report:
        return [False, "Earnings not known", *["Yahoo gave no figures. Check when it reports before you buy."] * 2]
    near, sales, coming = soon(report, today), report["sales"], report["next"]
    sold = "" if sales is None else f"sales {grown(sales)}"
    after = "" if near else f"next report {due(report)}" if coming else "Yahoo has no date for the next report"
    last = next((p for p in report["past"] if p[2] is not None and (today - p[0]).days <= 200), None)
    if not last:
        return [False, f"Reports {due(report)}" if near else "No earnings yet", *[sentences(sold, after)] * 2]
    day, late, eps, expected = last
    was = year_ago(report["past"], day)
    grew, words = growth(eps, was)
    money = lambda v: f"${v:.2f}" if report["dollars"] else f"{v:.2f}"         # a few foreign companies count in their own currency
    size = lambda v: money(v) if v >= 0 else f"a loss of {money(-v)}"
    move, run, ahead = reaction(close, volume, day, late), beaten(report["past"]), report["expect"]
    before = year_ago(report["past"], coming) if coming else None
    result, against = f"{size(eps)} a share" + ("" if was is None else f", from {size(was)} a year ago"), surprise(eps, expected)
    return [bool(grew and (eps > 0 or (sales or 0) >= 20) and not near), f"Reports {due(report)}" if near else words,
            sentences(f"{words.lower()}, {against}" if near and against else words if near else against, sold, after),
            sentences(result + (f", {against}" if against else ""), sold, "" if move is None else f"the stock {'barely moved' if abs(move) < 0.5 else ('rose ' if move > 0 else 'fell ') + pct(move)} on the report of {date(day)}",
                      "" if run < 3 else f"it has beaten estimates {run} times in a row", after,
                      "" if ahead is None else f"analysts expect {size(ahead)} a share then" + ("" if before is None else f", against {size(before)} a year before"))]


# ---------- breakout ----------


def timing(dist):
    """By when at least half of the strong stocks this close had broken out: (how long, how many in 100). None if 2 months were too short."""
    for i, name in enumerate(WITHIN.values()):
        chance = np.interp(dist, list(BROKE_OUT), [row[i] for row in BROKE_OUT.values()])
        if chance >= 50:
            return name, chance
    return None


def likely(name):
    return "within days" if name == "3 days" else f"within {name}"


def resting(r, dates):
    """What the buy point is."""
    return f"the top of {a(r.buy_days)} {r.buy_days}-day range" if r.buy_kind == "range" else f"its high of {date(dates[-1 - int(r.buy_days)])}"


def breakout(r, dates):
    out, buy = r.setups.get("breakout"), "" if r.buy != r.buy else f"${r.buy:.2f}"
    if r.adr10 < s.QUIET_ADR:
        return [False, "No breakout likely", *["It barely moves, so there is nothing to wait for."] * 2]
    if out:
        over = (r["last"] / out["level"] - 1) * 100
        late = over > s.MAX_PAST_BUY * r.adr
        main = f"it went through ${out['level']:.2f} on {out['vol']:.1f}× its usual volume, and is {by(over)} above it", "that is more than a normal day’s move, so it is late to buy" if late else ""
        return [not late, "Breaking out" if out["ago"] == 0 else f"Broke out {date(dates[-1 - out['ago']])}", sentences(*main),
                sentences(*main, f"the next buy point is {buy}, {resting(r, dates)}" if buy and not r.broke else "")]
    if r.broke:
        thin = r.volx < s.BREAKOUT_VOLUME
        return [not thin, "Breaking out", *[sentences(f"it went through {buy}, {resting(r, dates)}, and is {by(r.to_buy)} above it",
                                                      f"volume is {r.volx:.1f}× the usual, short of the {s.BREAKOUT_VOLUME}× a good breakout has" if thin else "")] * 2]
    if not buy:
        return [False, "No base yet", "It has no resting place to buy from.",
                "It has no resting place to buy from. About half of the strong stocks like it had rested and broken out within 3 weeks."]
    where, when = f"{buy} is {resting(r, dates)}, " + (f"{pct(r.to_buy)} above the price" if r.to_buy >= 0.05 else "right at the price"), timing(r.to_buy / r.adr)
    if not when:
        return [False, "No breakout soon", sentences(where), sentences(where, "most strong stocks this far below took more than 2 months to break out")]
    name, chance = when
    return [name in ("3 days", "a week", "2 weeks"), f"Breakout likely {likely(name)}", sentences(where),
            sentences(where, f"{'half' if chance < 55 else f'about {round(chance / 10)} in 10'} of the strong stocks this close broke out within {name}")]


# ---------- the verdict ----------

def broke_well(r):
    """Whether it is breaking out today on the volume that takes."""
    return r.broke and r.volx >= s.BREAKOUT_VOLUME


def verdict(r, report, bullish, today):
    """One of four words, and why. The first thing that stands in the way decides."""
    gap, out, where = r.setups.get("gap"), r.setups.get("breakout"), stage(r)
    dist = (out["level"] / r["last"] - 1) * 100 / r.adr if out else r.to_buy / r.adr       # ADRs below the buy point; negative once through it
    strong = r.m3 > 0 and (r.rs >= s.MIN_RS or bool(gap))       # a gap comes long before a 12-month rating catches up with it
    if r.adr10 < s.QUIET_ADR:
        return SKIP, "it barely moves, which usually means a takeover price has been agreed"
    if where == "new":
        return WAIT, "it has traded for less than 3 months, too short a time to judge it by"
    if where == "down":
        return SKIP, f"it is {by(r['50 SMA'])} below its 50 SMA, so there is no uptrend to trade"
    if not strong and r.rs < s.WEAK_RS:
        return SKIP, f"a bounce in a weak stock, still {pct(r.from_high)} below its high" if r.from_high < -s.MAX_FROM_HIGH else "it is weaker than most stocks over the year"
    if r.adr < s.MIN_ADR:
        return SKIP, f"it moves only {pct(r.adr)} a day, too little for a trade of one to three weeks"
    if soon(report, today):
        days = (report["next"] - today).days
        return WAIT, f"it reports earnings {'today' if days == 0 else 'tomorrow' if days == 1 and report['sure'] else due(report)}, and a bad report can jump straight past a stop"
    if where == "stretched":
        return WAIT, "strong, but it has run far without a rest"
    if where == "slipping":
        return WAIT, "it has slipped below its 21 EMA. Let it get back above first"
    if where == "sideways":
        return WAIT, "it is moving sideways, with its 50 SMA no longer rising"
    if where == "turning":
        return WAIT, "the trend is only starting to turn, " + ("with the price still below its 200 SMA" if r["200 SMA"] <= 0 else "with its 50 SMA still below the 200 SMA")
    if dist < -s.MAX_PAST_BUY:
        return WAIT, "it has already run too far from its buy point"
    if not strong:
        return WAIT, "it is behind SPY over 3 months" if r.m3 <= 0 else f"its RS rating is {r.rs:.0f}, and a leader has {s.MIN_RS} or more"
    if r.from_high < -s.MAX_FROM_HIGH and not gap:
        return WAIT, f"it is still {pct(r.from_high)} below its 52-week high"
    if dist != dist:
        return WAIT, "strong, but with no resting place yet to buy from"
    if dist > s.MAX_TO_BUY:
        return WAIT, "strong, but still far below its buy point"
    who, when = "a leader" if r.rs >= 90 else "a strong stock", timing(dist)
    run = f" after {a(f'{r.climb:.0f}')} {pct(r.climb)} run" if r.climb >= s.NEAR_CLIMB else ""
    if broke_well(r):
        why = f"{who} breaking out{run}"
    elif out:
        why = f"{who} fresh out of its range{run}" + (", and right under its next buy point" if 0 <= r.to_buy <= s.AT_BUY * r.adr else "")
    elif r.broke:
        return WAIT, f"{who} breaking out{run}, but on light volume, so it may not hold"
    else:
        near = "right under" if dist <= s.AT_BUY else "close to" if dist <= 1 else "a little way below"
        why = f"{who} {f'resting{run}' if run else 'in an uptrend'}, {near} its buy point" + (f" and likely to break out {likely(when[0])}" if when and bullish else "")
    return (GOOD, why) if bullish else (MARKET, f"{why}. The market is bearish, so it can wait")


def note(r, *, does, report, groups, bullish, today, close, volume):
    """The whole write-up of the stock in row `r` of `stocks.measure`."""
    dates, gap = close.index, r.setups.get("gap")
    word, why = verdict(r, report, bullish, today)
    parts = {"trend": trend(r), "strength": strength(r, groups), "earnings": earnings(report, today, close, volume), "breakout": breakout(r, dates)}
    story = weak = ""
    if gap:
        day, before = (dates[len(dates) - 1 - gap["ago"] - k].date() for k in (0, 1))
        told = report and any(before <= p[0] <= day for p in report["past"])        # after the close of the day before, or that morning
        story = f"it gapped up {pct(gap['gap'])} on {date(day)}{' after its earnings report' if told else ''}, on {gap['vol']:.1f}× its usual volume, and has held the gap"
    if word in (GOOD, MARKET):
        last = parts["earnings"][1]
        weak = ("check when it reports earnings first" if not report or not report["next"] else "the weak spot: it is making a loss" if "loss" in last.lower()
                else f"the weak spot: {last.replace('Earnings', 'earnings are')}" if last.startswith(("Earnings down", "Earnings flat")) else "")
    now = "" if word not in (GOOD, MARKET) else "Breaking out" if broke_well(r) else "At buy point" if 0 <= r.to_buy <= s.AT_BUY * r.adr else ""      # NaN without a buy point
    return {"verdict": word, "now": now, "say": sentences(story, why, weak), "does": does, **parts}
