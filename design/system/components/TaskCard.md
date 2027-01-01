# TaskCard

A day-task card: who it is with, what it is, when, and who owns it. The task happening now is **active** and turns lime; every other card is `surface-muted`. Two buttons — remind and open — sit in a double notch.

- Props: `active`, `person` (`{name, role, src}`), `icon`, `title`, `date`, `people`, `assignee`, `status` (assignee pill text), `actions` (`{icon, label, primary?, onClick}`), `onOpen`, `onRemind`.
- Exactly one active card per row, and only if something is happening now or next.
- Titles are the action, sentence case: "Send proposal", "Google Meet call".
