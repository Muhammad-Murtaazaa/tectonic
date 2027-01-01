# AgentMessage

A turn in the agent conversation. Agent turns carry the lime spark and the agent's name in `lime-text`; user turns sit in a `surface-strong` bubble. When the agent changes the system, it lists what it did as steps.

- Props: `from` `agent | user`, `name`, `time`, `avatarSrc`, `busy`, `children` (the reply), `steps` (`{label, detail?, status: done | running | todo | failed}`), `actions` (`{label, icon?, primary?, onClick}`).
- The agent says what it did in the past tense, with real names and numbers ("Created table Forklifts · 8 fields"), and offers the next action as a button. One primary action per message.
- Never hide a change: anything the agent created, edited or deleted appears as a step.
