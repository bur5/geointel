# History of foreign-ministry travel advisory levels

`cache/mfa_history.json` on the `risk-data` branch holds the travel advisory level that the
US State Department and the UK FCDO had in force on the 1st of each month, 2018-01 to
2025-12. It exists to test, on the past, the rule "ministry advice raises GeoIntel's danger
level by at most one step" (Fable review, round 5).

Built by `.github/workflows/mfa-history.yml` with
`python -m geointel.risk.sources.mfa_history` (`us`, `uk`, `combine`). A push to the
`mfa-archive` branch builds the file without storing it; a manual run (workflow_dispatch)
stores it in `risk-data` (in the `risk-snapshot-main` concurrency group, so it never writes
at the same time as the daily pipeline).

## Format

```json
{"version": 1, "built": "YYYY-MM-DD",
 "us": {"ISO3": {"YYYY-MM": level}},
 "us_other": {"ISO3": ["YYYY-MM", ...]},
 "uk": {"ISO3": {"YYYY-MM": level}},
 "uk_covid": {"ISO3": ["YYYY-MM", ...]},
 "coverage": {"us": {...}, "uk": {...}},
 "notes": ["..."]}
```

Levels are 1–4. **A missing month means "not known", never level 1.** `coverage` lists the
snapshots used, months without a snapshot, how many values were observed directly or
bridged, the level distribution, labels that could not be mapped to a country and, for the
UK, which countries were processed.

## Sources

Both come from the Internet Archive's Wayback Machine. Requests are sequential with a 1 s
pause, retried with backoff (15, 30, 60 s) and stop at a time limit. The CDX API lists the
captures; each capture is fetched raw (`/web/<timestamp>id_/<url>`). Downloaded pages are
treated as data only.

### United States (all countries)

The summary table at
`travel.state.gov/content/travel/en/traveladvisories/traveladvisories.html` (until August
2025) and `travel.state.gov/en/international-travel/travel-advisories.html` (from July
2025). Every row gives the country, the level and the date the advisory was last issued.
Three layouts are parsed: 2018 ("4: Do not travel", ISO dates), 2018–mid-2025
("Level 4: Do Not Travel", "February 14, 2021") and the late-2025 redesign ("Date Issued",
MM/DD/YYYY). One capture per month is used (the first one of the month that parses, up to
three tries).

Method: a capture taken on day T that shows level L issued on day U proves the level was L
from U to T. A month start inside such an interval gets L ("direct"). A month start between
two observations with the same level no more than 200 days apart gets that level
("bridged"). Otherwise the month stays missing (for example when the level changed between
two captures and the exact day is not visible).

Names are mapped with `resolve_country_name` plus a few US labels
(`US_ALIASES`): "Israel, The West Bank and Gaza" counts for Israel only; "Mainland China,
Hong Kong & Macau" for China; territories outside the country universe (Hong Kong, Macau,
Aruba, ...) are dropped. If several rows map to one country, the highest level is kept.
Rows without a level ("Worldwide Caution", the 2020 global health advisory) are skipped.
Some countries were listed with the level "Other" (advice by region only, no country level:
Israel, Mexico and China in 2023–2025, for example). Those months are not in `us`; they are
listed in `us_other` (same interval method), so they are not mistaken for archive gaps.

Limits: the four-level system began on 2018-01-10, so 2018-01 has no US value. Levels are
as published, including the COVID-19-driven levels of 2020–2022 (most of the world at
level 3–4 for health reasons); the table gives no reason, so they cannot be separated.

### United Kingdom (subset of countries)

The page `www.gov.uk/foreign-travel-advice/<country>` (summary page; since 2023 "Warnings
and insurance"). The level is derived from the wording:

| Wording on the page | Level |
| --- | --- |
| advises against all travel to the whole country (`<country>`, "the whole of <country>") | 4 |
| advises against all but essential travel to the whole country | 3 |
| advice against travel to named parts only | 2 |
| none of the above | 1 |

Advice for "the rest of <country>", "all other regions" or "<country> except ..." covers
the whole country only together with the advice for the named parts, so it counts at the
milder of the two: Mali 2018 (all travel to the north, all but essential travel to the rest
of Mali) is 3; Burkina Faso 2020 (all but essential travel to Ouagadougou, all travel to
the rest) is also 3. Lists after "advises against all travel to:" are read item by item.
Sentences such as "no longer advises against" are ignored. A page that is not a travel
advice page (error pages, captures without a title) gives no value. The build log prints,
for every change of level, the sentences it was derived from.
`uk_covid` lists months whose whole-country level rests only on COVID-19 wording; `uk`
keeps them as published so the two ministries are treated alike.

Cost control: GOV.UK has one page per country, so fetching every month of every country
(about 20 000 pages) is too slow for the Wayback Machine. Per country the CDX API gives one
capture per month; every third capture is fetched, and where two fetched captures differ
(or are more than 200 days apart) the captures between them are bisected until the change
is pinned to adjacent captures. Captures between two fetched captures with the same level
take that level. Month starts then get a value when a capture was taken that day or the
captures on both sides agree (no more than 200 days apart).

Countries are processed in this order: those at UK level ≥ 3 on the build date (live GOV.UK
content API), then 30 others chosen at random with a fixed seed (2025), then all remaining
countries while the time limit allows (65 minutes for a push run, 300 minutes by default
for a manual run). `coverage.uk.subset`, `countries_done` and `subset_done` record what was
covered. The renamed pages of North Macedonia (`macedonia`) and Eswatini (`swaziland`) are
merged with their current addresses.

## Known gaps

- US 2018-01 (system not yet in place); the first value is 2018-02 (from the March 2018
  capture, whose rows were issued on 2018-01-10).
- US countries missing from the summary table before its late-2025 redesign: Monaco, San
  Marino, Palestine (covered by the "Israel, the West Bank and Gaza" advisory, counted for
  Israel only); a few others appear later (Liechtenstein). Israel, Mexico and China have
  "Other" months (`us_other`).
- Months where the Wayback Machine has no readable capture, or where the level changed
  between two captures — listed in `coverage.us.months_without_snapshot` and visible as
  missing months.
- UK: countries outside the processed set have no UK series; the Wayback Machine captured
  some country pages only every few months, so some UK months stay missing.
- Wording-based UK levels can misread unusual sentences; the level distribution and the
  sample histories in the build log are the check.
