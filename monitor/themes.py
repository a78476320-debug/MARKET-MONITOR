"""Groups of stocks that tend to move together, from themes.csv, and how strong each one is against SPY."""
import csv

import pandas as pd

from . import calc, settings as s
from .data import ROOT


def load():
    """Theme -> its tickers. A stock can be in more than one."""
    with open(ROOT / "themes.csv", newline="", encoding="utf-8") as f:
        return {r["theme"]: list(dict.fromkeys(r["tickers"].split())) for r in csv.DictReader(f)}


def rank(df, close, bench, themes):
    """Every theme with its middle stock's lead over SPY in 1 and 3 months, the strongest first. Strong means strong over both.
    The middle stock is used and not the average, so that one rocket can't carry a theme."""
    rows, ahead = [], calc.against(close, bench)
    for name, tickers in themes.items():
        here = df.loc[[t for t in tickers if t in df.index]]
        here = here[here.m3.notna()]
        if len(here) < s.THEME_MIN_STOCKS:
            continue
        rows.append({"name": name, "n": len(here), "m1": here.m1.median(), "m3": here.m3.median(), "above": (here["50 SMA"] > 0).mean() * 100,
                     "high": int((here.from_high >= -5).sum()), "path": ahead[here.index].median(axis=1).round(1).tolist(),
                     "stocks": [[t, r.m3] for t, r in here.sort_values("m3", ascending=False).iterrows()]})
    if not rows:
        return []
    d = pd.DataFrame(rows)
    one, three = d.m1.rank(ascending=False), d.m3.rank(ascending=False)
    for r, a, b in zip(rows, one, three):
        r["turn"] = 1 if b - a >= s.THEME_TURN and r["m1"] > 0 else -1 if a - b >= s.THEME_TURN and r["m3"] > 0 else 0
    return [rows[i] for i in (one + three).sort_values(kind="stable").index]
