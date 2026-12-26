/**
 * `registerServiceWorker`'s `controllerchange` reload: a first visit's claim is no new build, every
 * later change is one.
 */
import { afterEach, describe, expect, test } from 'bun:test'
import { registerServiceWorker } from '../src/lib/sw-update.js'

const originalWorker = Object.getOwnPropertyDescriptor(navigator, 'serviceWorker')
const originalReload = Object.getOwnPropertyDescriptor(globalThis.location, 'reload')

/** Registers against a fake container; returns how to fire a change and how often the page reloaded. */
function start(controller: object | null) {
  const container = Object.assign(new EventTarget(), {
    controller,
    register: () => new Promise(() => {}),
  })
  let reloads = 0
  Object.defineProperty(navigator, 'serviceWorker', { configurable: true, value: container })
  Object.defineProperty(globalThis.location, 'reload', {
    configurable: true,
    value: () => {
      reloads += 1
    },
  })
  registerServiceWorker()
  return {
    change: () => container.dispatchEvent(new Event('controllerchange')),
    reloads: () => reloads,
  }
}

afterEach(() => {
  if (originalWorker) Object.defineProperty(navigator, 'serviceWorker', originalWorker)
  else Reflect.deleteProperty(navigator, 'serviceWorker')
  if (originalReload) Object.defineProperty(globalThis.location, 'reload', originalReload)
  else Reflect.deleteProperty(globalThis.location, 'reload')
})

describe('registerServiceWorker', () => {
  test('a first visit does not reload when the worker claims it, and a later build does', () => {
    const page = start(null)

    page.change()
    expect(page.reloads()).toBe(0)

    page.change()
    expect(page.reloads()).toBe(1)
  })

  test('a page a worker already controls reloads on the first change, once', () => {
    const page = start({})

    page.change()
    page.change()

    expect(page.reloads()).toBe(1)
  })
})
