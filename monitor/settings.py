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

# Budget: the page only has stocks priced in this range. Ratings and breadth still compare all stocks.
MIN_PRICE = 10.0
MAX_PRICE = 132.0

# Top swing trading stocks: every one of these must be true, and the price in budget
MIN_DOLLAR_VOLUME = 10e6  # average per day, 20 days
MIN_ADR = 3.0             # %
MIN_RS = 80               # RS rating
MIN_MOMENTUM = 85         # best of the 1, 3 and 6-month gain percentiles
MAX_FROM_HIGH = 20.0      # % below the 52-week high
MAX_TO_BUY = 2.0          # ADRs below the buy point
MAX_PAST_BUY = 1.0        # ADRs above it, for a stock breaking out today

# Buy points
BASE_WINDOW = 50          # how far back to look for the high of a base
BASE_MIN_BARS = 5
RANGE_BARS = (5, 15)      # shortest and longest tight range
RANGE_MAX_ADR = 2.0       # a range this narrow, in ADRs, is "tight"
EXTENDED_ADR = 7.0        # ADRs above the 50 SMA

# Setups
BREAKOUT_VOLUME = 1.3     # times the 50-day average
BREAKOUT_DAYS = 3
BREAKOUT_MIN_RS = 70
LONG_BASE = 42            # trading days (2 months). Breakouts from longer bases are left out
GAP_PCT = 8.0             # episodic pivot: gap at the open, in %
GAP_VOLUME = 2.5
GAP_DAYS = 5
MOMENTUM_TOP = 97         # percentile
