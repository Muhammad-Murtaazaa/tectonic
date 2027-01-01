# BarChart

Compare amounts across categories or periods — units per day, sales per channel, spend per department. Columns are at most 24px wide with a 4px rounded top and a square base; stacked segments and grouped bars are separated by a 2px gap.

- Props: `labels`, `series`, `stacked`, `title`, `subtitle`, `format(v)`, `height`, `target` + `targetLabel` (a dashed reference line), `highlight` (index of the one bar the story is about — the rest go `chart-muted`; single series only), `valueLabels` (`false` to hide the cap labels).
- Single series show their value on each cap (up to 12 bars); stacked charts show the total in the tooltip.
- Sort categories by value unless they are periods. More than 6 series: fold the rest into "Other".
