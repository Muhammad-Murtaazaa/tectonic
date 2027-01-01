# IconButton

A circular button holding one icon — the arrows, bells and row actions all over the screens. `label` is required: it becomes the accessible name and tooltip.

- Props: `icon`, `label`, `variant` `outline | ghost | inverse | lime | on-lime | ink | on-inverse`, `size` `sm | md | lg` (32 / 40 / 48), `badge` (a count), plus `<button>` attributes.
- **outline** is the default everywhere on dark surfaces (the card arrow, the back button, search and filter). **ghost** for dense table row actions. **inverse** for the one primary action on a grey card. **lime** for add/send. On a lime fill use **on-lime** (outlined) or **ink** (filled dark disc) — never outline.
- `arrow-up-right` always means "open the full record"; `arrow-left` always means "back".
