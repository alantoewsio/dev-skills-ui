// Every plugin skill the UI runs or lets a turn call is named once, in
// skills.ts, and each name is a skill the plugin ships. This fails when a
// skill is renamed or removed and the UI still names it.
// Skipped without a plugin folder to look in (plugin.ts).
import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import { test } from 'node:test'

import { pluginPath, skipWithoutPlugin } from './plugin.ts'
import { PLUGIN_SKILLS, SKILLS, STEP_SKILLS } from '../skills.ts'

const BUCKETS = ['engineering', 'productivity', 'planning']
const shipped = (name: string): boolean => BUCKETS.some(bucket => existsSync(pluginPath('skills', bucket, name, 'SKILL.md')))
const IDEA = { statuses: ['grooming' as const], isOpen: true, linked: [] }

test('every plugin skill the UI names is one the plugin ships', { skip: skipWithoutPlugin }, () => {
  for (const name of PLUGIN_SKILLS) {
    assert.ok(shipped(name), name)
  }
})

test('the registry and the stage steps name only those skills', () => {
  for (const [key, entry] of Object.entries(SKILLS)) {
    const named = typeof entry.skill === 'string' ? [entry.skill] : [entry.skill(IDEA), entry.skill({ ...IDEA, linked: [90] })]

    for (const name of [...named, ...entry.readSkills, ...entry.writeSkills]) {
      assert.ok((PLUGIN_SKILLS as readonly string[]).includes(name), `${key}: ${name}`)
    }
  }

  for (const name of Object.values(STEP_SKILLS)) {
    assert.ok((PLUGIN_SKILLS as readonly string[]).includes(name), name)
  }
})

test('Setup runs the shipped setup-dev-skills, one of those skills', { skip: skipWithoutPlugin }, () => {
  assert.equal((SKILLS as Record<string, { skill: unknown }>).setup?.skill, 'setup-dev-skills')
  assert.ok((PLUGIN_SKILLS as readonly string[]).includes('setup-dev-skills'))
  assert.ok(shipped('setup-dev-skills'))
})
