# Time machine: rules for testing the model on the past (pre-registered)

_Written and committed on 2026-11-27, before any time-machine run, following the reviewer's
plan (Fable, round 4, section 4). Results are judged only by these rules. Changing them later
needs a new dated section here that says why, and the change applies to the next model version._

## What is tested on the past and what is not
| Part | On the past | Why |
|---|---|---|
| Base rates of every event type with a history | yes | the history and its publication dates are known |
| Trained models | yes, on the same data layer | replaces the separate check in `trained.py` |
| Danger level 1–5 without ministries and news | yes | built from base rates and UCDP facts |
| Regional conflict levels (UCDP GED, from 1989) | later (stage 2) | needs event coordinates by month |
| Counter signs (GDELT counts, FIRMS, exchange rates, food prices) | later (stage 2), as a lower bound | archives exist, no knowledge of the future |
| News classified by a language model, Telegram, the curated journal, intelligence statements, Metaculus | **no**, forward only from November 2026 | the model and the journal know the outcome |
| Foreign-ministry advice | later, from archives | needs Wayback / GOV.UK history |
| Scenarios such as Russia–NATO | no | one-off events |
| 5- and 10-year horizons | only indirectly | too few independent windows (see below) |

## Information set (the `as_of` layer)
- A forecast is issued on **1 January of year Y**. The model may read a record only if its
  publication date is on or before that day. All model code reads data through one function,
  `as_of(source, date)`. A test fails if model code opens files or the network directly.
- When old versions of a dataset are not available, publication dates follow these lag rules:

| Source | Data for year Y−k available on 1 January Y if |
|---|---|
| UCDP/PRIO ACD, UCDP GED | k ≥ 2 (annual release in June of the next year) |
| Cline Center coups | k ≥ 2 |
| Powell & Thyne coups | k ≥ 1 |
| Mass Mobilization | k ≥ 2 |
| V-Dem / OWID regimes | k ≥ 2 |
| World Bank, IMF | k ≥ 2 |
| USGS, NOAA NCEI, GDACS, Smithsonian GVP | k ≥ 1 |

- **Poisoned records.** The test data contain records dated in the future with absurd values,
  for example 10,000 coups in 2030. If any of them changes any forecast, the test fails.

## Targets and horizon
- Unit: country × year Y. Main horizon: **1 year** (the event happens in calendar year Y).
- Conflicts are scored separately for **onset** (not active in the last known year) and
  **continuation** (active in the last known year). The last known year is Y−2 for UCDP because
  of the lag, so the model predicts two steps ahead.
- 5 and 10 years: checked only indirectly. (1) Is the yearly risk stable — does the event rate
  in years 6–10 after the issue date match years 1–5? (2) Rolling starts each year 1990–2015,
  labelled "windows overlap, weak evidence". The site says "10-year forecasts are checked only
  indirectly".

## Periods
| Period | Years Y | Use |
|---|---|---|
| Tuning | 2000–2015 | anything may be changed |
| Validation | 2016–2020 | choosing between variants; every look is written to the log below |
| Holdout | 2021–2025 | opened **once per model version**, by a separate workflow that runs only after the owner approves it in GitHub (protected environment `holdout`) |

The model parameters are written to a file whose hash is recorded in the log before the
holdout is opened. Cases used while tuning signs (Ukraine 2014 and 2022) are reported apart,
labelled "used for tuning". Cases without war (spring 2021, Taiwan 2022, Venezuela–Guyana 2023)
are always reported next to them.

## Metrics
- For probabilities, by event type, with onset and continuation apart:
  - Brier skill score and log score against three reference forecasts: the world frequency
    from the training data, "same as the last known year", and archived ViEWS releases
    (conflicts only, from 2023);
  - calibration in 10 bins;
  - AUC-PR for rare events;
  - 95% intervals by bootstrap over countries in blocks of years (1,000 resamples).
- For the danger level (class A drivers only, without ministries and news):
  - **order:** the share of country-years with a class-A event in the next 12 months must rise
    with the level, 1 < 2 < 3 < 4;
  - **band:** for country-years at level 3 from a class-A probability, the observed rate must
    fall in the promised 5–20% band, within its 95% interval.
- For alerts, once counter signs are added: alerts per year worldwide, share followed by an
  event within 3 months, share of events caught at a fixed false-alarm rate (one false alarm per
  country every 5 years), median warning time. The acceptable false-alarm share is set here
  before that stage is run: at most 4 false alarms for every alert followed by an event.

## Decisions
- A change to the base model is adopted only if it improves the validation-period Brier score
  of the type it targets and does not make any other type worse beyond its 95% interval.
- Results, including failures, are published on the "Accuracy" page with the period they
  come from.

## Protest stand-in after 2020 (written 2026-11-28, before the first run)
Mass Mobilization, the truth for mass protests, ends in 2020. V-Dem's expert score of mass
mobilisation (`v2cagenmob`) is used for later years only if it reproduces Mass Mobilization:
- threshold chosen on 2000–2015 so that the stand-in flags as many country-years as Mass
  Mobilization does (no other tuning);
- checked on 2016–2020: accuracy at least 70% and Cohen's kappa at least 0.4, on countries
  that Mass Mobilization covers;
- if the check fails, protest base rates stay at 1990–2020 and the site says so.
The result of the check is logged below and printed by every daily run.

## Rules from 2026-11-28 (after the holdout was opened; Fable round 5)
Written before any run under them.

**Reference.** The primary reference for types split into onset and continuation is the event
rate given the country's last known state, from past data only: how often conflicts start
among countries at peace, how often they go on among countries at war. For other types it is
the world frequency. The old "world frequency" for onset and continuation is kept as a
reference figure only: it is an easy opponent there and overstated the gains reported until
now. Re-scoring the same forecasts against the new reference is logged as "same forecasts,
new reference".

