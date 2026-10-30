import assert from 'node:assert/strict'
import test from 'node:test'

import {
  getContentModeClass,
  getLocalBlueThemeCss,
  shouldApplyLocalBlueTheme
} from '../src/renderer/src/lib/browser-first.mjs'

test('a connected local session receives the full browser-first content area', () => {
  assert.equal(
    getContentModeClass({ browserFirst: true, connectionId: 'local', view: 'connected' }),
    'browser-first-content'
  )
  assert.equal(
    getContentModeClass({ browserFirst: true, connectionId: 'remote', view: 'connected' }),
    'desktop-content'
  )
  assert.equal(
    getContentModeClass({ browserFirst: true, connectionId: 'local', view: 'welcome' }),
    'desktop-content'
  )
})

test('the blue theme is defined for the local Open WebUI connection only', () => {
  const css = getLocalBlueThemeCss()

  assert.equal(shouldApplyLocalBlueTheme('local'), true)
  assert.equal(shouldApplyLocalBlueTheme('remote-1'), false)
  assert.equal(shouldApplyLocalBlueTheme(''), false)
  assert.match(css, /--owui-desktop-blue/)
  assert.match(css, /#081a33/i)
  assert.match(css, /#f8fbff/i)
})

test('the local theme keeps navigation, cards, and chat input visually distinct', () => {
  const css = getLocalBlueThemeCss()

  assert.match(css, /--owui-desktop-blue-sidebar/)
  assert.match(css, /--owui-desktop-blue-surface/)
  assert.match(css, /--owui-desktop-blue-input/)
  assert.match(css, /border-radius: 16px/)
})
