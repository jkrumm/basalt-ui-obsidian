# Graph page (`/graph`) and the note page's local graph

- **Who opens it:** the reader of a vault who wants to see how notes connect, either the whole vault or the neighbourhood of the note they are on.
- **The question:** what is this note linked with, and where are the hubs and clusters of the vault?
- **The figures:** none. The picture is the answer: a dot per note, sized by its links and coloured by its top folder, a line per link. The shell's crumb names the page, so no heading and no card title above it.
- **Surface:** one `Card` holding `VaultGraph`, sized by its frame (84 dvh on the page, 20 rem on a note). The note page shows the depth-2 local graph under Backlinks, only when the note has a link.
- **Interaction:** hover lifts a note and its neighbours, click opens the note, drag pans, wheel zooms, Tab reaches the list of the active note's neighbours.
- **Colour:** `--basalt-chart-1..5` by top folder (the biggest folder first, or the order the app passes as `folders`), `--basalt-ink-faint` for notes at the vault root. The reader keeps an empty series dictionary: the graph is not a chart kind, it is a bespoke canvas (`.basalt/manifest.json` `bespoke`).
