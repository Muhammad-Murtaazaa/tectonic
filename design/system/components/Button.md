# Button

A labelled action. Pick the variant by weight: **primary** (lime) for the one thing the screen exists to do — Charge, Generate module, Approve — at most once per view; **inverse** (the light pill, with its icon in a ring) for creating things from a page header ("+ New task"); **outline** for secondary actions in bars and panels; **ghost** for tertiary; **danger** only for destructive actions.

- Props: `variant` `primary | inverse | outline | ghost | danger`, `size` `sm | md | lg` (32 / 40 / 48px), `shape` `pill | rect`, `icon`, `iconEnd`, `block`, plus any `<button>` attribute.
- `shape="rect"` (radius-md) is for the big full-width checkout and confirm buttons; everything else is a pill.
- Labels are verb-first, sentence case, and name the outcome: "Charge $7.02", "Create invoice", not "Submit" or "OK".
- Never put two primary buttons side by side; never use lime for a destructive action.
