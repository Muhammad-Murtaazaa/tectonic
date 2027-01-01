# BoardColumn

One stage column of a board — a sales pipeline, a production schedule, a recruiting funnel, a support queue. `surface` with `radius-xl`; holds `WorkItemCard`s.

- Props: `title` (the stage), `count`, `onAdd` (shows a ghost +), `children`.
- Boards scroll sideways, columns are 260–300px wide with `space-3` gaps. 4–7 columns.
