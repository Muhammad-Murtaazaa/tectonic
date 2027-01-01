# LeadCard

A compact person card for the "New Leads" row: avatar, name, role, the sources they came from and a `HeatMeter`. Its top-right corner is cut by the notch that holds the open arrow — the system's signature shape.

- Props: `name`, `role`, `avatarSrc`, `sources` (string array), `heat` 0–5, `heatLabel`, `onOpen`.
- Lay them out in a horizontal row with `space-3` gaps; the row scrolls sideways rather than wrapping.
- Outlined (`line` on `canvas`) — cards in a row never get a fill unless one is the active item.
