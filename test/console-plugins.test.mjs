import assert from 'node:assert/strict'
import { test } from 'node:test'
import { installedConsolePlugins, manageConsolePlugin } from '../src/console-plugins.js'

test('console discovers optional plugins and dispatches only installed services', async () => {
  assert.deepEqual(installedConsolePlugins(), {
    'life-core': false,
    'daily-schedule': false,
    apartment: false,
  })
  const request = { action: 'cycle', minutes: 120 }
  assert.deepEqual(await manageConsolePlugin('life-core', 'session-test', request), { installed: false })
  globalThis.__loomLifeCoreManage = (sessionId, input) => ({ sessionId, input })
  try {
    assert.equal(installedConsolePlugins()['life-core'], true)
    assert.deepEqual(await manageConsolePlugin('life-core', 'session-test', request), {
      installed: true,
      data: { sessionId: 'session-test', input: request },
    })
    assert.deepEqual(await manageConsolePlugin('constructor'), { installed: false })
    assert.deepEqual(await manageConsolePlugin('apartment'), { installed: false })
  } finally {
    delete globalThis.__loomLifeCoreManage
  }
  assert.equal(installedConsolePlugins()['life-core'], false)
})