**Intervals.** 95% bootstrap intervals resample countries and years together (world-wide
shocks such as 2020 or 2022 hit many countries in one year).

**Periods.** Variants are chosen on tuning (2000–2015) and confirmed on validation
(2016–2020). The 2021–2025 period, opened once on 2026-11-28, is now a **control**: no
variant is chosen on it; a new version must not be worse on it than the previous one beyond
the interval. One look per version, each logged; the number of looks is shown on the
Accuracy page. New clean material: each newly published UCDP year is opened once by the
protected run with the owner's approval; and monthly snapshots of the published forecasts
from December 2026 are scored forward (rule to be written before the first reading, not
before May 2027).

**Danger level.** The check uses the level that the class-A probability alone would give
(ongoing class-A conflict → 4), not the final level. The order is broken only where the
intervals of neighbouring levels do not overlap. Each level is also checked against its own
band: level 1 below 2%, level 2 2–5%, level 3 5–20% a year.

**Experiments.** At most three experiments with the model a month; each is one run with its
rule written here beforehand. Planned:
- **A. Continuation of a conflict from the world continuation rate** (or strongly shrunk to
  it). Adopted if the continuation Brier on tuning is lower than the current model's and
  validation is not worse beyond the interval.
- **B. Violence below the threshold for onset of internal conflict.** Countries at peace in
  three groups by the last known year: no deaths; 1–24 deaths in state-based fighting; 25+
  deaths in other violence (non-state, one-sided). Onset rate by group, then the current
  model within the group. Same adoption rule, on onset rows.
- **C. Rivalries for interstate war.** Two groups: a country with an active strategic
  rivalry or a deadly interstate clash in a pair within 10 years, and the rest; onset rate by
  group, no regression. Adopted if skill against the primary reference on tuning is above
  zero with its interval and validation is not worse. **Decided by the owner before the run:
  if C is not adopted, the per-country probability of interstate war is removed from the
  site** (shown instead: war ongoing or not, preparation signs, one sentence on the world
  rate, scenarios labelled as expert judgement), and the subject is not reopened until
  monthly data exist.

**Monthly check, regional check, ministry rule (written 2026-11-28, before the runs).**
- *Monthly (1-month horizon).* The yearly forecast is split into months with a constant rate,
  1 − (1 − p)^(1/12), and each month is scored against the event in that month: earthquakes
  and tsunami (dated catalogues), coups (Cline Center months), and internal conflict onset
  (the month a new conflict year reached 25 GED state-based deaths; countries at peace only;
  months after the onset are left out). Reported: observed / expected events (calibration;
  1.0 is perfect) and skill against the reference split the same way. Judgement: the monthly
  numbers are kept as they are if observed / expected lies within 0.67–1.5 on tuning and
  validation; outside that range the split is wrong and a seasonal or clustered split is
  tried next (one run).
- *Regional.* Each region-year gets the level the live rules give from that year's GED events;
  the share of regions with 25+ deaths (any type) next year is reported by level for the
  current rules (1.13.0) and the absolute-only rules before them. Judgement: the order rule
  (no non-overlapping inversion between neighbouring levels). If the current rules break the
  order and the absolute ones do not, the per-capita thresholds are revisited.
- *Ministries (when the archive exists).* For each country-month with a US State Department
  level, the GeoIntel danger level from the base model alone (class-A probability and
  ongoing wars, as in the danger check) is compared with the level after the rule "the
  ministry median may raise the level by at most one step". Outcome: a class-A conflict in
  the next 12 months. Judgement: the rule is kept if the order of levels with it is not worse
  than without it and the share of conflicts at levels 3–4 rises; otherwise the ministry
  advice is shown next to the level without changing it.

