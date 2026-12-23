# Market monitor

A swing trading dashboard for the S&P 1500 and Nasdaq-100, rebuilt hourly while the US market is open and twice after the close.
GitHub Actions runs `build.py` and publishes the result to GitHub Pages.

```bash
pip install -r requirements.txt
python build.py                      # writes site/, takes a few minutes
python -m http.server -d site 8000   # then open http://localhost:8000
python -m pytest -q
```

| Change this | Here |
|---|---|
| Swing rules, setups, averages, distribution and follow-through days | `monitor/settings.py` |
| The 41 sector ETFs | `sectors.csv` |
| How the swing score is weighted | `swing_list` in `monitor/stocks.py` |
| Greetings on the front page | `GREETINGS` in `web/app.js` |
| Update times | `.github/workflows/update.yml` |
| Look and behaviour of the pages | `web/` |

## Pages

- **Front page**: a globe of the Earth at night, made of dots. Tap it and its lights form the words. It shows when the site is opened, not when moving between pages.
- **Market environment**: the Nasdaq 100 and S&P 500 against their 10 and 21 EMA and 50 and 200 SMA, with distribution and follow-through days, beside the 11 sectors against SPY.
- **Setups**: the top 10 swing stocks, and every O'Neil setup (base breakouts, pullbacks, RS line highs) and Qullamaggie setup (breakouts, episodic pivots, momentum leaders, inside days).
- **Leading & lagging**: the strongest and weakest sectors and stocks against SPY over 3 months.

The lists have not been tested for profit. They are for finding charts, not for signals.

## How it works

- `monitor/data.py` downloads, `calc.py` holds the shared maths, `market.py` reads the indexes, and `stocks.py` finds ratings, buy points, setups and the lists.
- Yahoo limits how fast prices can be downloaded, so a build pauses and retries. During market hours a failed build is skipped and the last page stays up.
- Yahoo sometimes has no daily prices for a day that did trade (22 December 2026, for one). Such a day is rebuilt from hourly prices.
- Volume during the day is scaled up to a full day by `VOLUME_CURVE` in `calc.py`, which was measured on Yahoo's own figures.
- `web/opening.js` draws the front page. `web/globe.bin` holds the globe's 232,556 dots in the format described there, and `web/type.json` the shapes of the letters.

## Credits

- Charts: [TradingView Lightweight Charts](https://github.com/tradingview/lightweight-charts) (Apache 2.0), copied into `web/vendor/`.
- City lights: [Light Every Night](https://worldbank.github.io/OpenNightLights/wb-light-every-night-readme.html), World Bank (CC BY 4.0), measured by NOAA's satellites. They were thinned out and turned into dots.
- Coastlines: Natural Earth. Mountains: NASA. Letters: Geist (SIL Open Font License).
