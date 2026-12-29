# GeoIntel model changelog

Every change that can move a published probability gets a new `MODEL_VERSION`
(`src/geointel/risk/__init__.py`), an entry here, and a before/after report.

## 1.26.0 (2026-12-24): data errors found by the audit of 24 December
Before/after with the list of countries: `docs/data-fixes-2026-12-24.md`.
- **Germany's level is read from the text of its pages** (moves "for visitors" and the map
  colour). The open data flags mark only a formal warning; without a flag the level was 1, also
  where the ministry writes "wird dringend abgeraten". Rule and its checks:
  `docs/germany-advice-rule.md`. Map colour: Bahrain and Kuwait 1 → 3, Eritrea 2 → 3, United Arab
  Emirates, Qatar, Oman and Morocco 1 → 2. "For visitors" only: Israel, Cuba, DR Congo, Nigeria,
  Venezuela 2 → 3; Uganda, Guinea, Indonesia, Rwanda, Tajikistan 1 → 2. A page that was not read
  and has no flag is "no data": it is left out of the median and the country page says so. The
  same now holds for a UK page without its `alert_status` field.
- **Ministries' levels that were lost** (moves "for visitors" and the map colour). Country names
  are matched in more spellings, only for travel advice; the US list is completed from the
  public summary table. Back: the US level of 7 countries (Mexico, Kyrgyzstan, Bahamas, Monaco,
  Nauru, San Marino, Sao Tome and Principe) and the UK level of 7 (North Korea, Bahamas, Nauru,
  St Kitts and Nevis, St Lucia, St Vincent and the Grenadines, Sao Tome and Principe). One map
  colour changes: North Korea 4 → 3 (US 4, UK 3, Canada 4, Germany 3 by its text; lower median 3).
- **A ministry that becomes known is not a raised warning.** The sign "travel advice raised in 30
  days" (`advisory_raised`) read a missing level as 0; from 26 December it would have lit for the
  Bahamas, Monaco, San Marino, Nauru and Sao Tome. Only ministries known in both periods count.
- **A capital cut out of its province is a region of its own** (moves regional levels and
  regional frequencies). Shapes were read without their holes, so every event in Kyiv, Damascus,
  Sanaa, Bamako, Niamey, Addis Ababa, Moscow and about 50 other cities was counted in the province
  around, and the city itself showed level 1. On 24 December all 334 located deaths of Kyiv and its
  oblast stood in the oblast. New regional levels appear with the first run after the merge.
  Regions of a country no longer share a name ("Kyiv" twice → "Kyiv Oblast" and "Kyiv"); 33
  countries had twins. Population by region is rebuilt separately (workflow "popgrid-build"):
  until then Brussels has none. No country probability changes.
- **Cyclones by region use the whole path** (moves regional frequencies and regional levels):
  a region is hit when the 90 km/h wind zone of GDACS touches it (60 km/h where the storm had no
  stronger wind in the country), instead of the region nearest to the storm's last point. Ian
  2022: Virginia → Florida, South and North Carolina, Georgia. An active alert covers the regions
  of the storm's strongest wind zone; regions with weaker wind get one level less. Until 95% of a
  country's storms have a path, its list is withheld. No country probability changes.
- **A day without the source is not a day without the sign** (moves the strength of automated
  signs after a failure): the rule "active on 3 of the last 5 days" skips days on which the
  source did not answer and looks up to ten days back.
- **Tsunami deaths** are the deaths from the wave; the toll with the earthquake is shown apart.
  15 of 37 "red" tsunamis stay red. No probability changes: every event still counts.
- No change of numbers: changes caused by a silent source are marked (`source_gaps.py`).

## 1.24.0 (2026-12-23): fresh fighting on the country's territory
- 25+ deaths in state-based fighting at home in 12 months (GED + Candidate) give at least level
  3, also before the yearly UCDP release lists the conflict. Never level 4, never lowers a level.
- Rule written before the run (`docs/backtest-rules.md`), time machine run 51450995386, control
  period closed. Share with 25+ more deaths in the next 12 months, fresh fighting against quiet
  countries: 52% (41–62%) against 2.4% on 2000–2015; 62% (46–79%) against 1.6% on 2016–2020.
