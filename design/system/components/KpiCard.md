# KpiCard

A headline number with its label, its change and an optional sparkline — the top row of every dashboard (Finance, Production, Sales, HR).

- Props: `label` (what and when: "Revenue · Oct"), `value` (formatted), `icon` (the module's), `delta` + `deltaTone` (`positive | warning | danger`; the arrow follows the tone), `caption` (the comparison: "vs Sep"), `trend` (sparkline values), `trendColor`.
- Four per row at most. Good/bad is decided by meaning, not direction: falling costs are `positive`.
- Use `Stat` in a module's page header; use `KpiCard` on dashboards.
