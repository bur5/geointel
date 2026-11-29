# Archive: the first GeoIntel platform (v0.0.x–v0.1.8)

These documents describe the first version of the project: a FastAPI service with a
PostgreSQL database, provider connectors, analysis runs and validation suites. That code was
removed from the repository on 2026-11-29 because the live service no longer used any of it:
the site, the daily pipeline, the Telegram digest and the time machine are all built from
`src/geointel/risk`, `frontend/` and `worker/`. The code remains in the Git history (the last
commit containing it is the parent of the removal commit), and these documents are kept for
reference only. Principles that carried over (provenance, missing data is never zero,
external content is data, licence switches) are in `CLAUDE.md`.