**Site-like check and the setup for experiments (written 2026-11-28, before the run).** For
UCDP-based types (internal and interstate conflict) a second setup uses data up to the year
before the target year (lag 1 instead of 2). This is how the site works: the annual UCDP
release for the previous year is out by 1 July, and current months come from UCDP Candidate.
It is slightly optimistic for forecasts issued in January–June. It removes the "same war
counted as onset twice" effect of the two-year lag. Experiments A, B and C are run in this
setup. Comparisons use the same rows for the current model and the variant; "variant vs
current" is the Brier skill score of the variant with the current model as the reference
(above zero: the variant is better), with the interval over countries and years.
Adoption (A and B): the variant's skill over the current model on tuning is above zero, and
on validation its interval's upper end is not below zero. C: the variant's skill against the
primary reference on tuning is above zero with the lower end of its interval above zero, and
on validation the variant is not worse than the current model (upper end of "variant vs
current" not below zero). Group definitions:
- B: country-year at peace by the last known year: "other violence 25+" if GED non-state and
  one-sided deaths reached 25; else "state-based 1–24" if GED state-based deaths were 1+;
  else "none". The current onset rate is multiplied by the group's past onset rate divided by
  the overall past onset rate (years from 1989, data cut-off respected).
- C: "rival" if the country had an ongoing strategic rivalry (Thompson et al. 2021, via
  peacesciencer; rivalries ongoing in 2020 are assumed to continue) or an interstate conflict
  year in the last ten known years; else "other". The onset rate is the group's past onset
  rate (years from 1989).

## Monthly conflict model (written 2026-11-28, before the run; Fable round 6, 3.1 and 3.5)
This is the first experiment of December 2026: experiments A, B and C used November's
three, so it is run on or after 1 December. It also stands in for experiment B with the "group rate" variant: recent deaths are
the state itself, so the country's history is not counted twice.

- **Event.** At least one death in state-based fighting (UCDP GED type 1, best estimate)
  in the country in the calendar month. This is the event of the forward check (amendment of
  2026-11-28) and of ViEWS.
- **Information.** A forecast for month *m* is issued at its start and uses GED months up
  to *m* − 2 (UCDP Candidate for *m* − 1 is not out yet). The final GED stands in for
  Candidate, which is slightly optimistic (Candidate is later revised).
- **State.** State-based deaths in months *m* − 4 … *m* − 2: **0**, **1–24**, **25–99**,
  **100+**.
- **Model.** World rate of the event by state, from all country-months of earlier calendar
  years (from 1990). For the country: (its own events in that state + 24 × world rate) /
  (its own months in that state + 24), from its earlier years. No features, no fitting
  beyond counting; the constant 24 is fixed here and not tuned.
- **Primary reference.** The world rate of the event by the country's last known **year**
  state (25+ GED state-based deaths in year *Y* − 1 or not), from earlier years. Also
  reported, not used to decide: the world-rate-by-month-state model without the country
  term, and the 1-month number the site shows now (the internal-conflict yearly forecast
  split into twelve, site lag).
- **Rows.** Every country-month of tuning (2000–2015) and validation (2016–2020) for
  countries that existed that year. The control period is not looked at in this run.
- **Decision.** Adopted if the skill against the primary reference has an interval with the
  lower end above zero on tuning **and** on validation, and observed / expected events on
  validation lie within 0.8–1.25. If adopted, the site's 1-month conflict number becomes
  this model's number for this event, labelled as such (new version); a yearly number built
  from months is a later, separate step. If not adopted, nothing on the site changes and the
  ViEWS comparison decides what to show.

## Experiment D: the danger level against any deadly violence (written 2026-11-28, before the run; Fable round 6, 3.9)
The second experiment of December 2026, run together with the monthly model on or after
1 December. Question: the country level was checked only against wars involving a state; is
it ordered as well against all deadly violence?

- **Rows.** Country-years of tuning and validation, site-like lag (1 year).
- **Level** (as live): an ongoing class-A conflict gives 4 if state-based GED deaths in the
  last known year reached 1,000, otherwise 2 for an internal conflict (the live rule: such
  conflicts are usually regional) and 3 for an interstate one; otherwise the internal onset
  probability in the bands 2/5/20%, capped at 3; interstate onset sets no level.
- **Truth.** 25+ GED deaths of any type (state-based, non-state, one-sided) in the target
  year.
- **Reported.** Rate by level with Wilson intervals, order violations (non-overlapping
  intervals), share of truth events at levels 1–2, and the country-years held at level 2 by a
  minor ongoing internal conflict with their rate.
- **Decision.** (a) If the order holds on tuning and validation, the country level keeps
  using class-A conflict only. If it does not, the country level will also use other
  violence, as the regional level does (the change is written as a new rule before it is
  built). (b) If the rate of the minor-internal level-2 rows on tuning has its lower Wilson
  bound at or above the lower bound of level 3, a minor ongoing internal conflict gives
  level 3 instead of 2 (it cannot be less dangerous than a 5–20% chance of one starting).

## Comparison with ViEWS (written 2026-11-29, before any run; Fable round 6, 3.3)
Uses the control period, so it runs only in the protected holdout job, with the owner's
approval, as the control look of the next version (one look). Not an experiment with the
model: nothing in GeoIntel is tuned on it.

- **ViEWS forecasts.** The public archive of ViEWS monthly runs (`fatalitiesNNN_YYYY_MM_t01`,
  Uppsala / PRIO, CC BY 4.0). For each issue month the newest model generation is used; its
  first forecast month (the month after the issue month) is scored. The probability is
  `main_dich` (`sc_cm_sb_dich_main` in the 2022 generation). A run issued in month *M* uses
  data up to *M* − 1, so its first target month *M* + 1 has the same information lag as the
  GeoIntel monthly model (data to *m* − 2).
- **GeoIntel.** The monthly conflict model exactly as in its own rule (world rate by state,
  shrunk to the country, prior 24 months), from earlier years only.
- **Truth.** At least one death in state-based fighting in the target month (UCDP GED, the
  newest yearly release; months it does not cover are left out). Also reported, not used
  to decide: the same scores against 25+ deaths in the month.
- **Rows.** Target months 2022–2025 present in both, countries present in both. The
  primary reference (year-state rate) is scored on the same rows.
- **Reported.** Brier and skill of each against the reference; skill of ViEWS with GeoIntel
  as the reference (above zero: ViEWS is better), intervals over countries and years;
  observed / expected for each.
- **Decision** (the owner's decision of 2026-11-28 applied by rule). If the skill of ViEWS
  over GeoIntel has its lower end above zero, the site shows the ViEWS monthly forecast as an
  outside forecast for this event, labelled with its source, and GeoIntel's monthly model is
  not made more complex. Otherwise GeoIntel's own number is shown (if the monthly model was
  adopted) and ViEWS stays a comparison figure.

## Check of the "elevated" label (written 2026-11-29, before the run; Fable round 7, #8)
Not an experiment with the model: it checks a label on the site. Coups and economic crises are
shown as "elevated" when a country's forecast is at least twice the mean, else "background",
and since 1.20.1 "elevated" gives danger level 2. On tuning and validation (current model,
records as in the time machine), the event rate is compared between the two groups. The label
holds if the elevated rate is at least twice the background rate and the Wilson intervals do
not overlap, on both periods. If it does not hold for a type, its "elevated" no longer gives a
level (shown as information only) and the wording on the site is changed to what the rates
support.

## Country level and other deadly violence (written 2026-12-09, before it is built; decision (a) of the 1 December run)

Experiment D showed that the country level misses deadly violence that is not state-based
fighting. The rule, fixed before any code or run:

- **What counts.** Deaths in violence between armed groups and against civilians (UCDP types
  2 and 3): live, in the last 12 months (GED and Candidate); on the time machine, in the last
  known year (the same one-year lag as the rest of experiment D).
- **Levels.** 25 or more such deaths give the country at least level 2; 250 or more give at
  least level 3. They never give level 4: level 4 stays with war-intensity state-based
  fighting. They never lower a level.
- **Together with decision (b):** a minor ongoing internal conflict gives level 3.
- **Check (one run, tuning and validation only, control period closed).** Experiment D is
  repeated with both changes. The rule is adopted if the share of country-years with 25+ deaths
  of any type rises with the level (1 < 2 < 3 < 4 by point estimate) in both periods. If not,
  the 250+ step is dropped and the check repeated once; if it still fails, the rule is not
  adopted and the change log says so. Decision (b) stands either way (already decided).

## Fresh fighting at home (written 2026-12-23, before any code or run)

The country level learns about a conflict from the UCDP yearly release, which appears in the
middle of the next year. A conflict that starts in between is not seen: on 23 December 2026
Saudi Arabia had model level 1 with 25+ battle deaths on its territory in the last known
months, while its Asir region was at level 4.

- **Proposed rule.** 25 or more deaths in state-based fighting (UCDP type 1) on the country's
  own territory in the last 12 known months (GED and Candidate) give the country at least
  level 3. It never gives level 4 and never lowers a level.
- **Rows.** Every country-month 2000-2020. A row is issued at the start of month *m* with GED
  months up to *m* - 2. The yearly release known then: year *Y* - 1 from July, *Y* - 2 before.
  Fresh fighting: 25+ deaths in months *m* - 13 .. *m* - 2 and fewer than 25 in the known
  yearly release. Compared with: quiet (both under 25) and known conflict (yearly release
  25-999).
- **Truth.** 25+ deaths in state-based fighting at home in months *m* .. *m* + 11.
- **Decision (one run, tuning and validation, control period closed).** The site's own band for
  level 3 starts at a 5% chance in 12 months. The rule is adopted if, in both periods, the
  share for fresh fighting has its lower 95% bound (resampling countries) at or above 5% and at
  or above the share of the quiet rows. Otherwise the rule is not built. The limit of 25 deaths
  is the UCDP definition of a conflict and is not tuned.
- **Known weakness.** GED yearly data are cleaner than the Candidate data used live.
- **Clarification (written 2026-12-23 after the first run and the first live preview, before
  the second run).** The preview raised Sri Lanka: a US submarine sank an Iranian frigate in
  international waters off its coast on 4 March 2026 and GED lists the dead under Sri Lanka.
  The rule says "on the country's own territory", so events at sea do not count: GED precision
  7 (international waters), or coordinates more than 0.2 degrees (12 nautical miles, the limit
  of territorial waters) from any land. The same applies to deaths by region and to other
  violence. The check is repeated once with this definition and the same decision rule; the
  distance is a legal limit and is not tuned.

## Month and year for events that come in series (written 2026-12-24, before any code or run)

**Why.** Scenario numbers are yearly; the month is the year split evenly (50% a year is always
5.6% a month), also the day after a strike. The AI council of 24 December
(`docs/panel/2026-12-24.md` on branch `research/panel-2026-12-24`) pointed at this for Iran,
US–Iran, Iraq and Hezbollah. Question: after an event, is the next one more likely in the
coming month than the even split says, and by how much? **The council's numbers and market
prices are not used in any step below**; they are compared with only after the decision.

**Limit of experiments.** The rule of 28 November allows three experiments a month and
December has used them (monthly model, experiment D, fresh fighting). This is the fourth, asked
for on 24 December, and the first on the scenario layer. To pay for the extra look the bar is
higher than usual: two scores, calibration and a check without the two largest units must all
pass.

**Events.** UCDP GED, state-based fighting, at least one death (best estimate), across a border:
- both sides are governments: the unit is the pair of states;
- a government fights a non-state group outside its own country: the unit is
  "government > country where it happened" (Israel > Lebanon, Turkey > Iraq, USA > Pakistan).
Units are formed by this rule only, none is added or dropped by hand. An event-month is a
calendar month with such an event (start date).

**Data.** The session has no access to ucdp.uu.se. A public copy of GED 21.1 (1989–2020) in the
R package `ladata` (github.com/hail2thief/ladata, `data/ged.rda`) is used. Before this rule was
written only its structure, the number of units and the number of rows per period were looked
at, no forecast was scored. The copy is **incomplete**: 176,579 of the 261,864 events its page
names; compared with the project's own counts from the full GED, long conflicts keep most
event-months (India 370 of 431 up to 2025, Israel 251 of 311), Nepal almost none (10 of 116).
Both methods are fitted and scored on the same record. The same check is added to the time
machine so that it runs on the official file; a different answer there overrides this one. The
control period 2021–2025 is not in the copy and is not opened.

**Rows.** A unit-month *t* is **serial** if the unit had two or more event-months in
*t* − 24 … *t* − 1. Only serial rows decide, because only serial scenarios would be changed.
Tuning: issue months 2000–2015; validation: 2016 – January 2020 for the year, 2016–2020 for the
month. Outcomes: an event in month *t*; an event in *t* … *t* + 11.

**Forecasts.** For issue year *Y* everything is estimated from serial rows whose twelve-month
outcome ended before *Y* began.
- *Yearly forecast shared by all methods:* the past share of rows with an event within 12
  months, by number of event-months in the last 24 (2–3, 4–8, 9+), shrunk to all serial rows
  with weight 24. It already knows that the pair is active, as the scenario's expert number is
  meant to; so the comparison is about the split only.
- *Now (reference):* the month is the even split, 1 − (1 − p)^(1/12).
- *Variant T, table:* the month takes the share *s* of the year's hazard, 1 − (1 − p)^*s*;
  *s* = ln(1 − P1) / ln(1 − P12), counted in the past by months since the last event-month
  (1, 2–3, 4–6, 7–12, 13–24), P1 and P12 shrunk to all serial rows with weight 24.
- *Variant H, decay (Hawkes-like):* the monthly hazard is μ + Σ α·β^(age − 1) over event-months
  of the last 24 months; μ, α, β by maximum likelihood on the past one-month outcomes. The
  share *s* is the first month's part of the hazard summed over 12 months without a new event.
  It also gives its own yearly number.
Constants (24 months, two event-months, classes, weight 24) are fixed here and not tuned.

**Decision 1, the month.** The variant with the lower one-month log loss on tuning is taken. It is
adopted only if all of this holds against the even split:
1. Brier skill has the lower end of its 95% interval above zero on tuning **and** validation;
2. log-loss skill has its lower end above zero on tuning **and** validation;
3. observed / expected one-month events on validation lie within 0.8–1.25;
4. without the two units with the most serial rows, both skills on validation stay above zero
   (point estimates).
Intervals resample units and years together (1,000 draws).

**Decision 2, the year.** The chosen variant's own yearly number (T: P12 by months since the last
event; H: its hazard over 12 months) is compared with what the site does now for a pair's past
(`history_component`: share of years with an event, half-life 15 years, here from 1989 and with
years counted from one event, which favours it). Adopted only if Brier skill has its lower
end above zero on both periods and observed / expected on validation lies within 0.8–1.25.

