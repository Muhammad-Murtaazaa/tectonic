# Designs

| Folder | Contents |
| --- | --- |
| `system/` | Tectonic design system: `README.md` (rules, voice, patterns — read first), `tokens.css` / `tokens.json`, `design-system.json`, `components/` (44 component READMEs, `index.d.ts` prop types, `bundle.js` + `bundle.css` reference React implementation) |
| `screens/` | 86 module screens as design-canvas files (`*.dc.html`) + shell parts (`App_Sidebar`, `App_Topbar`, `P_Page`, `P_Block`, `Main`) + `canvas.json` |
| `screens.json` | Machine-readable `cfg` of every screen (extracted from the `.dc.html` scripts). Validates against `../schemas/screen-cfg.schema.json` |
| `screens-extra/finance/` | Finance & GL pages and their states (empty, loading, error, drawer, combobox, validation) |
| `screens-extra/landing/` | Landing page, mobile state, waitlist, confirmation, hero art |
| `brand/` | Logos (dark/light, SVG + PNG), app icon. The mascot, Blobby, is a component: `packages/ui/src/blobby.tsx` |

Rendered canvases (open to see every screen; screenshots can be exported from there):
- All modules (86 screens): https://claude.ai/artifact/QcKK9dUJr3uwCsrqu6JJTq
- Finance & GL: https://claude.ai/artifact/Qkf1VXJohsGZoCLBLSygwa
- Prelaunch landing: https://claude.ai/artifact/T1h9Dr7VvT4wTDeQXpqo9S
- Design system: https://claude.ai/artifact/QB7sgV5UD6fiUAfesGVaYC

How to use them in code: `../docs/05-screens-and-ui.md`.

## Blobby, the agent mascot

Blobby is a lime keycap with a pixel face. He is built in code (`packages/ui/src/blobby.tsx`), so he can show what the agent is doing.

- **Components:** `<Blobby mood size say />` is the animated 3D version; `<BlobbyIcon mood size />` is a still version for lists and avatars.
- **Moods (16):** idle, happy, laugh, love, thinking, working, talking, surprised, confused, sad, sleepy, success, error, wink, smug, shy.
- **Agent turns:** `moodForTurn(turn)` maps a turn onto a mood. Waiting shows thinking, a running tool shows working, and a failed step shows sad.
- **Tricks (17):** call `ref.current.trick(name)`. The app uses `backflip` when the owner approves an agent action, `no` when they reject it, and `dance` when onboarding finishes building.
- **Colours:** the `--blobby-*` tokens, the same in both themes. The speech bubble uses `--inverse`.
- **Motion:** tap, drag to spin in 3D, 5 fast taps to twirl. With reduced motion on, tricks and body motion stop; faces still change.
- **Agent panel (Ctrl/⌘J, `apps/web/components/AgentDock.tsx`):** Blobby is the agent. He shows a live status line and thinks in visible steps. Answers come back as a headline plus clickable record rows, or one big number. Drafted actions are cards you approve in place (a draft PO lists its lines). Each answer offers follow-up questions and a link to the right page. There is a one-tap **Today's briefing** (money to collect, stock, cash), a wide mode, and voice input where the browser supports it. Reply parsing lives in `apps/web/lib/agent-reply.ts` and is tested.
- **Agent mode (top bar "Agent" button, Ctrl/⌘ + .; `apps/web/components/BlobbyAgent.tsx`):** separate from the chat panel. The screen edge glows (`--agent-glow-*` tokens), a command pill opens, and Blobby carries out the task with his own cursor: he opens pages, highlights the rows he reads, fills in forms and asks the agent, then shows the answer in place. Plans come from `apps/web/lib/agent-tasks.ts` (tested). They only navigate, point, fill in and ask; saving a form or approving a card is always the owner's click. Clicks on the page wait while he works, and Esc stops him.
- **Playground:** `/dev/blobby`.

