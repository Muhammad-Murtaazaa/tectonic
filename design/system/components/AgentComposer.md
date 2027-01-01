# AgentComposer

Where people talk to the Tectonic agent — to describe a workflow it should build, or to ask it to do something in the system. The lime spark marks it as the agent; the send button is lime.

- Props: `value` / `defaultValue`, `onChange`, `onSubmit(text)`, `placeholder`, `suggestions` (strings shown as lime-tint prompts), `onSuggestion`, `busy` (pulses the mark, spins the send button), `hint`, `rows`.
- Placeholder invites a description, not a command language: "Describe a workflow, or ask the agent to do something…".
- Suggestions are concrete and come from the user's own modules ("Show overdue invoices"), never generic ("Ask me anything!").
