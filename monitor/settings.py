"""Every number you might want to change lives here."""

# Moving averages used everywhere on the page: (label, kind, days)
AVERAGES = [("10 EMA", "ema", 10), ("21 EMA", "ema", 21), ("50 SMA", "sma", 50), ("200 SMA", "sma", 200)]

INDEXES = {"^NDX": "Nasdaq 100", "^GSPC": "S&P 500"}
VOLUME_OF = {"^NDX": "^IXIC", "^GSPC": "^GSPC"}   # Yahoo gives the Nasdaq 100 the volume of the whole Nasdaq, but late on the day itself
BENCHMARK = "SPY"                                 # leading and lagging are measured against this

# Lists
TOP_SWING = 10
TOP_LEADERS = 5          # rows on each side of leading and lagging
GROUP_MIN_STOCKS = 3     # smaller industry groups don't count towards the swing score

# Leading is beating SPY over this many trading days (3 months), lagging is trailing it
COMPARE_DAYS = 63

# Market environment
HISTORY_DAYS = 60
DIST_DROP = -0.2         # % fall that counts as a distribution day, on higher volume
DIST_WINDOW = 25         # sessions before one expires
DIST_RALLY = 5.0         # % rise above that day's close that also expires it
FTD_CORRECTION = 5.0     # % fall needed before a follow-through day means anything
FTD_GAIN = 1.25          # % gain, on higher volume, day 4 of the rally or later
BULLISH_ABOVE = 3        # an index is bullish above this many of its four averages
BULLISH_BREADTH = 50     # % of stocks above their 50 SMA. The market goes with two of these three signs: both indexes and this

# Budget: the page only has stocks priced in this range. Ratings and breadth still compare all stocks.
MIN_PRICE = 10.0
MAX_PRICE = 132.0

# Stocks outside the indexes: `universe.py` keeps those in this price range, a little wider than the budget, that trade MIN_DOLLAR_VOLUME
EXTRA_MIN_PRICE = 8.0
EXTRA_MAX_PRICE = 165.0

# Top swing trading stocks: every one of these must be true, and the price in budget
MIN_DOLLAR_VOLUME = 10e6  # average per day, 20 days
MIN_ADR = 3.0             # %
MIN_RS = 80               # RS rating
MIN_MOMENTUM = 85         # best of the 1, 3 and 6-month gain percentiles
MAX_FROM_HIGH = 20.0      # % below the 52-week high
MAX_TO_BUY = 2.0          # ADRs below the buy point
MAX_PAST_BUY = 1.0        # ADRs above it, for a stock breaking out today
AT_BUY = 0.5              # ADRs below it that still count as at the buy point

# Buy points
BASE_WINDOW = 50          # how far back to look for the high of a base
BASE_MIN_BARS = 5
RANGE_BARS = (5, 15)      # shortest and longest tight range
RANGE_MAX_ADR = 2.0       # a range this narrow, in ADRs, is "tight"
EXTENDED_ADR = 7.0        # ADRs above the 50 SMA

# Setups
BREAKOUT_VOLUME = 1.3     # times the 50-day average
BREAKOUT_DAYS = 5
BREAKOUT_MIN_RS = 70
LONG_BASE = 42            # trading days (2 months). Breakouts from longer bases are left out
GAP_PCT = 8.0             # episodic pivot: gap at the open, in %
GAP_VOLUME = 2.5
GAP_DAYS = 15
MOMENTUM_TOP = 97         # percentile

# Market leaders: the trend and daily range of the swing list, and these
LEADER_RS = 85
LEADER_GROUP = 80         # percentile of its industry, by the average RS rating of its stocks
LEADER_FROM_HIGH = 15.0   # % below the 52-week high

# Near breakout: a fast run, then a rest of 1 week to 2 months, now this close to the buy point
NEAR_CLIMB = 30.0         # % gained within 3 months, up to the high it is resting from
NEAR_TO_BUY = 1.0         # ADRs below the buy point

# Write-ups
REPORT_DAYS = 14          # an earnings report this close can fall inside a swing trade
QUIET_ADR = 1.0           # %, over 10 days. A strong stock that moves less than this has usually agreed to a takeover
WEAK_RS = 70              # below this a stock is one to skip
STRONG_TREND = 10.0       # % gained in 6 months, with the averages in order, for a strong uptrend
GOOD_GROWTH = 5.0         # % growth in profit a share that counts in a stock's favour

# My plan: the numbers of the owner's breakout plan, version 2026-12-30b
PLAN_TOP = 98             # percentile of the best of its 1, 3 and 6-month gains: the top 1% to 2%
PLAN_NEAR_TOP = 95        # below this a stock isn't checked at all
PLAN_RUN = 30.0           # % gained in the 3 months up to the high
PLAN_REST = (5, 42)       # full trading days since the high, up to 2 months
PLAN_LONG = 14            # days. A shorter rest is a short base, which a new high starts again
PLAN_EDGE = 0.25          # ADRs under the top that still count as the top in a longer one
PLAN_TIGHT = 3            # the last so many days have to be calmer than the ADR
PLAN_MAX_PRICE = 133.33   # $: three shares have to fit in a fifth of the account

# Themes
THEME_MIN_STOCKS = 4      # a theme with fewer that loaded is left out
THEME_TURN = 15           # places gained or lost, 1 month against 3, for a theme that is heating up or cooling down

# Shapes within a range: labels only, not rules of the plan
VCP_DAYS = 10           # shortest range that can hold one
VCP_STEP = 1.0          # a pullback is a fall of at least this many ADRs
VCP_SHRINK = 0.8        # each pullback at most this part of the one before
WEDGE_DAYS = 7
WEDGE_TOUCH = 0.3       # a bar this many ADRs from a line touches it
WEDGE_CLOSE = 0.6       # the lines end at most this part as far apart as they were