**What changes if adopted.**
- *Month only for serial scenarios:* two or more event-months of the scenario's own event in the
  last 24 months, from a dated list with a public source for each entry. The pooled yearly
  number is not changed by decision 1; only its distribution over the twelve months is. A list
  not checked for 45 days is not used and the even split returns, with a note.
- *Year, only if decision 2 passes:* the series becomes a component in place of `history`, with
  the same weight (0.35); scenarios without a history component get it with that weight.
  Expert numbers are not touched: outdated ones go to the owner as a table.
- All other scenarios keep the even split.
If decision 1 fails, the split stays and the log says so. No second run with other constants.

**Reported, not used to decide.** Observed / expected by months since the last event for the
even split and the variant; the same for units with exactly one event-month in 24.

**Clarification (written 2026-12-24 after the tests on simulated data, before any run on real
data).** On a simulated world with real bursts the check rejected the right split. The yearly
number shared by the methods knew how many event-months there had been, but not how recent they
were: right after an event the split got its share of a year that was too low (month forecast
0.25, observed 0.59), so test 3 failed because of the year and not because of the split.
Therefore:
- the *yearly forecast shared by all methods* is the past share by **months since the last
  event-month** (the five classes and weight 24 of variant T), not by the number of event-months.
  The even split gets the same better yearly number, so tests 1, 2 and 4 become harder and only
  test 3 becomes fairer. No other constant, period or criterion changes;
