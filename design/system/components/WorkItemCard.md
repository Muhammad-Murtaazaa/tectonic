# WorkItemCard

A card for any unit of work on a board: a work order, a deal, a ticket, a candidate, a task. ID, title, one line of context, optional progress, due date and people.

- Props: `id`, `title`, `subtitle`, `priority` `high | medium | low`, `progress` (0–100) with `progressLabel` / `progressValue` / `progressTone`, `due`, `overdue`, `people`, `active`.
- Overdue dates turn `danger-text` and say how late ("2h overdue").
- Not notched — a board card is dragged, not opened from a corner. Clicking the card opens the record.
