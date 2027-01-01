# StageTracker

Where a document is in its lifecycle: quote → order → delivery → invoice → paid; planned → materials → production → quality → done. Done stages fill lime with a tick, the current one is an ink ring, a blocked one is `danger`.

- Props: `steps` (`{label, caption?, status: done | current | todo | blocked}`), `label` (accessible name).
- 3–7 stages, named by the document's state (nouns), with the date or a short reason as caption.
- Exactly one `current` (or `blocked`) stage.
