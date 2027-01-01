# Tabs

Switches between views of one record or module — Overview, Materials, Operations, Activity. A pill track on `surface-raised`; the selected tab takes `inverse`.

- Props: `items` (`{id?, label, icon?, count?}`), `value` + `onChange(id)` or uncontrolled, `label` (accessible name).
- Tabs change the view, not the data; filters are `Chip`s. Keep to 2–6 tabs, nouns, Title Case.
