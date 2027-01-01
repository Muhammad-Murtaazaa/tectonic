# StatusPill

One or two words of state on a record: a tinted fill, a faint border in the same hue, bright text. The word always carries the meaning; colour only reinforces it.

- Props: `tone` `positive | caution | warning | danger | neutral | lime`, `icon`, `children`.
- Tone follows urgency, not pipeline order: **positive** good / done (Hot prospect, Paid, In stock), **caution** in progress (Contacted, Pending, Draft), **warning** needs attention (Due today, Low stock), **danger** blocked or lost (Overdue, Lost, Failed), **neutral** inactive, **lime** only for things the agent produced.
- Sentence case: "Hot prospect", not "HOT PROSPECT".