- **Events at sea are not fighting at home.** GED events in international waters, or more than
  12 nautical miles from any land, no longer count for the country, its regions or other
  violence. One event is corrected by hand with a source: the Iranian frigate sunk off Sri Lanka
  on 4 March 2026, which GED places next to Colombo (Colombo stood at level 3 because of it).
- On the data of 23 December the model level rises in Saudi Arabia (1 → 3; the map already
  showed 3 from the ministries) and Ghana (2 → 3). Lebanon, Chad, Mexico and Venezuela also meet
  the rule but were at 3 already.
- Known gaps: large lakes far from the shore count as sea (Lake Chad, Tanganyika: 154 deaths
  since 1989). 1,000+ battle deaths at home without a yearly record still give 3, not 4
  (Lebanon, about 4,600 in 12 months): the next rule to write and check.

## 1.23.0 (2026-12-10): fewer false alarms from news signs
Site audit of 10 December (finding B2): "Putin's special envoy uses AI to prepare a deal with
Ukraine" was classified as "embassy evacuations" (last stage, LR 4) and, pooled with two
unrelated stories (an ambassador summoned, a border closed), counted as confirmed by three
outlets; Russia's internal-conflict probability rose from 22% to 33%. New rules
(`src/geointel/risk/news_rules.py`), applied to new headlines and to the 30-day cache:
- **Context.** Last-stage signs (embassy evacuations, airspace closures, field hospitals,
  removed markings) need their own words in the headline (EN, RU, UK, FR, ES/PT/IT, DE and a
  few more). Headlines about talks, deals or a ceasefire give no sign of war preparation unless
  they also report violence or a threat. Telegram keyword counts ignore troop and evacuation
  words in posts about talks.
- **Duplicates.** Links are compared without tracking parameters, port and `www.`; near-identical
  headlines within three days are one story. `reports` counts stories, `outlets` outlets.
- **Corroboration.** A last-stage sign from the news counts only with two independent outlets or
  an official source (government, UN, NATO, EU, OSCE). Otherwise it is shown as "awaiting
  confirmation" (status `normal`, `unconfirmed: true`) and moves no probability or alert level.
  Each news sign carries `confidence`: low (one outlet), medium (two or more), high (official).
- Replay on the 10 December data: Russia internal conflict 1 year 33% → 20% (base 22%; the
  remaining signs include de-escalation); 25 of 689 cached entries dropped; alert level yellow →
  green in BIH, CHN, DNK, EST, LVA, PRK, SAU (approximate replay without the persistence step).

## Pipeline, 2026-12-10 (no model change): Telegram digest at one fixed time
- **One send a day at 17:00 UTC** (09:00 in Los Angeles / Tijuana in winter, 10:00 in summer).
  The retries at 13:00–16:00 UTC made the arrival time drift by hours and on 10 December sent
  the previous day's digest at 16:00 (the run finished at 17:30). The Worker now sends at one
  time only: today's digest; or yesterday's if it arrived after yesterday's send (with a note),
  so each digest is sent exactly once; or a short "данные не обновились" note when the digest
  was already sent or is older than 36 hours. `digest.json` carries `generated_at`.
  How to change the time: `docs/telegram-digest.md`. Logic in `worker/morning.mjs`, with tests
  run in CI.

## 1.22.1 (2026-12-09): the monthly model on its own line
- 1.22.0 put the monthly model in place of the 1-month number of internal conflict. Its event
  is any death in state-based fighting, internal or interstate, so Ukraine read "internal
  conflict will start within a month: 98%" (the deaths are from the interstate war). The
  monthly model is now published per country as `monthly_conflict` and shown as its own card
  ("Fighting this month"); the old 1-month split of the yearly internal-conflict number is
  withdrawn (hidden horizon), as the rule of 1 December replaced it.

## 1.22.0 (2026-12-09): decisions of the 1 December time machine run
- **1-month internal conflict = the monthly model** (adopted 1 December: Brier skill +0.28 on
  2016–2020 against the yearly-state rule). Its event is "at least one death in state-based
  fighting in the month" (UCDP GED), so the number carries `horizon_events` and the page says
  so; the horizon check skips it. Counts come from the full GED (recomputed with each GED
  release, `CELLS_VERSION` 5); the state is the deaths in months m-2 .. m-4 (GED + Candidate).
  Forward copies from January 2027 carry the new 1-month number.
