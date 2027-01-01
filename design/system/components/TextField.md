# TextField

A labelled single-line or multi-line input for record forms — customers, items, invoices, work orders. 40px tall, `radius-md`, `surface-raised` fill with a `line-strong` border; focus shows the ring.

- Props: `label` (required for forms), `hint`, `error` (replaces the hint, turns the border and message `danger-text`, sets `aria-invalid`), `prefix` / `suffix` (units and currency: "$", "pcs", "kg"), `multiline`, plus every `<input>` / `<textarea>` attribute.
- Labels are nouns in sentence case ("Unit price"), no colon. Errors say what is wrong and how to fix it ("Quantity must be at least 1.").
- Forms use a two-column grid with `space-4` row and `space-6` column gaps; full-width for notes.
