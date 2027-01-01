# Designs

| Folder | Contents |
| --- | --- |
| `system/` | Tectonic design system: `README.md` (rules, voice, patterns — read first), `tokens.css` / `tokens.json`, `design-system.json`, `components/` (44 component READMEs, `index.d.ts` prop types, `bundle.js` + `bundle.css` reference React implementation) |
| `screens/` | 86 module screens as design-canvas files (`*.dc.html`) + shell parts (`App_Sidebar`, `App_Topbar`, `P_Page`, `P_Block`, `Main`) + `canvas.json` |
| `screens.json` | Machine-readable `cfg` of every screen (extracted from the `.dc.html` scripts). Validates against `../schemas/screen-cfg.schema.json` |
| `screens-extra/finance/` | Finance & GL pages and their states (empty, loading, error, drawer, combobox, validation) |
| `screens-extra/landing/` | Landing page, mobile state, waitlist, confirmation, hero art |
| `brand/` | Logos (dark/light, SVG + PNG), app icon, mascot |

Rendered canvases (open to see every screen; screenshots can be exported from there):
- All modules (86 screens): https://claude.ai/artifact/QcKK9dUJr3uwCsrqu6JJTq
- Finance & GL: https://claude.ai/artifact/Qkf1VXJohsGZoCLBLSygwa
- Prelaunch landing: https://claude.ai/artifact/T1h9Dr7VvT4wTDeQXpqo9S
- Design system: https://claude.ai/artifact/QB7sgV5UD6fiUAfesGVaYC

How to use them in code: `../docs/05-screens-and-ui.md`.
