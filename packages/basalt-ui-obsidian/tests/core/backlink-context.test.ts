import { describe, expect, test } from 'bun:test'

import { extractBacklinkContext } from '../../src/core/backlink-context.js'
import type { VaultLink } from '../../src/core/types.js'

describe('extractBacklinkContext', () => {
  test('extracts the sentence containing the link, trimmed to a sentence boundary and stripped of markdown', () => {
    // Both paddings run well past the extractor's ±120-char window, so their marker words can
    // only show up in the result if the window (or its sentence-boundary trim) reaches too far.
    const farPrefix =
      'PREFIX_MARKER ' + 'padding '.repeat(20) + 'that ends this opening paragraph right here. '
    const farSuffix =
      ' This trailing paragraph exists purely to push the SUFFIX_MARKER well outside the window: ' +
      'padding '.repeat(20) +
      'so it never appears in the extracted context.'
    const body = `${farPrefix}The **bold** claim links to [[note|Note]] for proof.${farSuffix}`
    const testLink: VaultLink = {
      raw: '[[note|Note]]',
      target: 'note',
      alias: 'Note',
      embed: false,
    }

    const result = extractBacklinkContext(body, testLink)

    expect(result).toContain('The bold claim links to Note for proof.')
    expect(result).not.toContain('PREFIX_MARKER')
    expect(result).not.toContain('SUFFIX_MARKER')
    expect(result).not.toContain('**')
  })

  test('a context reads as plain text: wikilinks show alias or note name, tags are dropped', () => {
    const testLink: VaultLink = { raw: '[[a|b]]', target: 'a', alias: 'b', embed: false }
    const body =
      'Seen in [[folder/other note]] and <span class="x">in [[a|b]]</span><br> with [[c#h|]] too.'

    const result = extractBacklinkContext(body, testLink)

    expect(result).toBe('Seen in other note and in b with c too.')
  })

  test('a window edge never leaves a wikilink fragment', () => {
    const testLink: VaultLink = { raw: '[[target]]', target: 'target', embed: false }
    // Another link straddles the +/-120 window edge on both sides.
    const left = `[[far-left|${'x'.repeat(30)}]] ${'padding '.repeat(12)}`
    const right = ` ${'padding '.repeat(12)}[[far-right|${'y'.repeat(30)}]]`
    const body = `${left}[[target]]${right}`

    const result = extractBacklinkContext(body, testLink) ?? ''

    expect(result).toContain('target')
    expect(result).not.toContain(']')
    expect(result).not.toContain('[')
    expect(result).not.toContain('|')
  })

  test('a stray `<` in prose does not swallow the link', () => {
    const testLink: VaultLink = { raw: '[[target]]', target: 'target', embed: false }
    const result = extractBacklinkContext('Check x<y, see [[target]] and z>w.', testLink)
    expect(result).toBe('Check x<y, see target and z>w.')
  })

  test('self-closing tags and underscore names are dropped', () => {
    const testLink: VaultLink = { raw: '[[X]]', target: 'X', embed: false }
    expect(extractBacklinkContext('Intro text.<br/>See [[X]] here<my_tag>.', testLink)).toBe(
      'Intro text.See X here.',
    )
  })

  test('a plain link is found past an earlier embed of the same note', () => {
    const testLink: VaultLink = { raw: '[[X]]', target: 'X', embed: false }
    const result = extractBacklinkContext('Intro.\n\n![[X]]\n\nSee [[X]] here.', testLink)
    expect(result).toContain('See X here.')
  })

  test('returns undefined when the raw link text cannot be located in the body', () => {
    const testLink: VaultLink = { raw: '[[missing]]', target: 'missing', embed: false }
    expect(
      extractBacklinkContext('This body never mentions that link at all.', testLink),
    ).toBeUndefined()
  })
})
