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

- The vault tree (`VaultNav`) is basalt-ui's `Tree`, rows at the density's control height; folder
  notes and Iconize icons are its only additions.
- The five browse panels are the app's own surface, since no shipped part is a flat list of notes with
  their folders. Their row chrome (neutral hover and active fill, 28 px rows, a 32 px touch row) sits
  in CSS Modules over the `--basalt-*` tokens.
- Note bodies render through `Markdown` with `contentTrust="trusted"`: the text is the owner's own
  vault, and the Obsidian markers (`dataCallout*`, `dataWikilink`) must survive the sanitizer.
- **Note measure:** the note view pins `--basalt-measure` to `68ch` (`packages/basalt-ui-obsidian/src/render/note-view.tsx`), not basalt's default (72ch again since basalt-ui 3.30.0; 54ch from 3.21.0 to 3.29.0). Canvas-measured on three vault paragraphs, 72ch rendered 82–86 characters a line; 68ch keeps the reading column in the comfortable range and keeps the look unchanged across the bump. Revert: drop `PROSE_MEASURE_STYLE` and its test to take the 72ch default.
