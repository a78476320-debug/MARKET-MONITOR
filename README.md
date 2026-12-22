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
| List lengths, swing rules, averages, distribution day rules | `monitor/settings.py` |
| The 41 sector ETFs | `sectors.csv` |
| How the swing score is weighted | `swing_list` in `monitor/stocks.py` |
| Update times | `.github/workflows/update.yml` |
| Look and behaviour of the page | `web/` |

- `monitor/data.py` downloads, `calc.py` holds the shared maths and the comparison with SPY, `market.py` the market page, `stocks.py` ratings, buy points and the lists.
- Colour has one meaning on the page: pink is a rise or ahead of SPY, purple is a fall or behind it. Everything else is black, white or grey. The colours are at the top of `web/style.css`.
- Four pages: Home (an index chart that draws itself beside the 11 sectors as bubbles), Market, Stocks, and Leading and lagging.
- Leading is ahead of SPY over the last 3 months, lagging is behind it. A bubble above the line is leading, and a bigger one is further ahead or behind. Point at the index chart to see any earlier day.
- Yahoo limits how fast prices can be downloaded, so a build pauses and retries. During market hours a failed build is skipped and the last page stays up.
- Volume during the day is scaled up by a rough curve of how much normally trades by that time.
- The swing list has not been tested for profit. It is for finding charts, not for signals.

Charts use [TradingView Lightweight Charts](https://github.com/tradingview/lightweight-charts) (Apache 2.0), copied into `web/vendor/`.
