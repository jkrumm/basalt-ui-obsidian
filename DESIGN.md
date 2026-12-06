# basalt-ui-obsidian-monorepo — Design

> Managed by basalt-ui: run `basalt-ui doctor` for the version. This file records this app's deltas
> only, on top of the shipped `basalt-*` rules; the universal law lives in those rules and the
> `/basalt-design` skill and is not repeated here.

## Precedence

This file's deltas win, then the shipped rules, then any skill. A skill never overrides this file
or the rules.

## Identity

The reader inherits the basalt-ui identity unchanged: the stock palette, the shipped faces, the
card depth split and the default density. It is a calm, read-only surface for long text; the one
accent marks links and the active row.

- **Accent hue:** the stock brand blue.
- **Tone deltas:** none.

## Series dictionary

None: the reader draws no chart. `basalt.tokens.ts` holds an empty `series`.

## App deviations

- The vault tree (`VaultNav`) and the five browse panels are the app's own surface, since no shipped
  part is a note tree with folder notes and Iconize icons. Their row chrome (neutral hover and active
  fill, 24 px rows, a 32 px touch row) sits in CSS Modules over the `--basalt-*` tokens.
- Note bodies render through `Markdown` with `contentTrust="trusted"`: the text is the owner's own
  vault, and the Obsidian markers (`dataCallout*`, `dataWikilink`) must survive the sanitizer.
