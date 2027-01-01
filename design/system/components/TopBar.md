# TopBar

The schedule bar across the top of every screen: "Your Schedule", today's date, and a lime track of the day's meetings — upcoming ones as `paper` pills, the live one stretched out in `lime-soft` with a join button.

- Props: `title` (default "Your Schedule"), `date`, `events` (`{people, label, time, live, onOpen, onJoin}`), `onExpand`.
- It is the `inverse` pill: light on the dark theme, dark on the light theme. Full width above the rail and content, `space-4` from the top.
- At most one live event; show three or four events and let the arrow open the full schedule.
