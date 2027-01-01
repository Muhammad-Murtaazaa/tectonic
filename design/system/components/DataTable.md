# DataTable

The records table every generated module gets: a `surface` container with `radius-xl`, a `surface-strong` header row, `line` dividers, optional row selection and a footer with counts and paging.

- Props: `columns` (`{key, header, width?, align?, render?(row)}`), `rows`, `rowKey`, `selectable`, `selected` + `onSelect` (or uncontrolled), `footer` (text), `page`, `pages`, `onPage`, `caption` (accessible name).
- The first column identifies the record: avatar or thumbnail + `body-strong` name + a `small` secondary line. Helper classes: `tt-cell-person`, `tt-cell-stack`, `tt-row-actions`.
- Money right-aligned or stacked with its label ("Est. deal value"); dates ISO (`2026-08-27`) in tables.
- Row actions are ghost `IconButton`s — at most three, then `more`.
