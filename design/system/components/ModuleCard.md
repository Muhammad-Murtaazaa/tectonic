# ModuleCard

A module of the user's ERP — one the agent generated from a described workflow, or one they installed. Shows what it covers, how big it is and whether it is ready.

- Props: `name`, `description` (one sentence of what it manages), `icon`, `status` `ready | building | draft | error`, `statusLabel`, `meta` (short facts: "6 screens", "4 tables"), `onOpen`.
- Name modules by the business noun the user used ("Fleet maintenance"), not by a feature ("CRUD app").
