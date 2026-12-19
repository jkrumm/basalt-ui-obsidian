/**
 * The note history port: the revisions of one note and the text of each. Read-only — the package
 * never writes a revision, and restoring one is the host's. `./history-git.ts` implements it over a
 * git repository; a server implements it over whatever keeps its history.
 */

export type Revision = {
  readonly id: string
  /** When it was saved, in epoch ms. */
  readonly at: number
  readonly subject?: string
  readonly author?: string
}

export type NoteHistory = {
  /** The revisions of the note at this vault-relative path, newest first; none for an unknown path. */
  list(path: string): Promise<readonly Revision[]>
  /** The note's whole text at one of the revisions `list` returned for this path. */
  read(path: string, id: string): Promise<string>
}
