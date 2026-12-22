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
| List lengths, scan rules, averages, distribution day rules | `monitor/settings.py` |
| The 41 sector ETFs | `sectors.csv` |
| How the swing score is weighted | `swing_list` in `monitor/stocks.py` |
| Update times | `.github/workflows/update.yml` |
| Look and behaviour of the page | `web/` |

- `monitor/data.py` downloads, `calc.py` holds the shared maths and the race against SPY, `market.py` the market page, `stocks.py` ratings, buy points and scans.
- Colour has one meaning on the page: pink is a rise or ahead of SPY, purple is a fall or behind it. Everything else is black, white or grey. The colours are at the top of `web/style.css`.
- Leading is ahead of SPY since 3 months ago and still gaining over the last 10 days, weakening is ahead but slipping, improving is behind but catching up, lagging is behind and still falling back.
- Yahoo limits how fast prices can be downloaded, so a build pauses and retries. During market hours a failed build is skipped and the last page stays up.
- Volume during the day is scaled up by a rough curve of how much normally trades by that time.
- The swing list has not been tested for profit. It is for finding charts, not for signals.

Charts use [TradingView Lightweight Charts](https://github.com/tradingview/lightweight-charts) (Apache 2.0), copied into `web/vendor/`.
