# CartLine

One line of the current cart: thumbnail, name and unit price, a `QuantityStepper`, remove, and the line total.

- Props: `name`, `price`, `qty`, `onQty(n)`, `total`, `image` or `icon`, `onRemove`.
- Lives inside an outline `Panel` titled "Current Cart" with an item count, followed by `Totals` and the primary Charge button.
