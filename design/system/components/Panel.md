# Panel

A titled container. **outline** (`line` on `canvas`) for working panels like the cart; **surface** for big flat blocks; **paper** for the floating contrast panel — the warm-white Summary sheet beside a call, and the agent's result sheets — with `shadow-float`.

- Props: `tone` `outline | surface | paper`, `title`, `icon`, `count` (small outlined tag: "4 items"), `action` (an `IconButton`), `children`.
- Inside a paper panel, group content in `tt-sunken` boxes (`paper-sunken`, `radius-lg`). Text inside paper uses `on-inverse` / `on-inverse-muted`.
- One paper panel on screen at a time — it is the thing you are looking at.
