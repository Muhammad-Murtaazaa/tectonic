# Tectonic screenshots

- Captured: 2026-12-25T16:32:08.479Z from http://127.0.0.1:3000 (tenant `rehman`, signed in as demo owner unless labelled pre-login)
- Method: SSR snapshot screenshots. The VM Chromium hard-blocks loopback navigation and downloaded Chromium is policy-blocked, so each route's real server-rendered HTML was fetched from the running production server, asset URLs rewritten to the build output, scripts stripped (no hydration), and the rendered HTML+CSS screenshotted in Chromium at 1440x900. Interactive states (assistant dock open, POS payment step) are labelled as not captured. Live-browser screenshots remain owed on a machine with stock Chromium: `npm run screenshots`.
- Result: 56/56 captured with HTTP 200

| File | Route | HTTP | Size | Dimensions | Notes |
| --- | --- | --- | --- | --- | --- |
| [01-landing-dark.png](01-landing-dark.png) | `/` | 200 | 121 KB | 1440x900 |  |
| [02-waitlist.png](02-waitlist.png) | `/waitlist` | 200 | 99 KB | 1440x900 |  |
| [03-sign-in.png](03-sign-in.png) | `/sign-in` | 200 | 36 KB | 1440x900 |  |
| [04-onboarding-welcome.png](04-onboarding-welcome.png) | `/onboarding/welcome` | 200 | 65 KB | 1440x900 |  |
| [05-onboarding-business-type.png](05-onboarding-business-type.png) | `/onboarding/business-type` | 200 | 89 KB | 1440x900 |  |
| [06-onboarding-questions.png](06-onboarding-questions.png) | `/onboarding/questions` | 200 | 76 KB | 1440x900 |  |
| [07-onboarding-modules.png](07-onboarding-modules.png) | `/onboarding/modules` | 200 | 109 KB | 1440x900 |  |
| [08-onboarding-describe.png](08-onboarding-describe.png) | `/onboarding/describe` | 200 | 82 KB | 1440x900 |  |
| [09-onboarding-follow-up.png](09-onboarding-follow-up.png) | `/onboarding/follow-up` | 200 | 68 KB | 1440x900 |  |
| [10-onboarding-building.png](10-onboarding-building.png) | `/onboarding/building` | 200 | 17 KB | 1440x900 |  |
| [11-onboarding-branding.png](11-onboarding-branding.png) | `/onboarding/branding` | 200 | 64 KB | 1440x900 |  |
| [12-onboarding-live.png](12-onboarding-live.png) | `/rehman/onboarding/live` | 200 | 132 KB | 1440x900 |  |
| [13-workspace-home.png](13-workspace-home.png) | `/rehman` | 200 | 144 KB | 1440x900 |  |
| [14-assistant-dock-open.png](14-assistant-dock-open.png) | `/rehman` | 200 | 144 KB | 1440x900 | SSR snapshot: dock-open interaction not captured (JS stripped) |
| [15-sales-dashboard.png](15-sales-dashboard.png) | `/rehman/sales` | 200 | 139 KB | 1440x900 |  |
| [16-sales-pipeline.png](16-sales-pipeline.png) | `/rehman/sales/pipeline` | 200 | 146 KB | 1440x900 |  |
| [17-sales-customers.png](17-sales-customers.png) | `/rehman/sales/customers` | 200 | 195 KB | 1440x900 |  |
| [18-sales-invoices.png](18-sales-invoices.png) | `/rehman/sales/invoices` | 200 | 137 KB | 1440x900 |  |
| [19-pos-register.png](19-pos-register.png) | `/rehman/pos/register` | 200 | 76 KB | 1440x900 |  |
| [20-pos-payment.png](20-pos-payment.png) | `/rehman/pos/register` | 200 | 76 KB | 1440x900 | SSR snapshot: payment step interaction not captured (JS stripped) |
| [21-pos-orders.png](21-pos-orders.png) | `/rehman/pos/orders` | 200 | 167 KB | 1440x900 |  |
| [22-pos-day-end.png](22-pos-day-end.png) | `/rehman/pos/day-end` | 200 | 119 KB | 1440x900 |  |
| [23-inventory-dashboard.png](23-inventory-dashboard.png) | `/rehman/inventory` | 200 | 146 KB | 1440x900 |  |
| [24-inventory-products.png](24-inventory-products.png) | `/rehman/inventory/products` | 200 | 178 KB | 1440x900 |  |
| [25-inventory-stock.png](25-inventory-stock.png) | `/rehman/inventory/stock` | 200 | 122 KB | 1440x900 |  |
| [26-purchasing-dashboard.png](26-purchasing-dashboard.png) | `/rehman/purchasing` | 200 | 149 KB | 1440x900 |  |
| [27-purchasing-orders.png](27-purchasing-orders.png) | `/rehman/purchasing/orders` | 200 | 185 KB | 1440x900 |  |
| [28-purchasing-suppliers.png](28-purchasing-suppliers.png) | `/rehman/purchasing/suppliers` | 200 | 190 KB | 1440x900 |  |
| [29-finance-dashboard.png](29-finance-dashboard.png) | `/rehman/finance` | 200 | 151 KB | 1440x900 |  |
| [30-finance-accounts.png](30-finance-accounts.png) | `/rehman/finance/accounts` | 200 | 150 KB | 1440x900 |  |
| [31-finance-journals.png](31-finance-journals.png) | `/rehman/finance/journals` | 200 | 178 KB | 1440x900 |  |
| [32-finance-trial-balance.png](32-finance-trial-balance.png) | `/rehman/finance/trial-balance` | 200 | 147 KB | 1440x900 |  |
| [33-finance-close.png](33-finance-close.png) | `/rehman/finance/close` | 200 | 117 KB | 1440x900 |  |
| [34-reports-catalogue.png](34-reports-catalogue.png) | `/rehman/reports` | 200 | 157 KB | 1440x900 |  |
| [35-reports-pnl.png](35-reports-pnl.png) | `/rehman/reports/pnl` | 200 | 136 KB | 1440x900 |  |
| [36-reports-ask.png](36-reports-ask.png) | `/rehman/reports/ask` | 200 | 106 KB | 1440x900 |  |
| [37-settings-company.png](37-settings-company.png) | `/rehman/settings/company` | 200 | 100 KB | 1440x900 |  |
| [38-settings-users.png](38-settings-users.png) | `/rehman/settings/users` | 200 | 152 KB | 1440x900 |  |
| [39-settings-permissions.png](39-settings-permissions.png) | `/rehman/settings/roles` | 200 | 110 KB | 1440x900 |  |
| [40-settings-modules.png](40-settings-modules.png) | `/rehman/settings/modules` | 200 | 134 KB | 1440x900 |  |
| [41-module-builder.png](41-module-builder.png) | `/rehman/settings/modules/sales/builder` | 200 | 178 KB | 1440x900 |  |
| [42-settings-audit.png](42-settings-audit.png) | `/rehman/settings/audit` | 200 | 150 KB | 1440x900 |  |
| [43-settings-billing.png](43-settings-billing.png) | `/rehman/settings/billing` | 200 | 137 KB | 1440x900 |  |
| [44-people-dashboard.png](44-people-dashboard.png) | `/rehman/people` | 200 | 71 KB | 1440x900 |  |
| [45-manufacturing-dashboard.png](45-manufacturing-dashboard.png) | `/rehman/manufacturing` | 200 | 73 KB | 1440x900 |  |
| [46-projects-portfolio.png](46-projects-portfolio.png) | `/rehman/projects` | 200 | 72 KB | 1440x900 |  |
| [47-service-dashboard.png](47-service-dashboard.png) | `/rehman/service` | 200 | 73 KB | 1440x900 |  |
| [48-dev-ui.png](48-dev-ui.png) | `/dev/ui` | 200 | 65 KB | 1440x900 |  |
| [49-dev-screens-index.png](49-dev-screens-index.png) | `/dev/screens` | 200 | 81 KB | 1440x900 |  |
| [50-dev-screen-inventory.png](50-dev-screen-inventory.png) | `/dev/screens/Inventory_01_Dashboard` | 200 | 118 KB | 1440x900 |  |
| [51-landing-light.png](51-landing-light.png) | `/` | 200 | 125 KB | 1440x900 |  |
| [52-workspace-light.png](52-workspace-light.png) | `/rehman` | 200 | 149 KB | 1440x900 |  |
| [53-finance-accounts-light.png](53-finance-accounts-light.png) | `/rehman/finance/accounts` | 200 | 150 KB | 1440x900 |  |
| [54-pos-register-light.png](54-pos-register-light.png) | `/rehman/pos/register` | 200 | 76 KB | 1440x900 |  |
| [55-workspace-urdu-rtl.png](55-workspace-urdu-rtl.png) | `/rehman` | 200 | 143 KB | 1440x900 |  |
| [56-sales-urdu-rtl.png](56-sales-urdu-rtl.png) | `/rehman/sales` | 200 | 139 KB | 1440x900 |  |
| 57-pos-register-grid.png | /rehman/pos/register (shift open, product grid + cart) | dark | logged-in owner |
