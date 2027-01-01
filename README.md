# Market Portal

A swing trading dashboard for about 2,300 US stocks, rebuilt hourly while the US market is open and twice after the close.
GitHub Actions runs `build.py` and publishes the result to GitHub Pages.

```bash
pip install -r requirements.txt
python build.py                      # writes site/, takes a few minutes
python -m http.server -d site 8000   # then open http://localhost:8000
python -m pytest -q
```

| Change this | Here |
|---|---|
| The price range of the stocks shown (`MIN_PRICE`, `MAX_PRICE`) | `monitor/settings.py` |
| Rules of every list, averages, distribution and follow-through days | `monitor/settings.py` |
| What counts as bullish (`BULLISH_ABOVE`, `BULLISH_BREADTH`) | `monitor/settings.py` |
| The words and verdicts of the write-ups | `monitor/writeup.py` |
| What each company does, in one line | `companies.csv` |
| Rules of My plan (`PLAN_...`) | `monitor/settings.py` and `monitor/plan.py` |
| The themes and their stocks | `themes.csv` |
| The 41 sector ETFs | `sectors.csv` |
| The setups pages, their lists and texts | `PAGES`, `KINDS` and `rules` in `web/app.js` |
| Greetings on the front page | `GREETINGS` in `web/app.js` |
| The three golds | `--up`, `--down` and `--buy` in `web/style.css` |
| Update times | `.github/workflows/update.yml` |
| Look and behaviour of the pages | `web/` |

## Pages

- **Front page**: North America at night, made of dots, beside the name, a greeting and what the two indexes did today.
- **Market environment**: whether the market is bullish or bearish, and the Nasdaq 100 and S&P 500 against their 10 and 21 EMA and 50 and 200 SMA, with distribution and follow-through days, beside the 11 sectors against SPY.
- **Setups**: three pages, which drop down from Setups in the menu, each with a switch between its lists. My plan has the stocks that pass every rule of the owner's breakout plan, and those that miss one, and the chart of each works out the 10:30 order. Qullamaggie has episodic pivots, breakouts and near breakouts, the other momentum leaders and market leaders. Every stock has a short write-up: its trend, relative strength and earnings, when it is likely to break out, and whether it is good to trade now. Its chart shows the longer version.
- **Leading & lagging**: the strongest and weakest sectors and stocks against SPY over 3 months.
- **Themes**: 48 groups of stocks that move together, ranked by their middle stock against SPY over 1 and 3 months. In a test on 2016 to 2026, strong themes did not reliably stay strong.
- **Replay Trainer**: 480 real charts of the past, stopped before the breakout. Buy or skip, then see the result by the exits of the plan. Answers are kept in the browser. `python trainer.py` makes a new set.

## Which stocks

The S&P 1500 and Nasdaq-100, plus every other US-listed stock with $10 million traded a day, which are in `extra.csv`. `universe.py` finds them, once a week in GitHub Actions. The share of stocks above their 50 SMA, and so bullish or bearish, goes by the index members only.


An index is bullish above at least three of its four averages. The market goes with two of three signs: the Nasdaq 100, the S&P 500, and whether more than half of all stocks are above their 50 SMA.

The page only has stocks priced $10 to $132. RS ratings and industry ranks still use all of them.

The lists are for finding charts, not for signals. In a test on five years of prices, buying breakouts by fixed rules won fewer than 1 in 3 trades and lost money, and episodic pivots about broke even.

## The write-ups

They are put together from prices and Yahoo's earnings figures at every update, by the rules in `monitor/writeup.py`. They don't read the news.

- The verdict is the first thing that stands in a stock's way, or "Good to trade" if nothing does. If the market is bearish, that becomes "Wait for the market".
- When a breakout is likely comes from `BROKE_OUT`, measured on 160,434 closes of 1,414 strong stocks from March 2022 to October 2026: how many had closed above their buy point within 3 days to 2 months, by how far below it they were. The write-up names the first of those times that at least half had made. Of the stocks that closed above their buy point, 57% were still above it 10 trading days later.
- `companies.csv` was written in December 2026. A stock that isn't in it shows its industry instead, so new index members can be added at leisure.

## How it works

- `monitor/data.py` downloads, `calc.py` holds the shared maths, `market.py` reads the indexes, `stocks.py` finds ratings, buy points, setups and the lists, and `writeup.py` says what they mean.
- Yahoo limits how fast prices can be downloaded, so a build pauses and retries. During market hours a failed build is skipped and the last page stays up.
- Earnings are asked for one stock at a time, so only for the stocks on a list. If Yahoo refuses, the write-ups say that they are not known.
- Yahoo sometimes has no daily prices for a day that did trade (22 December 2026, for one). Such a day is rebuilt from hourly prices.
- Volume during the day is scaled up to a full day by `VOLUME_CURVE` in `calc.py`, which was measured on Yahoo's own figures.
- `web/front.js` draws the front page. `web/globe.bin` holds the 96,145 dots of the globe that can be seen, in the format described there, and `web/type.json` the shapes of the letters.

## Credits

- Charts: [TradingView Lightweight Charts](https://github.com/tradingview/lightweight-charts) (Apache 2.0), copied into `web/vendor/`.
- City lights: [Light Every Night](https://worldbank.github.io/OpenNightLights/wb-light-every-night-readme.html), World Bank (CC BY 4.0), measured by NOAA's satellites. They were thinned out and turned into dots.
- Coastlines: Natural Earth. Mountains: NASA. Letters: Geist (SIL Open Font License).
