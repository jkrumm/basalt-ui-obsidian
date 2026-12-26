/**
 * `BookmarkToggle` — the star that adds a note to the favourites and takes it out again. It reads
 * `useBookmarks()`, so it draws nothing when `VaultProvider` has no `bookmarks` store: a read-only
 * reader has no star to press. Its look is
 * `bookmark-toggle.css`'s `[data-favourite-toggle]`. The sheet is imported here so a consumer that imports only this
 * component gets its look; `package.json` lists the CSS as side-effectful, since the rest of the package is
 * `sideEffects: false` and a bundler that honours that flag may drop the bare import. The glyph is inline SVG, the `TaskCheckboxGlyph` pattern, so the
 * package takes no icon library.
 */
import { Pressable } from 'basalt-ui/ui/button'
import './bookmark-toggle.css'
import { useBookmarks } from './use-bookmarks.js'

export type BookmarkToggleProps = {
  /** Vault-relative path of the note, as `VaultNote.path`. */
  readonly path: string
}

function StarGlyph({ filled }: { readonly filled: boolean }) {
  return (
    <svg
      width={16}
      height={16}
      viewBox="0 0 24 24"
      fill={filled ? 'currentColor' : 'none'}
      stroke="currentColor"
      strokeWidth={1.5}
      strokeLinejoin="round"
      aria-hidden
    >
      <path d="M12 3.5l2.6 5.3l5.9.85l-4.25 4.15l1 5.85L12 16.9l-5.25 2.75l1-5.85L3.5 9.65l5.9-.85z" />
    </svg>
  )
}

export function BookmarkToggle({ path }: BookmarkToggleProps) {
  const { writable, has, toggle } = useBookmarks()
  if (!writable) return null
  const on = has(path)
  return (
    <Pressable
      size="none"
      data-favourite-toggle=""
      aria-pressed={on}
      aria-label={on ? 'Remove from favourites' : 'Add to favourites'}
      onClick={() => {
        // The store notifies only on success, so a rejected write leaves the star as it was.
        // oxlint-disable-next-line eslint/no-console -- the package has no toast of its own
        toggle(path)?.catch((error: unknown) => console.error('Favourite not saved', error))
      }}
    >
      <StarGlyph filled={on} />
    </Pressable>
  )
}
