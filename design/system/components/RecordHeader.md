# RecordHeader

The top of any single document — invoice, purchase order, work order, employee, asset: its ID, status, name, the key facts and the actions.

- Props: `id` (shown in `mono`), `icon` (the module's icon), `status` + `statusTone`, `title`, `actions` (Buttons — one primary at most), `meta` (`{label, value}` facts, 3–6).
- IDs follow `PREFIX-YEAR-NUMBER`: `INV-2026-0118`, `PO-2026-0031`, `WO-2026-0142`.
- Follow it with `StageTracker` when the document moves through a lifecycle, then `Tabs`.
