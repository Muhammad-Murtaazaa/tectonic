# Seed business types for synthetic teacher generation

`business-types.json` is a seed list of **464 specific Pakistani SME business
types** (e.g. "cotton ginning factory", "mobile phone repair shop",
"kiryana / general store"). The builder generator (`src/gen-builder.ts`)
samples these seeds directly — a deterministic shuffled cycle uses every
seed 4-5 times per 2,000 builder rows — and expands each into a free-text
owner description + extracted profile + module plan, instead of cycling
only 12 coarse categories. Teacher generation should sample the same way.

## Entry schema

Each entry is an object with exactly these fields:

| Field | Meaning |
|---|---|
| `seed_id` | Stable id, `seed-0001` … `seed-0464`. Use it in generated-example metadata so coverage per seed can be audited. |
| `name` | Specific business type, lower-case, deduplicated. |
| `business_type` | One of `retail`, `wholesale_trading`, `manufacturing`, `services`, `restaurant`, `distribution`, `pharmacy`, `construction`, `other`. |
| `industry` | Industry grouping. Where a PSIC mapping is given it is at **section/division level only** (see provenance below). |
| `typical_processes` | 3–6 short process strings (see honesty note: group-level templates). |
| `typical_modules_hint` | Hint list of Tectonic module keys, drawn only from `finance`, `sales`, `inventory`, `purchasing`, `pos`, `people`, `manufacturing`, `projects`, `service` (the `MODULE_KEYS` enum in `packages/schemas/src/module-plan.ts`). A hint, not a label. |
| `provenance` | One of `PSIC-2010`, `authored`, `compiled-common-pk-business`. |
| `source_note` | Per-entry statement of what the provenance does and does not claim. |

## Counts

Total: **464 entries**, 32 industry groups, no duplicate names.

By provenance:

| Provenance | Count |
|---|---:|
| `PSIC-2010` | 212 |
| `authored` | 26 |
| `compiled-common-pk-business` | 226 |

By `business_type`:

| Business type | Count |
|---|---:|
| `services` | 140 |
| `manufacturing` | 126 |
| `retail` | 52 |
| `other` (farms, livestock, fisheries, mining, import/export, e-commerce, recycling) | 45 |
| `construction` | 33 |
| `wholesale_trading` | 32 |
| `restaurant` | 19 |
| `distribution` | 11 |
| `pharmacy` | 6 |

Coverage includes textiles/garments and leather/footwear, food and
agro-processing, agriculture, livestock/dairy, fisheries, retail formats,
wholesale trades, FMCG distribution, restaurants and hospitality,
construction contractors and trades, furniture/wood, metal/machinery,
plastic/rubber, chemicals/pharma/cosmetics, paper/printing/packaging,
electronics/electrical, mining/quarrying, repair services, personal
services, professional/IT/education services, healthcare, transport and
logistics, and agriculture inputs/services. Pakistani SME reality is
prioritised (kiryana stores, mandi commission agents, thekedar labour,
udhaar ledgers, atta chakkis, bricks kilns, Easypaisa/JazzCash agents, etc.)
over generic Western business types.

## Provenance method (honest version)

This file was compiled on 2026-12-25 from public knowledge plus targeted web
searches. **No site was bulk-scraped and no study or classification text was
copied.** What each provenance value actually means:

- **`PSIC-2010` (212)** — the business type was derived from a Pakistan
  Standard Industrial Classification Rev. 4 (2010) **section/division-level**
  label (e.g. Section C Division 13 "Manufacture of textiles", Division 46
  wholesale, Division 47 retail), and the specific SME form under that
  division was compiled by the author. PSIC Rev. 4 is identical to UN ISIC
  Rev. 4 up to the four-digit class level, with 21 sections (A–U) and 88
  divisions. **No precise group/class/subclass code is asserted for any
  entry** — division numbers in the `industry` field are the well-established
  ISIC/PSIC division numbers, and anything finer was deliberately not
  guessed. Do not cite these entries as verified PSIC subclass titles.
- **`authored` (26)** — common Pakistani SME types authored for Tectonic
  from general knowledge (cell phone repair centre, printing and
  photocopying shop, automatic car wash, packaged biscuits unit, etc.).
  In the FIX-C round these entries were rewritten/renamed where a title
  was distinctive and retagged `authored`: no external study, listing or
  pre-feasibility document is their source, and no such provenance is
  claimed anywhere in this file.
- **`compiled-common-pk-business` (226)** — common Pakistani SME types
  compiled from general knowledge (retail formats, restaurant formats,
  repair trades, clinics, schools, transport operators, e-commerce sellers,
  etc.). These were **not** traced to a specific PSIC subclass or a specific
  external study, even where the `industry` field gives a division-level PSIC
  mapping as a classification hint. This is the largest bucket precisely
  because most specific SME forms (a biryani outlet, a tyre puncture shop)
  are real Pakistani businesses but are not themselves classification titles.

