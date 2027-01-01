# A `.base` view (embedded, or opened at `/<path>.base`)

- **Who:** the vault's reader, often on a phone.
- **Question:** which notes does this base hold here?
- **Figures:** the count of notes the view selects; the notes themselves carry the rest.

Parts: `Tabs` for the base's views, then per view `StaticTable`, or `CardGrid` of `Card` with
`Facts`. A view the reader cannot read is an `Alert` naming what. The data is the build's bundle, so
there is no loading or query error state of its own.
