# ProductTile

A sellable item in the POS grid: image, name, price and a lime add disc in the corner.

- Props: `name`, `price` (formatted), `image` (a cut-out on a transparent background, shown `contain`), `icon` (placeholder when there is no image), `onAdd`.
- Grid of 4–5 columns with `space-3` gaps on `canvas`; tile fill is `surface-raised`.
- The whole tile may also add on tap; the disc stays as the visible affordance.
