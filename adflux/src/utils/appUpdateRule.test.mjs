// Run: node --test src/utils/appUpdateRule.test.mjs
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { needsReinstall, REINSTALL_FROM } from './appUpdateRule.js'

test('old_app_to_new_key_app_needs_reinstall', () => {
  assert.equal(REINSTALL_FROM, 97000)
  assert.equal(needsReinstall(96019, 97000), true)
  assert.equal(needsReinstall(96020, 97005), true)
})
test('updates_between_old_versions_do_not', () => { assert.equal(needsReinstall(96018, 96019), false) })
test('already_on_the_new_key_app_does_not', () => {
  assert.equal(needsReinstall(97000, 97001), false)
  assert.equal(needsReinstall(97000, 97000), false)
})
test('unknown_installed_version_is_treated_as_old', () => { assert.equal(needsReinstall(0, 97000), true) })
