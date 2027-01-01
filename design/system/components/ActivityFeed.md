# ActivityFeed

The audit trail of a record or module: who did what, to which record, when. Agent actions carry the lime spark, so people can always see what the agent changed.

- Props: `items` (`{who, action, target?, time, icon?, agent?}`).
- `action` is past tense, lower case, and `target` is the record name or ID: "approved INV-2026-0118".
- Newest first. Every write the agent makes must appear here.
