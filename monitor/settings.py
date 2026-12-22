"""Every number you might want to change lives here."""

# Moving averages used everywhere on the page: (label, kind, days)
AVERAGES = [("10 EMA", "ema", 10), ("21 EMA", "ema", 21), ("50 SMA", "sma", 50), ("200 SMA", "sma", 200)]

INDEXES = {"^GSPC": "S&P 500", "^IXIC": "Nasdaq Composite", "^NDX": "Nasdaq-100",
           "^RUT": "Russell 2000", "^SP400": "S&P MidCap 400"}
VOLUME_INDEXES = ("^GSPC", "^IXIC")   # Yahoo has usable volume for these two only
BENCHMARK = "SPY"                     # leading and lagging are measured against this
VIX = "^VIX"

# Lists
TOP_STOCKS = 15          # rows in the Nasdaq-100 and S&P 500 lists
TOP_SECTORS = 10
EMERGING = 5
EMERGING_LOOKBACK = 10   # trading days
TOP_GROUPS = 20
GROUP_MIN_STOCKS = 3     # smaller industry groups are not ranked
TOP_SWING = 20

# Leading and lagging
ROTATION_BASE = 50       # the RS line is compared with its own average over this many days
ROTATION_CHANGE = 10     # and with where it stood this many days ago
ROTATION_DAYS = 45       # days the map can replay

# Market environment
HISTORY_DAYS = 60
DIST_DROP = -0.2         # % fall that counts as a distribution day, on higher volume
DIST_WINDOW = 25         # sessions before one expires
DIST_RALLY = 5.0         # % rise above that day's close that also expires it
FTD_CORRECTION = 5.0     # % fall needed before a follow-through day means anything
FTD_GAIN = 1.25          # % gain, on higher volume, day 4 of the rally or later

# Top swing trading stocks: every one of these must be true
MIN_PRICE = 5.0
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

# Scans
BREAKOUT_VOLUME = 1.3     # times the 50-day average
BREAKOUT_DAYS = 3
GAP_PCT = 8.0             # episodic pivot: gap at the open
GAP_VOLUME = 2.5
GAP_DAYS = 5
MOMENTUM_TOP = 97         # percentile
