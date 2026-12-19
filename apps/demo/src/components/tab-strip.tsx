/**
 * The open notes above the page, and the host's half of tabs: Cmd or Ctrl click and middle click on
 * a note link open it in a tab of its own, as in Obsidian.
 */
import { useEffect } from 'react'
import { useNavigate } from '@tanstack/react-router'
import { NoteTabs, localTabsStore, useVault } from 'basalt-ui-obsidian'
import { openNote } from 'basalt-ui-obsidian/core'
import { useOpenNote } from '../lib/open-note'
import { decodeSlugPath } from '../lib/slug-path'

function useNewTabClicks(): void {
  const { index } = useVault()
  const navigate = useNavigate()

  useEffect(() => {
    const open = (event: MouseEvent): void => {
      const asked = event.type === 'auxclick' ? event.button === 1 : event.metaKey || event.ctrlKey
      if (!asked || !(event.target instanceof Element)) return
      const link = event.target.closest('a[href]')
      // A tab's own link is the strip's: a middle click there closes the tab.
      if (!(link instanceof HTMLAnchorElement) || link.closest('[data-slot="document-tabs"]'))
        return
      if (link.origin !== window.location.origin) return
      const note = index.bySlug.get(decodeSlugPath(link.pathname.slice(1)))
      if (note === undefined) return
      // Capture phase: neither the browser nor the router follows the link too.
      event.preventDefault()
      event.stopPropagation()
      const store = localTabsStore()
      store.write(openNote(store.read(), note.path, { newTab: true }))
      void navigate({ to: `${link.pathname}${link.hash}` as never })
    }
    document.addEventListener('click', open, true)
    document.addEventListener('auxclick', open, true)
    return () => {
      document.removeEventListener('click', open, true)
      document.removeEventListener('auxclick', open, true)
    }
  }, [index, navigate])
}

export function TabStrip({ activePath }: { readonly activePath: string | undefined }) {
  const open = useOpenNote()
  useNewTabClicks()
  return <NoteTabs activePath={activePath} onOpen={open} className="px-4 pt-2" />
}
