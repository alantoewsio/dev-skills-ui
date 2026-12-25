import assert from 'node:assert/strict'
import { test } from 'node:test'

import { composeBody, fillArgv, findCreateCommand, findRecordCommands, parseRecord } from '../backlog.ts'

const GITHUB_DOC = [
  '## Idea operations',
  '- **Read**: `gh issue view <n> --json number,title,body,labels,state,createdAt`.',
  '- **List by status**: `gh issue list --label idea --label idea:<status> --state all --limit 1000 --json number,title,body,createdAt`.',
].join('\n')

const GITHUB_WRITE_DOC = [
  GITHUB_DOC,
  // The GitHub template's own line, as setup-dev-skills writes it.
  '- **Edit name, description, score or links**: write the title and the whole body back in one command, every body line you are not changing kept as it was: `gh issue edit <n> --title "<name>" --body "<body>"`.',
].join('\n')

test('the create operation is found, and refused when it needs a shell', () => {
  assert.equal(findCreateCommand('- **Create**: `gh issue create --title "<name>" --body "<body>"`.'), 'gh issue create --title "<name>" --body "<body>"')
  assert.equal(findCreateCommand('- **Create**: `echo "<name>" | tee "<body>"`.'), null)
})

test('the read and edit operations fill whole arguments, never a shell', () => {
  const ops = findRecordCommands(GITHUB_WRITE_DOC)

  assert.notEqual(ops, null)
  assert.deepEqual(fillArgv(ops?.read ?? '', { n: '11' }), [
    'gh', 'issue', 'view', '11', '--json', 'number,title,body,labels,state,createdAt',
  ])
  assert.deepEqual(fillArgv(ops?.edit ?? '', { n: '11', name: 'say "hi"; rm -rf', body: 'Score: 1\n\nA $HOME `x`' }), [
    'gh', 'issue', 'edit', '11', '--title', 'say "hi"; rm -rf', '--body', 'Score: 1\n\nA $HOME `x`',
  ])
})

test('an edit operation without its placeholders, or without a read, is not one the server can run', () => {
  const prose = [
    GITHUB_DOC,
    '- **Edit name, description, score or links**: rewrite the title or the body lines in place with `gh issue edit <n> --title "..."` / `--body "..."`.',
  ].join('\n')
  const noRead = GITHUB_WRITE_DOC.replace(/^- \*\*Read\*\*.*$/m, '')

  assert.equal(findRecordCommands(prose), null)
  assert.equal(findRecordCommands(noRead), null)
  assert.equal(findRecordCommands('- **Edit name, description, score or links**: rewrite the heading or the lines in place.'), null)
})

test('a read Idea gives its name, description, Score and the record to compare', () => {
  const github = parseRecord(JSON.stringify({ number: 11, title: 'edit ui', body: 'Score: 2\nLinked: #4\nAdded: 2026-01-02\n\nFirst line.\nSecond line.\n' }))
  const gitlab = parseRecord(JSON.stringify({ iid: 3, title: 'x', description: 'Score: 0\nLinked: none\n\n' }))

  assert.deepEqual(github, {
    id: 11,
    name: 'edit ui',
    description: 'First line.\nSecond line.',
    score: 2,
    title: 'edit ui',
    body: 'Score: 2\nLinked: #4\nAdded: 2026-01-02\n\nFirst line.\nSecond line.\n',
  })
  assert.equal(gitlab.description, '')
  assert.equal(gitlab.id, 3)
})

test('a written body keeps the record lines it does not own', () => {
  const body = 'Score: 2\r\nLinked: #4\r\nAdded: 2026-01-02\r\n\r\nOld words.'

  assert.equal(composeBody(body, 7, 'New words.\nMore.'), 'Score: 7\nLinked: #4\nAdded: 2026-01-02\n\nNew words.\nMore.')
  assert.equal(composeBody('Linked: none\n\nOld.', 1, 'New.'), 'Score: 1\nLinked: none\n\nNew.')
  assert.equal(composeBody('', 0, 'Only a description.'), 'Score: 0\nLinked: none\n\nOnly a description.')
})

test('a body with no record lines is all description, and record lines keep their order', () => {
  const plain = parseRecord(JSON.stringify({ number: 1, title: 't', body: 'Just words.\nNo header.' }))

  assert.equal(plain.description, 'Just words.\nNo header.')
  assert.equal(plain.score, 0)
  assert.equal(composeBody('Just words.', 2, 'New.'), 'Score: 2\nLinked: none\n\nNew.')
  assert.equal(composeBody('Linked: #4\nScore: 1\n\nOld.', 6, 'New.'), 'Linked: #4\nScore: 6\n\nNew.')
})
