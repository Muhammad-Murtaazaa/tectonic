# LineChart

Change over time for one to four series — revenue, output, headcount, stock level. 2px lines, a 4px end dot with a surface ring, recessive gridlines, a legend for two or more series and the series name at each line's end. Hover shows a crosshair and a tooltip with every series' value.

- Props: `labels` (x categories, usually periods), `series` (`{name, values, color?}`), `title`, `subtitle` (period · unit), `format(v)` (default compact: 1.2K, 3M), `area` (a 12% wash — single series only), `height` (default 240).
- Colours come from `chart-1`…`chart-6` in order; the first series is lime. Never pick colours per chart.
- One y-axis only. Two measures with different units are two charts.
- A hidden data table is rendered for screen readers.