- the first version (yearly number by the count) is still computed and reported, not used to
  decide: the scenarios' expert numbers do not know when the last event was either, so it shows
  how far the month stays off when the yearly number is outdated.

**Two definitions fixed at the same time (no data needed).**
- *Conditions "30 days in a row"* (Ukraine ceasefire, Hormuz): the event happens on the **30th
  consecutive day**, not on the first, because only then are all conditions met; the window
  counts it if that day falls inside. If no such run is under way on the forecast day, it
  can end inside a 30-day window only by starting that same day, so the first month carries
  one day's hazard (1/30 of a month) instead of a full month. A broken run starts again
  from day 1. (The seven days a coup must hold confirm the event; its date stays the day of
  the coup, as in the coup datasets.)
- *A market is used only if its question is about the scenario's own actor and event.* "Will any
  country leave NATO" is not about the United States.

## Log
- 2026-11-27: rules written; no run yet.
- 2026-11-27, run 1 (model 1.10.0, tuning and validation only; holdout not opened). Validation
  2016–2020, Brier skill score vs the world frequency (95% interval):
  - internal conflict onset +0.38 (+0.28…+0.51), continuation +0.73;
  - interstate onset +0.01 (−0.04…+0.08), 7 events;
  - **coups −0.06 (−0.17…−0.01): the grouped base rate is worse than the plain world
    frequency**;
  - mass protests +0.11 (+0.03…+0.20);
  - earthquakes +0.50, tsunami +0.27;
  - economic crisis +0.00 (−0.02…+0.03);
  - humanitarian onset +0.21, continuation +0.79.
  Danger level: the share of country-years with a war rises with the level in both periods;
  level 3 from a probability gave 19.0% (12.9–25.1%) against the promised 5–20%.
- 2026-11-27, run 2 (coup variants, tuning chooses, validation confirms). Brier skill score
  vs the world frequency, tuning / validation: world prior without groups +0.025 / +0.016;
  regime groups with prior cap 2×, 5×, 10×, 400: −0.028…−0.038 / −0.061…−0.062. The regime
  grouping added in 1.3.0 (to fix "the whole world red" for 10-year coups) makes forecasts
  worse. Run 3 adds world-prior variants with a capped prior strength, so that a country's
  own record counts more without groups.
- 2026-11-28, run 4 (coup variants; choice on tuning). Tuning / validation Brier (log score):
  1.10 groups 0.02602 (0.1163) / 0.01531 (0.0792); world prior 0.02468 / 0.01419; world prior
  cap 2× 0.02461 (0.1127) / 0.01427; **hybrid (democracies pooled, others world cap 2×)
  0.02450 (0.1079)** / 0.01418 (0.0726); offset model on world cap 2× 0.02453 (0.1096) /
  0.01397 (0.0707). By the rules the hybrid is adopted (best on tuning); it also beats 1.10 on
  validation. The offset model was close and was best on validation; it is a candidate for the
  next version, to be judged on tuning again once combined with the hybrid.
