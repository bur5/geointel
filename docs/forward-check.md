# Forward check: scoring published forecasts against what happened

Written 2026-11-28, before any forecast was scored (Fable round 5, 3.1 step 4 and 3.5). This
is the only check that cannot be spoiled by knowing the outcome: the forecasts are stored
before the events happen.

## What is stored
The first published forecast of each calendar month, unchanged, on the `risk-data` branch:
`forward/YYYY-MM-risk.json` (base model) and `forward/YYYY-MM-signals.json` (with news,
markets, ministries and other signs). Daily copies also stay under `history/`. The first
stored month is December 2026.

## What is scored
- **Horizon:** the 1-month probability.
- **Window:** from the publication day to the same day of the next month.
- **Events and their truth:**
  - internal and interstate conflict, onset and continuation: UCDP Candidate monthly
    events (25+ deaths in the window for onset is too high for one month; the monthly
    target is **any state-based death** in the window for a country at peace, and **any
    continuing fighting** for a country at war); the yearly UCDP release later replaces the
    Candidate data when the two disagree;
  - major earthquakes: USGS (M6.5+, as in the model);
  - tsunami: NCEI;
  - coups: Cline Center releases (scored once the year's release is out).
  Protests and political crises are scored only if a source for their truth after 2020
  passes its own check.

## Metrics and decision
- Brier skill score of the published (signals) forecast against the base forecast stored
  the same day, and of the base forecast against the primary reference (rate for the known
  state), per type, with intervals over countries and months.
- **First reading: not before 1 June 2027** (six stored months). Before it, nothing about
  signals is decided from the stored forecasts.
- Signals are kept as probability multipliers only if, at the first reading with at least
  20 events of the type, their skill over the base forecast is above zero and the interval's
  upper end is above zero (replaced on 2026-11-28 by the lower end, see the amendment
  below); otherwise they are shown as observations without changing the
  probability. Types with fewer than 20 events wait for later readings.
- Every reading is logged in `docs/backtest-rules.md` with the stored months used.

## Amendment of 2026-11-28 (before any reading; Fable round 6, findings 3, 4 and 7)
Written before any stored forecast was scored. It replaces the parts of the text above
that it names; the text above is kept as written.

1. **One event definition for conflict.** The truth for internal and interstate conflict in
   a 1-month window is **at least one state-based death** in the window (UCDP Candidate,
   replaced by the yearly release where they disagree), for a country at peace and for a
   country at war alike. This is the ViEWS definition and gives enough events.
   The 1-month conflict number published until now is not a forecast of that event: it is
   the yearly chance of 25+ deaths split over twelve months. So:
   - months stored **before** a monthly conflict model built for this event is accepted are
     scored for conflict **only** as signals against base (both forecasts carry the same
     mismatch, so their difference is still informative); their observed/expected ratio is
     not read as calibration;
   - the monthly model (rules in `docs/backtest-rules.md`, written before its run) must
     predict exactly this event; from the first month it is published, conflict is scored
     in full.
2. **The signals test uses the lower end.** Signals are kept as probability multipliers only
   if, at a reading with at least 20 events of the type, their skill over the base forecast
   has an interval whose **lower** end is above zero. Otherwise they are shown as
   observations without changing the probability.
3. **Start month.** The first stored month is **December 2026** (the first published
   forecast of 1 December 2026). November 2026 is not stored and not scored.
4. Interstate onset has no published number (shown as a status since 1.19.0). Its base
   forecast is still stored and scored as a check of the model, not of the site.
