"""Finds the stocks outside the indexes that trade enough to scan, and writes them to extra.csv.

  python universe.py       takes about 10 minutes, and once a week is enough

Every stock listed in the US is in Nasdaq Trader's daily file. Funds, warrants, preferred shares and shell companies are left
out, and so is anything cheaper, pricier or quieter than the site would show. Yahoo says which industry each one is in.
"""
import csv, io, re, sys
from concurrent.futures import ThreadPoolExecutor

import requests, yfinance as yf

from monitor import data, settings as s, themes

LISTED = "https://www.nasdaqtrader.com/dynamic/SymDir/nasdaqtraded.txt"
NOT_STOCKS = re.compile(r"warrant|\brights?\b|\bunits?\b|preferred|\bnotes?\b|debenture|%|\bfund\b|\betn\b|income trust|municipal"
                        r"|acquisition (corp|company|inc|ltd|limited|holdings)|blank check|subordinat|closed[- ]end", re.I)
TAIL = re.compile(r"\s*-?\s*(\([^)]*\)\s*)?((new |sponsored |american |class [a-z] |series [a-z] )*(common|ordinary|voting|depositary|depository|registry|registered|capital|limited voting)\s+(stock|shares?|receipts?)\b.*|class [a-z]\b.*|(sponsored )?(ads|adr)s?\b.*)$", re.I)

# Yahoo's names for industries, in the words of the S&P lists, so that a stock is ranked with its rivals
SAME = {"Software - Application": "Application Software", "Software - Infrastructure": "Systems Software", "Banks - Regional": "Regional Banks",
        "Banks - Diversified": "Diversified Banks", "Asset Management": "Asset Management & Custody Banks", "Oil & Gas Midstream": "Oil & Gas Storage & Transportation",
        "Capital Markets": "Investment Banking & Brokerage", "Medical Devices": "Health Care Equipment", "Medical Instruments & Supplies": "Health Care Supplies",
        "Medical Care Facilities": "Health Care Facilities", "Oil & Gas Integrated": "Integrated Oil & Gas", "Drug Manufacturers - General": "Pharmaceuticals",
        "Drug Manufacturers - Specialty & Generic": "Pharmaceuticals", "Information Technology Services": "IT Consulting & Other Services",
        "Internet Content & Information": "Interactive Media & Services", "Computer Hardware": "Technology Hardware, Storage & Peripherals", "Internet Retail": "Broadline Retail",
        "Diagnostics & Research": "Life Sciences Tools & Services", "Marine Shipping": "Marine Transportation", "Communication Equipment": "Communications Equipment",
        "Specialty Industrial Machinery": "Industrial Machinery & Supplies & Components", "Advertising Agencies": "Advertising", "Oil & Gas E&P": "Oil & Gas Exploration & Production",
        "Credit Services": "Consumer Finance", "Packaged Foods": "Packaged Foods & Meats", "Insurance - Property & Casualty": "Property & Casualty Insurance",
        "Gambling": "Casinos & Gaming", "Airlines": "Passenger Airlines", "Auto Manufacturers": "Automobile Manufacturers", "Electronic Gaming & Multimedia": "Interactive Home Entertainment",
        "Semiconductor Equipment & Materials": "Semiconductor Materials & Equipment", "Engineering & Construction": "Construction & Engineering",
        "Electrical Equipment & Parts": "Electrical Components & Equipment", "Health Information Services": "Health Care Technology", "Education & Training Services": "Education Services",
        "Telecom Services": "Integrated Telecommunication Services", "Auto Parts": "Automotive Parts & Equipment"}


def parse_listed(text):
    """Ticker -> name of every ordinary stock in Nasdaq Trader's file."""
    out = {}
    for r in csv.DictReader(io.StringIO(text), delimiter="|"):
        name = (r["Security Name"] or "").strip()
        if r["Nasdaq Traded"] == "Y" and r["ETF"] == "N" and r["Test Issue"] == "N" and re.fullmatch(r"[A-Z]{1,5}", r["Symbol"]) and not NOT_STOCKS.search(name):
            out[r["Symbol"]] = TAIL.sub("", name).strip(" -,") or name
    return out


def busy_enough(px, anyway=()):
    """The tickers with a price the site could show soon and enough money changing hands, by the last 20 days. The price of those in `anyway` doesn't matter."""
    close, dollars = px["Close"].ffill(limit=3).iloc[-1], (px["Close"] * px["Volume"]).iloc[-20:].mean()
    known = px["Close"].notna().sum() >= 20
    return list(close.index[known & (close.between(s.EXTRA_MIN_PRICE, s.EXTRA_MAX_PRICE) | close.index.isin(list(anyway))) & (dollars >= s.MIN_DOLLAR_VOLUME)])


def about(ticker):
    for _ in range(2):
        try:
            i = yf.Ticker(ticker).info
            if i.get("quoteType"):
                return {"kind": i["quoteType"], "sector": i.get("sector", ""), "group": i.get("industry", "")}
        except Exception:       # the library raises all sorts of things when Yahoo refuses
            pass
    return {"kind": "", "sector": "", "group": ""}


def main():
    r = requests.get(LISTED, headers={"User-Agent": "market-portal/1.0"}, timeout=60)
    r.raise_for_status()
    names, known = parse_listed(r.text), data.members(extra=False)
    ask = [t for t in names if t not in known]
    print(f"{len(names)} stocks listed, {len(ask)} of them outside the indexes")
    px = data.download(ask, period="3mo")
    found = busy_enough(px, {t for l in themes.load().values() for t in l})
    if len(found) < 300:
        raise RuntimeError(f"Only {len(found)} stocks found, so extra.csv is left as it was")
    # An industry hardly ever changes, so only stocks without one in the last file are asked about. Yahoo often refuses, and then it can wait.
    old = data.table("extra.csv") if (data.ROOT / "extra.csv").exists() else {}
    facts = {t: {"kind": "EQUITY", **old[t]} for t in found if old.get(t, {}).get("group")}
    new = [t for t in found if t not in facts]
    with ThreadPoolExecutor(3) as pool:
        facts.update(zip(new, pool.map(about, new)))
    found = [t for t in found if facts[t]["kind"] in ("EQUITY", "") and facts[t]["group"] != "Shell Companies"]
    with open(data.ROOT / "extra.csv", "w", newline="", encoding="utf-8") as f:
        w = csv.writer(f, lineterminator="\n")
        w.writerow(["ticker", "name", "sector", "group"])
        w.writerows([t, names[t], facts[t]["sector"], SAME.get(facts[t]["group"], facts[t]["group"])] for t in sorted(found))
    print(f"Wrote extra.csv with {len(found)} stocks, {sum(not facts[t]['group'] for t in found)} of them without an industry")


if __name__ == "__main__":
    sys.exit(main())