- 2026-11-28, run 5 (conflict onset: does a one-year lull count as continuation? Fable round
  4, item 5). Internal conflict, gap 0 / gap 1, Brier (log score): tuning onset 0.03200
  (0.1324) / 0.03108 (0.1331), continuation 0.17975 (0.5472) / 0.18053 (0.5467); validation
  onset 0.03177 (0.1233) / 0.03455 (0.1338), continuation 0.16608 (0.5192) / 0.19424
  (0.5756). Interstate: tuning onset equal by log score, continuation worse with gap 1;
  validation worse. Tuning is mixed and validation is clearly worse, so the rule is **not
  adopted** (gap stays 0). The high Azerbaijan onset probability is better addressed by how
  the last conflict ended (UCDP Conflict Termination), planned separately.
- 2026-11-28, run 6 (coup offset model on top of the live hybrid, L2 20 and 50). Tuning Brier
  (log score): hybrid 0.02450 (0.1079); offset on hybrid 0.02455 (0.1084), with L2 50 0.02454
  (0.1083); offset on world prior cap 2× 0.02453 (0.1096), with L2 50 0.02453 (0.1099).
  Validation: hybrid 0.01418 (0.0726), offset on hybrid 0.01401 (0.0702). The offset model
  does not beat the hybrid on tuning, so by the rules **the hybrid stays**. A trained
  correction for coups is not adopted; for coups, the base rate is as good as we know.
- 2026-11-28, run 7 (internal-conflict onset corrected by how the last conflict ended, UCDP
  Conflict Termination v4-2024; Fable round 4, item 5). Onset Brier (log score), tuning /
  validation: base rate 0.03200 (0.1324) / 0.03177 (0.1233); correction L2 20 0.03263
  (0.1324) / 0.03185 (0.1204); L2 50 0.03254 (0.1326) / 0.03174 (0.1207). Worse on tuning,
  so **not adopted**. The onset base rate stays; the cap from 1.10.0 (an onset probability
  gives at most level 3) remains the guard against "Azerbaijan 28%".
- 2026-11-28, protest stand-in check (rule above, written before the run). V-Dem
  `v2cagenmob` v16, threshold 1.62 matched to the Mass Mobilization rate on 2000–2015
  (9.4% vs 9.6% of country-years). Check 2016–2020: accuracy 79.7%, **kappa 0.27** (needed
  0.4), recall 32%, precision 48%. **Failed**: the stand-in is not used and protest base
  rates stay at 1990–2020. High accuracy here mostly reflects how rare protest years are;
  kappa shows weak agreement. Next free option: none known; the paid option (news
  candidates from GDELT, labelled by a language model, checked by hand) needs the owner's
  approval of an exact sum.
- 2026-11-28, **holdout 2021–2025 opened once** (model 1.16.0, commit abb5ab1; approved by the
  owner in the `holdout` environment; result `models/holdout/2026-11-28-abb5ab1.json` on
  risk-data). Brier skill score vs the world frequency (95% interval):
  - internal conflict onset +0.55 (+0.40…+0.72), 16 events; continuation +0.79; vs "as last
    year": onset +0.14 (−0.04…+0.31), continuation −0.05 (−0.13…+0.02);
  - interstate onset −0.00 (−0.00…+0.00), 22 events: no skill;
  - coups (hybrid) +0.024 (+0.007…+0.047), 36 events; the 1.10 grouping scored +0.027 and the
    world prior cap 2× +0.025 on these years, all within each other's intervals;
  - earthquakes +0.42, tsunami +0.36, humanitarian onset +0.41, continuation +0.80;
  - economic crisis +0.08 (+0.04…+0.12);
  - mass protests: no truth after 2020, not scored.
  Danger level: share of country-years with a war by level 1–4 = 2.1%, 1.4%, 8.1%, 87.9%;
  levels 2–4 in order, **level 1 above level 2** (5 of 239 vs 6 of 437; intervals overlap);
  level 3 from a probability 8.1% (3.3–13.0%), inside the promised 5–20%.
- 2026-11-28, **re-scoring: same forecasts, new reference** (model 1.16.0, run 46125669078;
  second look at the control period 2021–2025, approved by the owner). Brier skill score
  against the primary reference (rate for the known state; world frequency for types without
  states), tuning / validation / control, 95% intervals over countries and years:
  - internal conflict onset +0.01 (−0.11…+0.11) / **+0.21** (+0.09…+0.31) / +0.14
    (−0.12…+0.31); continuation −0.04 / **−0.25** (−0.69…−0.03) / −0.05 (−0.17…+0.04);
  - interstate onset −0.08 / +0.01 / +0.01 (−0.01…+0.01);
  - coups +0.03 / +0.02 / +0.02 (+0.00…+0.06);
  - earthquakes +0.50 / +0.50 / +0.42; tsunami +0.28 / +0.27 / +0.36;
  - economic crisis −0.07 / 0.00 / +0.08;
  - humanitarian onset +0.05 / +0.09 / +0.11; continuation +0.01 / 0.00 / +0.14;
  - mass protests +0.23 / +0.11 / no truth.
  Against the world frequency (reported until now) internal onset was +0.33 / +0.38 / +0.55
  and continuation +0.68 / +0.73 / +0.79: those gains came mostly from the easy reference.
  Danger level, rule from 2026-11-28: no order violations in any period; every level is
  inside its band in every period (control: level 1 2.1% (0.9–4.8%), level 2 1.4%
  (0.6–3.0%), level 3 8.1% (4.5–14.3%)). Onset repeats caused by the two-year lag: internal
  27 of 90 / 13 of 34 / 5 of 16; interstate 2 of 14 / 2 of 7 / 9 of 22 (lists in
  `docs/onset-lists.md`). Wars at levels 1–2 in the control period: Benin and Togo 2022–23
  (spillover from the Sahel), the UK and USA 2024–25 (strikes in Yemen), Kyrgyzstan 2021–22,
  Cambodia 2025.