- **A minor ongoing internal conflict gives level 3** (was 2): such country-years had 25+
  deaths of any type in 83–89% of cases, above level 3 (experiment D, decision (b)).
- **Coup "elevated" is information only**: it did not hold on 2016–2020 (2.3% against 1.3%,
  intervals overlapping). Economic-crisis "elevated" held and still gives level 2.
- **Other deadly violence** (decision (a); rule written 2026-12-09 before it was built):
  deaths between armed groups and against civilians in 12 months, 25+ give at least level 2,
  250+ at least 3, never 4. Checked once on the time machine before release (log).

## Pipeline, 2026-12-08 (no model change): health check fixes
- **Headlines when GDELT refuses.** On several days all six GDELT DOC queries got 429 from the
  shared GitHub runners and no headlines came in. With fewer than 150 GDELT headlines, ten world
  news feeds (BBC, Al Jazeera, DW, France 24, NPR, Kyiv Independent, Meduza, UN News, ERR,
  Euronews) are read and their headlines go through the same classifier. A run with no
  headlines at all is now a failed fetch (the cached signs stay), not an "ok" with nothing.
- **Military aircraft compared at the same time of day.** GitHub starts the daily run anywhere
  between 02:00 and 23:00 UTC, and daytime counts against a night-time baseline read as a
  build-up (8 December: Baltic "7 aircraft, normal 1"). The baseline now uses only snapshots
  taken within three hours of today's. adsb.lol is asked first (airplanes.live answers 403
  since late November); the source label says so.
- **Oddity checks.** Countries whose only events are 30+ years old (Moldova 1992) no longer
  count as "different records" from countries with none; a risk that started (onset → active,
  Papua New Guinea humanitarian crisis, 5 December) is a change of state, not a jump.
- **Morning digest.** GitHub started the 02:17 UTC run at 10:00–13:00 UTC; on 8 December it
  finished after the 13:00 send. The Worker now retries at 14:00 and 15:00 UTC and sends the
  latest digest with a note at 16:00 UTC; with an optional token (GH_DISPATCH_TOKEN, set by the
  Owner) it starts the data run itself at 09:00 UTC. Every scheduled slot stops if today's
  snapshot is already published.

## Pipeline, 2026-12-05 (no model change): morning digest at a fixed time, more news in it
- **More news in the digest.** It reported a sign only on the day it switched on; a sign that
  stays active for days (strikes on Kyiv, troop movements) carries a new headline each day, and
  those were never reported, so the digest shrank to 0–3 items. Now a dated news item from the
  last two days is reported unless it was reported on an earlier day (a three-week log of
  reported items is kept in `cache/digest_sent.json`); the most widely reported come first.
- **Headlines are fetched before the Russian-media timelines.** Both use GDELT DOC's rate
  limit; with the timelines first the headline fetch got 429 answers and no headlines on
  several days (e.g. 5 December: 0 headlines).
- **Fixed time.** The data run moves to 02:17 UTC with a catch-up slot at 08:47 UTC (it stops
  if today's snapshot is already published). The digest is built every day (also on quiet
  days) and published; the Cloudflare Worker sends it at 13:00 UTC (05:00 in Tijuana in
  winter, 06:00 in summer), once a day, with a note if today's digest is not ready yet.

## 1.21.0 — 2026-11-29 (owner's decisions on Fable round 7: public file, visitors' label, big countries)
- **The published risk.json and signals.json carry only the numbers the site shows.**
  Interstate-war onset (status only), coups and economic crises (group only) and every hidden
  horizon lose their probabilities in the public files; the display fields stay. The full
  model output is written to `internal/` and kept only in the forward-check copies
  (`forward/`), so the model can still be scored.
- **"For visitors" says whose assessment it is**: the US, UK, Canadian and German ministries,
  for their own citizens; the reasons found in their texts are listed and a wide spread of
  opinions is shown as a range. German advice about parts of a country now gives 2 for the
  whole country (it gave 3), as the UK "parts" advice already did.
- **Big countries**: next to the country level the site shows "in some regions up to N
  (M% of the population)" on the country page, the map tooltip and the side panel.
- **Daily invariants** (Fable round 7, 3.4) now run in the pipeline: their results go into
  signals.json and the oddity list.

