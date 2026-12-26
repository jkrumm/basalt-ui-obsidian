/**
 * `registerServiceWorker`'s `controllerchange` reload: a first visit's claim is no new build, every
 * later change is one.
 */
import { afterEach, describe, expect, spyOn, test } from 'bun:test'
import { registerServiceWorker } from '../src/lib/sw-update.js'

const originalWorker = Object.getOwnPropertyDescriptor(navigator, 'serviceWorker')
const originalReload = Object.getOwnPropertyDescriptor(globalThis.location, 'reload')

/** Registers against a fake container; returns how to fire a change and how often the page reloaded. */
function start(
  controller: object | null,
  register: () => Promise<unknown> = () => new Promise(() => {}),
) {
  const container = Object.assign(new EventTarget(), {
    controller,
    register,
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

  for (const [name, register, say] of [
    ['registration', () => Promise.reject(new Error('no')), 'Service worker registration failed'],
    [
      'update check',
      () => Promise.resolve({ update: () => Promise.reject(new Error('no')) }),
      'Service worker update check failed',
    ],
  ] as const) {
    test(`a failed ${name} is logged, not left unhandled`, async () => {
      const logged = spyOn(console, 'warn').mockImplementation(() => {})
      // The poll's timer fires at once, and once.
      const interval = spyOn(globalThis, 'setInterval').mockImplementation(((run: () => void) => {
        run()
        return 0
      }) as unknown as typeof setInterval)
      try {
        start(null, register)
        globalThis.dispatchEvent(new Event('load'))
        await new Promise((resolve) => setTimeout(resolve, 0))

        expect(logged.mock.calls.map((call) => call[0])).toContain(say)
      } finally {
        interval.mockRestore()
        logged.mockRestore()
      }
    })
  }

  test('a page a worker already controls reloads on the first change, once', () => {
    const page = start({})

    page.change()
    page.change()

    expect(page.reloads()).toBe(1)
  })
})
