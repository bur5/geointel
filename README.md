# GeoIntel

A live geopolitical and natural-hazard risk service: https://bur5.github.io/geointel/
(RU/EN). Every country, its regions, and scenarios for the main flashpoints, with honest
accuracy figures checked on history.

## How it is built
- **Daily pipeline** (`.github/workflows/risk-pipeline.yml`, `python -m geointel.risk`):
  downloads public sources, builds `risk.json`, `signals.json`, `scenarios.json` and the
  regional files, runs the daily oddity and source checks, and publishes them to the
  `risk-data` branch (`latest/`, daily copies in `history/`, the forward-check copies in
  `forward/`).
- **Site** (`frontend/`, Vite + TypeScript, no framework): a static site on GitHub Pages
  built from the published data.
- **Telegram digest and AI assistant** (`worker/`, a Cloudflare Worker; the digest is sent
  once a day at a fixed time, see `docs/telegram-digest.md`).
- **Time machine** (`.github/workflows/backtest-base.yml`, `python -m geointel.risk
  backtest-base`): every model choice is checked on past years by rules written before the
  run (`docs/backtest-rules.md`); the 2021–2025 control period opens only in a protected job.

## Documents
- `docs/RISK_ENGINE.md` — event types, sources and the snapshot format.
- `docs/backtest-rules.md` — the time-machine rules and the log of every run.
- `docs/forward-check.md` — scoring the published forecasts against what happened.
- `docs/model-changelog.md` — every change that can move a published number.
- `docs/archive-v0/` — the first platform (FastAPI + PostgreSQL), removed in 2026-11.

## Local checks
```sh
python -m pip install -e '.[dev]'
ruff check . && ruff format --check . && pytest
cd frontend && npm ci && npm run build && npm test
```

Secrets (API keys, tokens) live only in GitHub Secrets and the Worker's settings.
Source licences: ACLED/CAST and Metaculus are personal-use only and can be switched off;
ACLED data is never sent to an LLM.
