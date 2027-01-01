# Chip

A filter you toggle in a row — "All", "Hot Clients", "Due Today". The selected chip takes the `inverse` fill; the rest are outlined in `line-strong`.

- Props: `selected`, `count` (small counter), `icon`, `children`, plus `<button>` attributes. You hold the selection state (or use `SectionHeader`, which does).
- One chip in a group is always selected; the first is "All".
- Title Case is fine for chips (they are labels, not sentences); keep them to one or two words.
- Don't use chips as primary actions or as status — status is `StatusPill`.
