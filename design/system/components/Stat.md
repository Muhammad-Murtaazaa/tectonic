# Stat

A KPI in the page header: a big `metric` number, a lower-case unit beside it, and a tiny delta badge above the unit.

- Props: `value` (pre-formatted string), `label` (the unit: "Deals", "won"), `delta` ("+12"), `tone` for the delta (`positive | warning | caution | danger | lime`).
- Three or four per header at most; the numbers are the headline of the module, so pick the ones a user checks first.
- Numbers use tabular figures; currency keeps its symbol and two decimals ("$7.02").