## 1.20.2 — 2026-11-29 (Fable round 7: intensity, onset vs continuation, advice bounds)
- **Conflict intensity** is the latest UCDP yearly value raised to war where GED shows 1,000+
  state-based deaths in the last 12 months; a conflict with no known intensity is no longer
  read as minor (level 3, "intensity not yet known"). Deaths on the territory (for "fights
  abroad") count all events, including those located only to the country.
- **"Will start" and "still going on"** (the same field means different events for countries
  at peace and at war) are no longer mixed in rankings, the typical-country median and the
  "any member of the bloc" figure.
- **Advice bounds** come from the map colour: a country coloured 4 never gets relocation or
  travel advice below 3; the "+1" ceiling is counted from the map colour.

## 1.20.1 — 2026-11-29 (audit of how numbers become levels and advice)
An audit agent re-ran every rule that turns a number into a level, advice or text on the live
data. Backend fixes (frontend fixes in the same release):
- **Coups and economic crises no longer set the danger level from their hidden probability.**
  They are shown as a group since 1.17.0; now "elevated" (≥2× the world average) gives level
  2 and "background" gives none, and the driver carries the group, not the percentage. Before:
  12 countries had their level set by these alone (Guinea-Bissau 3 from a 16.6% coup chance;
  Belarus, Gabon, Kazakhstan, Kuwait, PNG, Suriname, Tuvalu 2).
- **The 12-month figure is the yearly probability**, not max(yearly, 12 × monthly): the monthly
  value is the yearly one split over twelve, so ×12 only inflated it (Djibouti and Zambia
  humanitarian 14.4%/14.9% → shown as 15.5%/16.0% and level 3; Tuvalu 2; hazards at 100%).
- **A drought alert gives a region level 2 at most** (it was 3 for an Orange alert and could
  lift a whole country through the population median).
- **Telegram**: scenarios hidden on the site are left out of the digest; scenarios without an
  exact number report only a change of the word ("unlikely → possible").

## 1.20.0 — 2026-11-28 (owner's decisions on Fable round 6: two assessments, scenarios)
No model probability changes; what is shown changes.
- **Two assessments side by side** (3.9). Every country gets `danger.travel`: the lower median
  of the foreign ministries ("for visitors"), with the number of ministries and the latest
  update date; fewer than two ministries → "no data", never level 1. The map colour
  (`danger.map_level`) is the higher of the GeoIntel level and the ministries' level, and
  `danger.map_by` says which one set it. The GeoIntel level itself (`danger.level`) is not
  changed by the ministries (since 1.19.0). Yemen, Syria, Afghanistan and the other
  countries that fell from 4 to 3 in 1.19.0 are red on the map again, labelled "by the
  ministries' assessment".
- **Scenarios: a word and a range instead of a percentage** (3.2). Ten scenarios are shown
  (`display.shown`; the post-Soviet region first, then the largest world flashpoints); the
  other ten are still computed because scenario trees use them. Each horizon gets a word
  (unlikely below 15%, possible below 50%, likely from 50%) and a range, with the note
  "expert judgement, not checked against history". An exact number is shown only where an
  outside forecast is matched (a prediction market): Ukraine ceasefire, China–Taiwan, US
  guarantees. The weekly Telegram section follows the same rule.
- **Decided for later** (3.3): if the ViEWS forecasts turn out more accurate than the
  monthly model on the comparison, ViEWS is shown on the site as an outside forecast and the
  own model is not made more complex.

## 1.19.1 — 2026-11-28 (silent data error: satellite fire data empty for weeks)
- The four sources flagged as "almost empty" (Fable round 6, finding 5), one by one:
  - **NASA FIRMS — a real failure.** GeoIntel asked for Suomi NPP VIIRS detections. That
    satellite's feed now answers with a header and no rows, and every day since October was
    stored as "no fires", so the fire sign read "normal, 0 a day" in conflict countries: no
    data shown as zero. Now NOAA-20 is asked first and NOAA-21 second; an answer without
    rows is an error; stored empty days are dropped and fetched again; until 14 days of real
    data exist the sign says "no satellite data".
  - **GDELT and GPSJam — false alarm.** They fetch only days missing from their cache, so a
    second run on the same day answers "0 new days" in 12 bytes. Their data runs to
    yesterday. The daily check now judges them by the age of the latest stored day (alarm
    after 3 days) instead of the answer size.
  - **Military aircraft — false alarm.** The answer is a small table of counts per watched
    region (144 bytes is normal; 183 positions were read). It is no longer flagged for size.
    A region without 10 days of observations now shows "too few days observed" instead of
    no sign.
- The signs page says that the effect of signs is not yet checked and that their factors
  are damped (Fable round 6, finding 8).

## 1.19.0 — 2026-11-28 (ministry rule checked on the archive)
- Foreign-ministry advice no longer raises the danger level (it could by one step since
  1.2.0). On the archived US State Department levels for 2019–2020 the rule kept the order
  of levels but did not put more conflicts at levels 3–4 (97.6% either way). The advice is
  shown next to the level.
- Political crisis history, attempt 3 (last): failed (accuracy 169/200 with 20 errors
  allowed; 31 errors, all in leader exits, 12 of them ceremonial heads of state). Political
  crises stay "now, from the news" only.

## 1.18.2 — 2026-11-28 (1-month horizon checked month by month)
- The monthly time machine scored 1-month chances against what happened each month.
  Earthquakes and conflict onsets were right with an even split of the yearly chance.
  Tsunami months were 1.5× more frequent (tsunamis come in bursts after one earthquake): the
  1-month tsunami chance now uses the past number of event-months per event-year.
- News signs: low-relevance items (single incidents, human-interest stories) are dropped.

## 1.18.1 — 2026-11-28 (silent data error: country-level events in one region)
- UCDP GED events located only to a country (precision 6–7) carry the coordinates of the
  country's centre. They were placed in whichever region holds that point: in Ukraine all
  such deaths (72,885 in 12 months) landed in Cherkasy, which showed level 5. They are no
  longer placed in any region (they still count for the country). Found by the design
  review of the country pages.
- "Background" groups show their ratio to the world average and the 2× bar for "elevated".

## 1.18.0 — 2026-11-28 (owner's decisions; Fable round 5)
- Warning signs move probabilities half as far as before (in log-odds: a ×4 becomes ×2)
  until the forward check shows that they help (first reading not before June 2027). The
  evidence strength is still published as `evidence_factor`.
- Telegram digest: chapters by theme (war between states, internal conflicts, protests and
  politics, economy, disasters), duplicates merged, GDACS alerts in Russian, a "more
  information" button that explains each item (generated on request, cached per digest).
- News classifier: personal stories, scams and crimes are not signs of a state's actions.
- Daily source checks (volume drops, empty answers, values out of range) in the oddity list
  and a weekly "source health" section in Telegram.
- Site: the assistant and the signals page no longer quote numbers the site withholds; a
  plain-language summary on top of the Accuracy page; hidden horizons shown as a quiet dash.

## 1.17.0 — 2026-11-28 (Fable round 5: honest measure, fewer false numbers)
- Accuracy page: skill against a simple rule for the known state (onset among countries at
  peace, continuation among countries at war), intervals over countries and years, and the
  2021–2025 control period. The earlier comparison with the world average overstated the
  gains for conflicts and humanitarian crises.
- Interstate war: no per-country probability and no danger level from it (experiment C did
  not pass; owner's decision recorded before the run). Shown: war going on or not,
  preparation signs as observations, one sentence on the world rate.
- Coups and economic crises: shown as "background" or "elevated" (2× the world average or
  more) instead of a percentage.
- 10-year horizon shown only for natural hazards.
- Time machine: site-like check (lag 1), experiments A and B not adopted; monthly forecast
  copies for the forward check from December 2026 (`docs/forward-check.md`).

## 1.16.0 — 2026-11-28 (silent scale error, humanitarian crises)
- INFORM Severity publishes an index on a 0–10 scale and a category 1–5. The danger rule
  "4+ gives level 3" read the 0–10 index as the 1–5 category, so crises of "medium"
  category (index 4–6, e.g. the Dominican Republic) gave level 3. The rule now uses the
  category: 4 (high) or 5 (very high) gives level 3, otherwise 2.
- The country page shows the index "of 10" with its category, rounded dimension scores,
  and the severity band from the category.

## 1.15.0 — 2026-11-28 (Fable round 4, 3.8–3.9)
- "Fighting abroad" from data: a country at interstate war counts as fighting abroad (level 2
  from that war) when UCDP GED records fewer than 25 deaths on its own territory in 12
  months. The hand-written list (USA, GBR, FRA, CAN, AUS) is kept only for days without GED.
- Migration: the change between UN estimates is labelled as the net change in the number of
  natives living abroad (left minus returned and died), not as the number who left.
- Time machine run 7: the ending of the last conflict (UCDP Conflict Termination) did not
  improve onset forecasts on the tuning period and is not used.

## 1.14.0 — 2026-11-28 (protest history after 2020, free path)
- Mass protests 2021 onward from V-Dem's mass mobilisation score, above a threshold
  calibrated on Mass Mobilization 2000–2015 and checked on 2016–2020 by a rule written
  before the run (docs/backtest-rules.md). Used only if the check passes; the source label
  says which years come from the stand-in. **First check failed** (kappa 0.27 against 0.4),
  so the stand-in is off and protest rates stay at 1990–2020.
- Coups: the offset model on top of the hybrid was tried (time machine run 6) and not
  adopted; it was not better on the tuning period.

## 1.13.0 — 2026-11-28 (Fable round 4, 3.2–3.3: regions by population)
- Population per region from the GHSL population grid (epoch 2025, about 1 km, CC BY 4.0)
  instead of cities of 15,000+, so rural people count. Built by a separate workflow into
  `cache/popgrid.json`; without it the old proxy is used.
- Regional conflict levels use deaths per 100,000 as well as absolute counts. State-based
  fighting: 5 = 250+ deaths in 90 days and 2+ per 100,000; 4 = 50+ in 90 days and 0.5+ per
  100,000, or 150+ in 12 months and 2+ per 100,000. Violence between armed groups (cartels)
  and against civilians stops at 4, and reaches 4 only at 150+ deaths and 10+ per 100,000 a
  year; such regions are labelled as armed-group violence, not war.
- A country's level (the level most people live at) counts a region's conflict level only
  for the people within one 0.25° cell of a cell with deaths; the rest of the region counts
  at its other level. Fighting in part of a huge region (Oromia, Amhara) no longer sets the
  whole country.

## 1.12.0 — 2026-11-28 (Fable round 4, priority-2/3 fixes)
- Regional hazard frequencies: each hazard uses one source with that source's own start year
  (USGS for earthquakes, NCEI for tsunamis, GDACS for cyclones, floods, droughts, fires,
  volcanoes). Before, the window began at the earliest year of any source, which
  understated GDACS frequencies, and GDACS earthquakes were added on top of USGS ones.
- Events that hit several countries (cyclones, floods, tsunamis) now count in the nearest
  region of each country; before, they were left out of regional frequencies.
- Risks to foreigners from foreign-ministry texts: whole-word matching ("mines" no longer
  matches "determines"); "crime" and "health" need wording that says the risk is elevated
  (violent crime, outbreaks, poor medical care), not a bare mention.
- Not adopted: counting a one-year lull in a conflict as continuation (time machine run 5,
  worse on validation; see docs/backtest-rules.md).

## 1.11.0 — 2026-11-28
- Coups: chosen on the time machine's tuning period (docs/backtest-rules.md, run 4) among five
  variants. Democracies without coups (V-Dem RoW 2–3, fewer than two coup years in 20) are
  pooled with each other; every other country is shrunk to the world rate with a prior that
  weighs at most twice its own weighted record. Tuning Brier 0.02450 (1.10: 0.02602), log score
  0.1079 (0.1163); validation Brier 0.01418 (1.10: 0.01531).
- 10-year coup forecasts are not shown: they cannot be checked, and a one-year rate extended
  over ten years gave implausible numbers for stable democracies.
- Trained models: covariance from the inverse Hessian; medians for missing values from
  training rows only; no regime type from the future.
- Daily oddity check on the site and in the Telegram digest.

## 1.10.0 — 2026-11-27 (Fable round 4, priority-1 fixes)
- War-preparation signs (posture, mobilisation, personnel, medical, logistics, masking,
  pretexts, intelligence warnings, cyber, airspace closures, Russian-media mobilisation and
  military keywords) apply to interstate conflict only. British reservist news had raised the
  UK's internal-conflict probability to 5.35% and its level to 3.
- Coup groups: the empirical-Bayes prior within a group weighs at most twice a member's mean
  weighted history (it had hit the 400 cap, giving the US, Thailand and Egypt the same ~7.5%).
  The "coup in 20 years" group needs coups in 2+ years, so one disputed episode (6 January
  2021) does not move a stable democracy into it.
- Danger level: the probability of conflict onset (25+ deaths a year, a minor conflict) gives
  at most level 3; level 4 comes from a war being fought. The regional population median lifts
  a country to 4 at most (regions keep their own 5).
- UCDP: Candidate events present in both the cumulative and the latest file are counted once;
  windows are 12 and 3 months (were 13 and 4); type of violence is kept — level 5 for a region
  needs 250+ deaths in 90 days in fighting that involves a state; violence between armed groups
  or against civilians alone stops at 4.
- News classifier: each item has a status (happened / announced / discussed / denied); only
  the first two count; speculation filters also check the quote.

## 1.9.2 — 2026-11-27
- ViEWS blending switched off. On the live run, `main_dich` was 0.77 for South Africa and 0.98
  for Brazil, countries without a UCDP state-based conflict, so its threshold is most likely
  "at least one battle death", not 25 a year. The 1.7.0 blend therefore overstated internal
  conflict onset (Mexico 89%, Brazil 99%) and lifted several countries to danger level 4.
  ViEWS stays on country pages for comparison until the definition is confirmed.
- Humanitarian crises are class B and now give at most danger level 3 (INFORM Severity 4+ → 3).
  They had given 4, which put Cuba, Honduras, Nepal, Uganda and others at "very high".

## 1.9.1 — 2026-11-27
- ViEWS is not blended into internal conflict onset for countries in an active interstate war:
  ViEWS counts all state-based deaths on the territory, so Ukraine showed internal conflict at
  100%. ViEWS is still shown there for comparison.
- GDACS history is cached; only the last two years are fetched daily.
- Political crisis detection: emergencies for weather, disasters or disease are dropped by rule;
  the classifier counts only events that happened (not calls or speculation).

## 1.9.0 — 2026-11-27
- Regional conflict levels recalibrated. The 1.6.0 rule (5+ deaths in 90 days → level 5)
  put 43 countries' regions, including ordinary criminal-violence regions, at the top level and
  lifted 14 countries to 5 through the population median. New rule: 5 = 250+ deaths in the last
  90 days (a war zone now); 4 = 50+ in 90 days or 150+ in 12 months; 3 = 25+ in 12 months;
  2 = 5+ in 12 months.
- UK FCDO: "against all travel to all other regions" counts as the whole country (Ukraine
  was read as level 2).

## 1.8.0 — 2026-11-27
- Mass protests get a base-rate model: Mass Mobilization (Clark & Regan, CC0), country-years
  with a protest against the government of more than 10,000 people, 1990–2020. Countries outside
  the dataset have no estimate. The data end in 2020; the site says so. Class C in the danger
  level (can raise it to 2 at most).
- Political crisis: five-point definition published; probabilities are not computed (no history
  of sufficient quality for all countries 2000–2025). The site shows a "now" view: countries
  where the news reported a crisis event in 60 days (leader exit, early election, impeachment,
  political emergency rule, coup attempt), with the number of outlets.
- New news signs (observations, multiplier 1): leader_exit, snap_election, impeachment,
  emergency_rule, airspace_warning (EASA); migration policy changes are journalled separately.

## 1.7.0 — 2026-11-27
- Internal armed conflict onset uses ViEWS (Uppsala/PRIO, latest monthly run) as the base:
  log-odds mean with weight 0.7 for ViEWS and 0.3 for the GeoIntel model, for countries not in
  an active conflict. ViEWS gives P(25+ state-based battle deaths) per month; the 12-month
  figure lies between the highest month and the union under independence (both ends form the
  range, the point is their log-odds midpoint); 5y/10y extend it as a constant annual hazard.
  The GeoIntel-only numbers are kept (`own_horizons`) and shown beside the blend. Countries
  with an active conflict keep the continuation model; ViEWS is shown for comparison.
  Weights are fixed until there are enough resolved months to fit them (plan, stage 2).

## 1.6.0 — 2026-11-27
- Regional conflicts: UCDP GED (annual, last 3 years) and UCDP Candidate (monthly) events
  located in first-level regions. 5+ deaths in fighting or attacks in the last 90 days → level 5
  for the region; 25+ in 12 months → 4; 5+ in 12 months → 3. These feed the population-weighted
  country level and are named on the country page.
- Coups: V-Dem regime types are parsed from OWID labels (the 1.3.0 grouping was silently off).
- Trained base models (`trained.py`, monthly workflow) with pre-registered forward validation;
  a type is switched on only if it beats the base rate (95% CI of the Brier skill score > 0).
- Canada and Germany travel advice join the US and UK in the foreign-ministry median.

## 1.5.0 — 2026-11-27
- Regional layer (`regional.py`): for every first-level region, how often each natural
  hazard struck it (empirical Bayes across the country's regions), named volcanoes that erupted
  since 1900 (Smithsonian GVP), the highest recorded tsunami wave, and a current level from
  active GDACS alerts located in the region (orange 3, red 4).
- Population per region from GeoNames cities of 15,000+; a country's danger level is at least
  the population-weighted median of its regional levels, and the worst regions are named with
  the share of the population living there — a cyclone in Florida no longer paints Minnesota.
- New files: `regional.json` and light per-country region shapes `regions/<ISO3>.json`.

## 1.4.0 — 2026-11-27
- Warning signs: within a group only the strongest raising and lowering sign count (news,
  Telegram and GDELT often report one event); no single sign moves the odds more than ×10;
  the total is capped by the stage of preparation (×5 without personnel/logistics/final signs,
  ×20 at stage 2, ×100 at stage 3) instead of ×500; the ×1.5 combination bonus and the ×1.25
  persistence bonus are removed.
- Machine-classified news signs count as automated evidence (smaller caps), whatever the sign.
  The classifier must quote the headline and name the country; answers failing these rule
  checks are dropped. "Airspace" now means closures for expected military action only.
- Military aircraft (ADS-B), GPS jamming and radar changes became observations (×1) until a
  with/without test shows they help.
- Official assessments: range mid-points and several judgements are averaged in log-odds
  (the geometric mean of probabilities biased results down).
- Scenario pool: a logarithmic pool is reported next to the linear one; the range is the 90%
  interval of the component mixture with an uncertain sign factor (Monte Carlo) and contains
  both pools.
- Russia–NATO trees: year 1 is calibrated to the monthly profile shown as "1 year"; a
  sensitivity table shows how 5- and 10-year results move with each assumption, and the
  published 5/10-year ranges include these spreads.
- Data freshness: the last successful download of every source is kept across runs and shown;
  sources silent for more than 3 days are marked outdated. IODA requests are retried; Russian
  media timelines are fetched before the headline classifier so GDELT's limit is not spent.

## 1.3.0 — 2026-11-27
- Coups: countries are shrunk towards similar countries — V-Dem Regimes of the World (4 types)
  × coup or attempt in the last 20 years — instead of the world mean, which gave every country
  at least 21% over 10 years. The 10-year horizon mixes in 5% of the world rate as an
  allowance for regime change. Groups with fewer than 8 countries fall back to the world prior.

## 1.2.0 — 2026-11-27
- Absolute danger level 1–5 per country (`danger.py`), separate from the relative trend arrow.
  Severity classes A/B/C with class thresholds on the 12-month probability (1-month ×12 when
  higher); ongoing wars by UCDP intensity; country-scale natural hazards no longer raise the
  level (listed as regional); active UN appeals = level 2 until INFORM Severity is loaded.
- Foreign-ministry advice: lower median may raise the model level by one step, never lowers it;
  gaps of 2+ steps are shown; risks to foreigners listed separately.
- Travel, business and short-stay relocation verdicts are floored by the danger level, so the
  page can no longer say "normal" and "do not travel" at once.
- UCDP: the US campaign against al-Qaida (coded as intrastate, located in the USA) no longer
  counts as internal war on US soil.

## 1.1.0 — 2026-11-27
- Model version written into `risk.json`, `signals.json`, `scenarios.json`.
- Daily archive now also keeps `history/<date>-signals.json` (warning signs per day).
- Russian public procurement source removed (unreachable outside Russia).

## 1.0.0 — 2026-11-26
- State before the review-driven rework (base rates, warning signs, scenarios, trees).
