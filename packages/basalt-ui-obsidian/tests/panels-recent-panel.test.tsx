/**
 * `VaultRecentPanel` — the one behavior worth a dedicated test is calendar-DAY bucketing across a
 * local-midnight boundary, since a naive `now - at < 24h` check gets exactly this case wrong: a note
 * touched late yesterday must land in "Yesterday" even when "now" is only a couple hours later, on
 * the other side of midnight.
 */
import { afterEach, beforeEach, describe, expect, setSystemTime, test } from 'bun:test'
import { render, screen, within } from '@testing-library/react'
import { VaultProvider } from '../src/context.js'
import { metaFor, shortRelative, VaultRecentPanel } from '../src/panels/recent-panel.js'
import { note, vaultIndex } from './support/vault.js'

describe('VaultRecentPanel', () => {
  beforeEach(() => {
    setSystemTime()
  })

  afterEach(() => {
    setSystemTime()
  })

  test('buckets a note touched late yesterday into "Yesterday" even just after local midnight', () => {
    // "Now" is 01:00 local time — only 2 hours after the yesterday-late note's own mtime, but on the
    // OTHER side of a calendar-day boundary. A `now - at < 24h` bucketing rule would wrongly call
    // this "Today"; a calendar-day rule must not.
    setSystemTime(new Date(2024, 0, 15, 1, 0, 0))
    const yesterdayLate = note({
      path: 'a.md',
      title: 'Yesterday Late',
      mtime: new Date(2024, 0, 14, 23, 0, 0).getTime(),
    })
    const todayEarly = note({
      path: 'b.md',
      title: 'Today Early',
      mtime: new Date(2024, 0, 15, 0, 30, 0).getTime(),
    })

    const index = vaultIndex([yesterdayLate, todayEarly])
    render(
      <VaultProvider index={index}>
        <VaultRecentPanel />
      </VaultProvider>,
    )

    const todayGroup = screen.getByText('Today').parentElement
    const yesterdayGroup = screen.getByText('Yesterday').parentElement
    expect(todayGroup).not.toBeNull()
    expect(yesterdayGroup).not.toBeNull()

    expect(within(todayGroup as HTMLElement).getByText('Today Early')).toBeDefined()
    expect(within(yesterdayGroup as HTMLElement).getByText('Yesterday Late')).toBeDefined()
    // Neither note leaks into the other's bucket.
    expect(within(todayGroup as HTMLElement).queryByText('Yesterday Late')).toBeNull()
    expect(within(yesterdayGroup as HTMLElement).queryByText('Today Early')).toBeNull()
  })

  test('drops a note with a non-finite mtime instead of rendering an invalid date', () => {
    setSystemTime(new Date(2024, 0, 15, 12, 0, 0))
    const stale = note({ path: 'c.md', title: 'Stale Bundle Note', mtime: Number.NaN })
    const fresh = note({
      path: 'd.md',
      title: 'Fresh Note',
      mtime: new Date(2024, 0, 15, 11, 0, 0).getTime(),
    })

    const index = vaultIndex([stale, fresh])
    render(
      <VaultProvider index={index}>
        <VaultRecentPanel />
      </VaultProvider>,
    )

    expect(screen.getByText('Fresh Note')).toBeDefined()
    expect(screen.queryByText('Stale Bundle Note')).toBeNull()
  })
})

const MINUTE = 60_000
const HOUR = 3_600_000
const DAY = 86_400_000
const WEEK = 604_800_000

describe('shortRelative', () => {
  test('minutes: below one hour, floored at 1m for a near-zero delta', () => {
    expect(shortRelative(5 * MINUTE)).toBe('5m')
    expect(shortRelative(0)).toBe('1m')
  })

  test('hours: below one day', () => {
    expect(shortRelative(3 * HOUR)).toBe('3h')
  })

  test('days: below one week', () => {
    expect(shortRelative(3 * DAY)).toBe('3d')
  })

  test('weeks: one week and beyond', () => {
    expect(shortRelative(2 * WEEK)).toBe('2w')
  })
})

describe('metaFor', () => {
  test('within a year, delegates to the compact relative form', () => {
    const now = new Date(2024, 5, 15).getTime()
    expect(metaFor(now - 3 * HOUR, now, () => 'unused')).toBe('3h')
  })

  test('past one year, hands the date to the formatter', () => {
    const now = new Date(2024, 5, 15).getTime()
    const at = new Date(2022, 0, 3).getTime()
    expect(metaFor(at, now, (ms) => `on ${String(ms)}`)).toBe(`on ${String(at)}`)
  })
})
