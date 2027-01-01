# ProgressBar

How far along something is against a known total — output against order quantity, sales against target, capacity used.

- Props: `value`, `max` (100), `label`, `valueLabel` (default the percentage), `tone` `lime | warning | danger | neutral`, `size` `sm`.
- Lime by default. Switch to `warning` above ~90% of a capacity and `danger` when over; the label must say so in words too ("112%").
