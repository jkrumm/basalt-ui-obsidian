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

None: the reader draws no chart. `basalt.tokens.ts` holds an empty `series`. The note graph (`VaultGraph`) is not a chart kind: it takes its colours from `--basalt-chart-1` to `--basalt-chart-5` by top folder (the biggest folder first, notes at the vault root in `--basalt-ink-faint`), read through a probe so they follow the scheme. Colour is never the only sign: each tone has its shape (circle, square, triangle, diamond, cross; the vault root a ring), drawn on the canvas and repeated in the key and the settings list from one outline (`graph/folder-mark.tsx`).

## App deviations

- **The note graph is a bespoke canvas** (`packages/basalt-ui-obsidian/src/graph`, listed under `bespoke` in `.basalt/manifest.json`): a force layout of about 500 notes and 2,000 links does not fit `CartesianChart`, and a node per DOM element would cost more than the layout. Marks are placed from state, colour comes from tokens only, and a list of the active note's neighbours stands in for the accessible tree a canvas lacks. Revert: delete the directory and its manifest entry.
- **The line diff of the note history is a bespoke surface** (`packages/basalt-ui-obsidian/src/history`, listed under `bespoke` in `.basalt/manifest.json`): basalt-ui has no diff view. An added line is tinted from `--basalt-good`, a removed one from `--basalt-bad`, and each carries a `+` or `-` marker, so colour is never the only sign. The revision list is basalt-ui's `RevisionList`. Revert: delete the directory and its manifest entry.
- The vault tree (`VaultNav`) is basalt-ui's `Tree`, rows at the density's control height; folder
  notes and Iconize icons are its only additions.
- The five browse panels are the app's own surface, since no shipped part is a flat list of notes with
  their folders. Their row chrome (neutral hover and active fill, 28 px rows, a 32 px touch row) sits
  in CSS Modules over the `--basalt-*` tokens.
- Note bodies render through `Markdown` with `contentTrust="trusted"`: the text is the owner's own
  vault, and the Obsidian markers (`dataCallout*`, `dataWikilink`) must survive the sanitizer.
- **Note measure:** the note view pins `--basalt-measure` to `68ch` (`packages/basalt-ui-obsidian/src/render/note-view.tsx`), not basalt's default (72ch again since basalt-ui 3.30.0; 54ch from 3.21.0 to 3.29.0). Canvas-measured on three vault paragraphs, 72ch rendered 82–86 characters a line; 68ch keeps the reading column in the comfortable range and keeps the look unchanged across the bump. Revert: drop `PROSE_MEASURE_STYLE` and its test to take the 72ch default.