Two further honesty notes:

- `typical_processes` are **group-level templates**, written per industry
  group (with 1–3 rotated variants per group), not researched per business.
  Neighbouring entries in a group therefore share similar process strings.
  They are prompts for the teacher to elaborate and vary, not ground truth
  about how that business runs.
- `typical_modules_hint` is likewise a group-level prior (e.g. manufacturing
  → finance/sales/inventory/purchasing/manufacturing/people). The teacher
  should add or drop modules based on the generated profile (size, channels,
  credit sales, POS need), and the pipeline validator — not this file —
  decides what is a legal module plan.

### Sources consulted

- Pakistan Bureau of Statistics, *Pakistan Standard Industrial
  Classification (All Economic Activities) PSIC Rev. 4 (2010)*:
  https://www.pbs.gov.pk/wp-content/uploads/2020/07/Industry-Classiciation-4-digits.pdf
- PSIC Rev. 4 structure summary (21 sections A–U, 88 divisions, identical to
  ISIC Rev. 4 to class level):
  https://classification.codes/classifications/industry/psic-pakistan

## Seed -> category mapping (builder generator)

`seedCategory()` in `src/gen-profiles.ts` maps every seed to one coarse
training category (the `category` field used for stratified splitting);
the seed itself is recorded in `meta.seed_id`:

| Seed `business_type` / industry | Category |
|---|---|
| pharmacy / distribution / restaurant / construction / wholesale_trading / services | pharmacy / distribution / restaurant / construction contractor / wholesale / services agency |
| retail, vehicle-parts name (auto/tyre/battery/parts) | auto parts |
| retail, otherwise | retail |
| manufacturing, textiles industry | textile mill |
| manufacturing, apparel/leather industry | garment |
| manufacturing, food/agro industry | food processing |
| manufacturing, wood industry | furniture |
| manufacturing, otherwise | other manufacturing |
| other, farm/orchard/livestock/fishery name | agriculture and livestock |
| other, mining/quarry/extraction name | primary production |
| other, recycling / home stitching / vehicle workshop | other manufacturing / garment / auto parts |
| other, otherwise (import/online/franchise/petrol/trading) | other trade |

Category counts over 464 seeds: services agency 140, other manufacturing
69, retail 51, construction contractor 33, wholesale 32, agriculture and
livestock 26, food processing 24, restaurant 19, garment 15, distribution
11, furniture 11, textile mill 10, other trade 9, pharmacy 6, primary
production 6, auto parts 2. Builder rows therefore follow the seed mix
(services-heavy); Gulf (AED/SAR) rows are restricted to expat-plausible
categories (retail, pharmacy, wholesale, restaurant, distribution,
construction, services, auto parts, other trade, furniture, garment).

## How teacher generation should use these seeds

1. Sample seeds **stratified by `business_type` and industry group**, not
   uniformly at random, so services/manufacturing do not drown out pharmacy,
   distribution and restaurant examples. Track per-`seed_id` usage counts.
2. For each sampled seed, vary the surface: city/region, business size,
   language (English / Urdu / Roman Urdu), sales channels, credit vs cash,
   single vs multi-location, and owner phrasing. The same seed should yield
   materially different profiles across draws.
3. Pass `name`, `business_type`, `industry` and `typical_processes` as
   grounding; treat `typical_modules_hint` as a prior the teacher may
   override with reasons. Instruct the teacher not to copy
   `typical_processes` verbatim into every output.
4. Validate every generated example against the real schemas
   (`business_type` enum, `MODULE_KEYS`) and run the existing dedupe and
   leakage checks against the frozen eval sets before export. Record
   `seed_id` and `provenance` in example metadata for the data card.
5. Do not ask the teacher to state PSIC codes, investment figures, or
   regulatory claims derived from a seed — the seeds carry none of that, and
   inventing it would launder guesses into training data.

## Licence note

Industry names, division labels and business-type titles are facts, not
creative expression; this file contains only short factual labels plus
original process/module hints written for Tectonic. No external study text,
figures or tables and no PSIC manual text were copied, and no entry claims
provenance from any pre-feasibility study. If this seed list is ever
published, keep the provenance notes attached so the compiled/authored
entries are not mistaken for official publications.

## Validation

The file was validated after generation (Python `json.load`): it parses,
has 464 entries, unique `seed_id`s and names, every `business_type` and
`provenance` in its allowed set, 3–6 processes per entry, and every module
hint within `MODULE_KEYS`.