- 2026-11-28, **site-like check** (lag 1 for UCDP types; run 46134656658). Brier skill score
  against the primary reference, tuning / validation: internal onset +0.03 (−0.05…+0.10) /
  **+0.14** (+0.06…+0.22); internal continuation +0.04 (−0.04…+0.11) / −0.01 (−0.12…+0.07);
  interstate onset −0.01 / +0.01. No onset is counted twice any more (0 repeats). The
  continuation deficit seen with lag 2 (−0.25 on validation) was mostly an effect of the
  two-year gap, not of the model.
- 2026-11-28, **experiment A** (continuation from the world rate; site-like setup): variant vs
  current −0.16 (−0.28…−0.08) on tuning, −0.08 on validation. **Not adopted.**
- 2026-11-28, **experiment B** (onset scaled by sub-threshold violence group; GED 26.1):
  variant vs current −0.53 (−0.97…−0.21) on tuning. **Not adopted.** The multiplier counts
  twice what the country's own record already says; a pooled design was not tried (one run
  per experiment).
- 2026-11-28, **experiment C** (interstate onset by rivalry group). A first run (46134124573)
  lacked the rivalry and GED data because the command did not pass them (a wiring bug, fixed
  in #164); it is not counted. Proper run (46134656658): skill against the primary reference
  on tuning +0.008 (−0.027…+0.015), lower end below zero; validation not worse than the
  current model. **Not adopted.** By the owner's decision recorded before the run, the
  per-country probability of interstate war is removed from the site (1.17.0).
- 2026-11-28, **monthly check** (run 46179379168). Observed / expected events, tuning /
  validation: earthquakes 1.19 / 0.91; tsunami **1.54** / 1.30; coups 0.76 / **0.56**;
  internal conflict onset 0.81 / 1.14. Skill against the reference split the same way:
  earthquakes +0.11 / +0.09, tsunami +0.04 / +0.04, coups +0.00 / +0.00, internal onset
  +0.00 / +0.01. Earthquakes and conflict onset pass the 0.67–1.5 rule. Tsunami (tuning) and
  coups (validation) do not; by the rule a clustered split (event-months per event-year in
  the past) is tried next, one run.
- 2026-11-28, **regional check** (same run; country-centroid GED events excluded, 1.18.1).
  Share of regions with 25+ deaths next year by level 1–5, current rules, tuning: 0.8%,
  21%, 62%, 81%, 95%; validation: 0.7%, 16%, 65%, 94%, 100%. Absolute-only rules: tuning
  0.8%, 21%, 59%, 80%, 96%; validation 0.7%, 16%, 61%, 92%, 100%. No order violations
  under either; the current rules are kept.
- 2026-11-28, **clustered monthly split** (run 46180409054, one run by the rule).
  Observed / expected, tuning / validation: tsunami 1.20 / 0.99 (passes; adopted for
  tsunami in 1.18.2); earthquakes 0.68 / 0.52 (worse than the even split, which stays);
  coups 0.63 / 0.48 (worse; the coup miss comes from the yearly level in 2016–2020, not from
  the split; coups are shown as a group without a percentage anyway); internal conflict onset
  unchanged.
- 2026-11-28, **ministry rule** (run 46193791351; US State Department archive, 2019–2020,
  394 country-years; UK partial). Share of country-years with a class-A conflict by level
  1–4, without / with "the ministry median may raise the level by one step": 0.4% / 0.0%,
  2.5% / 2.3%, 19% / 16%, 95% / 95%; conflicts at levels 3–4: 97.6% / 97.6%; the rule
  raised 60 country-years. The order is kept either way, but the share of conflicts at
  levels 3–4 does not rise, so by the rule written before the check **ministry advice is
  shown next to the level without changing it** (1.19.0).
- 2026-11-28, **limits of the ministry check** (Fable round 6, findings 1 and 2; no rerun).
  (a) *Covid.* The State Department issued a global Level 4 health advisory on 19 March 2020
  and lifted it on 6 August 2020; about 30 countries stayed at Level 4 afterwards, partly for
  health; in April 2021 about 80% of countries were moved to Level 4 on CDC health grounds.
  The check used only the level on **1 January** of 2019 and 2020, both before these
  advisories, so it is not affected. Any later use of the archive must leave out
  March 2020 – mid-2022 or keep only advisories with security reasons. (b) *Ministries.* The
  site uses the median of four ministries (US, UK, Canada, Germany); the check used the
  State Department with partial UK data. (c) *Two years and one outcome.* The check answers
  only "does the rule help predict class-A conflict"; it says nothing about terrorism,
  kidnapping or state collapse, which ministries also warn about. The result therefore
  supports switching the rule off, not the claim that ministry advice is useless.
- 2026-11-28, regional check: confirmed that it ran **after** the 1.18.1 fix (Fable round 6,
  finding 6). A comparison with the rule "25+ deaths in the region last year" is still to do.
- 2026-12-01, **December run** (model 1.21.0, commit 0200a20, run 46557908338; tuning and
  validation only, control period not opened; result `models/backtest_base.json` on
  risk-data). Decisions by the rules written before the run:
  - **Monthly conflict model: adopted.** Brier skill against the primary reference (world
    rate by last known year state), 95% interval: tuning +0.35 (+0.28…+0.44), validation
    +0.28 (+0.17…+0.40). Observed / expected on validation 1.07 (rule 0.8–1.25; tuning 1.01).
    Against the world rate by month state without the country term: +0.08 / +0.09; against
    the site's current 1-month number (yearly split into twelve): +0.68 / +0.71. By state,
    validation observed / expected: 0 deaths 115 / 104; 1–24 479 / 450; 25–99 396 / 362;
    100+ 785 / 747. By the rule, the site's 1-month conflict number becomes this model's
    number for this event in the next version, labelled as such; a yearly number built from
    months is a later step. The ViEWS comparison (control period, the owner's approval)
    then decides whether the ViEWS number is shown instead.
  - **Experiment D: order does not hold.** Share of country-years with 25+ deaths of any
    violence type by level 1–4, tuning: 4.6%, 63%, 21%, 94%; validation: 2.5%, 56%, 39%,
    100%. Level 2 is above level 3 in both periods (non-overlapping intervals). Events at
    levels 1–2: 65% / 64%. The cause is the level-2 rows held by a minor ongoing internal
    conflict: 83% (78–87%) on tuning, 89% (82–93%) on validation. Decisions: (a) the country
    level will also use other deadly violence, as the regional level does — **the exact rule
    is written here before it is built**; (b) its lower bound 78% is above the upper bound of
    level 3 (25%), so **a minor ongoing internal conflict gives level 3 instead of 2**.
  - **"Elevated" label check.** Coups: tuning elevated 7.2% vs background 1.8% (×4.1,
    intervals apart) holds; validation 2.3% (0.8–6.5%) vs 1.3% (×1.8, intervals overlap)
    **does not hold**, so by the rule coup "elevated" no longer gives a level (shown as
    information only) and the wording is changed to what the rates support. Economic crises:
    tuning 13.0% vs 5.8% (×2.3), validation 31.7% vs 14.4% (×2.2), intervals apart in both:
    **holds**, the label keeps giving level 2.
  - **Regional levels vs "25+ deaths in the region last year"** (open item from 2026-11-28):
    skill of the five levels against that rule +0.06 (+0.04…+0.09) on tuning, +0.09
    (+0.04…+0.14) on validation. The levels add information beyond last year; kept.
- 2026-12-09, **rule (a) check** (model 1.22.0 on branch model-1-22, run 48250077114; tuning and
  validation only, control period closed). With a minor internal conflict at level 3 and other
  deadly violence (25+ → 2, 250+ → 3), the share of country-years with 25+ deaths of any type
  rises with the level in both periods: tuning 2.9% (61/2104), 27% (51/188), 48% (333/693), 94%
  (113/120); validation 1.1% (7/616), 16% (16/100), 67% (151/226), 100% (38/38). **Adopted with
  both steps** on the first try. (Before the change, 1 December: level 2 above level 3 in both
  periods.)
- 2026-12-23, **fresh fighting at home** (model 1.23.0 on branch model/fresh-fighting, run
  51438004626; tuning and validation only, control period closed). Share of country-months
  followed by 25+ deaths in state-based fighting at home within 12 months, 95% interval over
  countries: tuning quiet 2.3% (1.7–3.1%), **fresh 51% (40–61%)**, known minor conflict 74%
  (64–81%), known war 89%; validation quiet 1.6% (0.9–2.6%), **fresh 62% (46–79%)**, known
  minor 80% (70–89%), known war 98%. Both lower bounds are far above 5%: **adopted** (1.24.0).
- 2026-12-23, **fresh fighting at home, second run with events at sea left out** (branch
  model/fresh-fighting, run 51450995386; tuning and validation only). Tuning: quiet 2.4%
  (1.7–3.1%), **fresh 52% (41–62%)**, known minor 74%, known war 89%; validation: quiet 1.6%,
  **fresh 62% (46–79%)**, known minor 80%, known war 98%. The rule stands: **adopted** (1.24.0).
  The geometry did not catch the Sri Lankan case (GED places it next to the coast); it is
  corrected by hand with a source (`AT_SEA_BY_SOURCE`), and the rule itself was not changed.
- 2026-12-24, **month and year for events in series** (rule above; code and rule committed in
  b25f37d before the run; one local run on the GED 21.1 copy, file sha256 `478953fb…f528ee`; the
  control period is not in it). 97 units, 1,062 event-months. Serial rows: tuning 1,669 (34
  units, 406 months with an event), validation 880 (25 units, 260). **Variant T chosen** (tuning
  log loss 0.457; H 0.469; even split 0.582).
  - *Month against the even split*, 95% interval: Brier skill tuning +0.22 (+0.02…+0.34),
    validation +0.29 (+0.07…+0.43); log-loss skill +0.21 (+0.04…+0.33) and +0.27
    (+0.09…+0.39). Observed / expected on validation **1.10; the even split 2.93**. Without the
    two largest units (IND-PAK, IRQ>SYR) +0.22 and +0.20. **Adopted** (1.25.0).
  - *Year against `history_component`*: Brier skill +0.42 (+0.18…+0.58) and +0.47
    (+0.18…+0.66); observed / expected 1.06 (history 1.93). **Adopted** (1.25.0).
  - *After the decision, for the record.* The lower Brier end on tuning is close to zero
    (0.014–0.024 with five other seeds and 4,000 draws). Three units give 85% of the gain on tuning
    (USA>PAK, IND-PAK, UGA>COD) and 79% on validation (IND-PAK, TUR>IRQ, UGA>COD); 13 of 34 and
    8 of 25 units gain at all. **Sparse series are over-forecast**: with 2–3 event-months in 24 the
    month after an event was 0.33 (forecast 0.53, even split 0.17), and 4–12 months after it 0.06
    (forecast 0.09–0.15; there the even split, 0.05–0.07, is right). Dense series (9+) are
    under-forecast: 0.70 against 0.53. With exactly one event-month in 24 the even split is too
    low as well (0.015 and 0.027 against 0.035 and 0.040); nothing was changed there.
  - *Next.* The check is part of the time machine (`event_series`), which reads the official
    GED file; its answer overrides this one. A split by density as well as by time needs its own
    rule, written before it is run.
