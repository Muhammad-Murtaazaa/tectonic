# ModuleGrid

The catalogue of a Tectonic workspace: every module the business runs, grouped into suites — Sales & customers, Supply chain, Manufacturing, Finance, People, Operations — plus the lime "Describe a new module" tile that hands the job to the agent.

- Props: `suites` (`{name, modules: [{name, icon, installed?, caption?, badge?}]}`), `onOpen(module)`, `onBuild` (`false` hides the build tile), `buildTitle`, `buildCaption`.
- Installed modules are solid tiles with a live fact as caption ("12 work orders"); available ones are dashed with "Add module". `badge` counts items waiting for the user.
- Module icons are monochrome — modules are told apart by name and icon, never by colour. The only lime is the build tile.

**The standard suites and their icons:** Sales & customers — CRM `users`, Sales `tag`, Point of sale `cart`, Subscriptions `calendar`. Supply chain — Purchasing `bag`, Inventory `box`, Logistics `truck`, Supplier portal `globe`. Manufacturing — Production `factory`, Bill of materials `layers`, Quality `clipboard-check`, Maintenance `wrench`. Finance — Accounting `calculator`, Invoicing `receipt`, Expenses `wallet`, Budgets `chart`. People — Employees `briefcase`, Payroll `card`, Attendance `clock`, Recruiting `user`. Operations — Projects `kanban`, Helpdesk `headset`, Assets `building`, Documents `folder`. Agent-built modules pick the closest icon or `layers`.
