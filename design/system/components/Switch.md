# Switch

An on/off setting that takes effect immediately — module settings, automations, agent permissions. On is lime with a dark knob.

- Props: `label`, `checked` + `onChange(bool)` or `defaultChecked`, `disabled`.
- The label states what is on: "Auto-reorder below minimum stock". If the change needs a Save button, use `Checkbox` instead.
- Agent permissions ("Let the agent send invoices") are always switches, off by default.
