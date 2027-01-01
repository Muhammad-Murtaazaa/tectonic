# Alert

An inline message about the state of a module or record. Tones: **info** (neutral), **positive**, **warning**, **danger**, and **agent** — a lime-tint banner for something the agent noticed or proposes.

- Props: `tone`, `title` (the fact, one line), `children` (what it means / what to do), `action` (one `Button`), `onDismiss`, `icon`.
- Lead with the fact and the number: "Line 2 is at 112% capacity". The action names the fix: "Rebalance".
- Agent alerts never act on their own: they say what was found, that nothing changed yet, and offer the action.
