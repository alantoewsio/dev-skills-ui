// Reads a project's tracker doc: the commands of its **Idea operations**, and
// an Idea's record in what they print. A copy of the reader the dev-skills
// pane has in alantoewsio/skills (hooks/backlog.ts), cut down to what this
// server uses. That doc's format is the contract between the two repos.

// The command in the first backticks of the operation labelled `label`, when
// it holds every placeholder and needs no shell once they are taken out.
const findCommand = (trackerDoc: string, label: string, placeholders: readonly string[]): string | null => {
  const line = trackerDoc
    .split(/\r?\n/)
    .find(one => one.includes(`**${label}**`))
  const command = line?.match(/`([^`]+)`/)?.[1]?.trim()

  if (command === undefined || placeholders.some(name => !command.includes(`<${name}>`))) {
    return null
  }

  const bare = placeholders.reduce((text, name) => text.replaceAll(`<${name}>`, ''), command)

  return /[|<>;&$`]/.test(bare) ? null : command
}

export type RecordCommands = { read: string; edit: string }

// The tracker's Read and Edit operations, when both are single commands the
// server can fill in. A local-files tracker has neither.
export const findRecordCommands = (trackerDoc: string): RecordCommands | null => {
  const read = findCommand(trackerDoc, 'Read', ['n'])
  const edit = findCommand(trackerDoc, 'Edit name, description, score or links', ['n', 'name', 'body'])

  return read === null || edit === null ? null : { read, edit }
}

// The tracker's Create operation, when it is one command with the name and
// body to fill in, for Add Idea.
export const findCreateCommand = (trackerDoc: string): string | null => findCommand(trackerDoc, 'Create', ['name', 'body'])

// Splits the command first, then swaps each `<placeholder>` inside a token,
// so a value is always whole arguments' text and never parsed as a command.
export const fillArgv = (command: string, values: Record<string, string>): string[] =>
  splitArgv(command).map(token =>
    token.replace(/<(\w+)>/g, (whole, name: string) => values[name] ?? whole),
  )

export type IdeaRecord = {
  id: number
  name: string
  description: string
  score: number
  // The title and body as read, to tell whether they changed before a write.
  title: string
  body: string
}

const RECORD_LINE = /^(Score|Linked|Added):/

// The record lines (`Score:`, `Linked:`, `Added:`) the body opens with, and
// the description after them. A body that opens with anything else (an issue
// written outside the skills) is all description.
const splitBody = (body: string): { head: string[]; description: string } => {
  const lines = body.replace(/\r\n/g, '\n').split('\n')
  const end = lines.findIndex(line => !RECORD_LINE.test(line))
  const head = end === -1 ? lines : lines.slice(0, end)

  return { head, description: lines.slice(head.length).join('\n').trim() }
}

// Reads the tracker's Read output (GitHub's or GitLab's field names).
export const parseRecord = (json: string): IdeaRecord => {
  const issue = JSON.parse(json) as RawIssue
  const body = issue.body ?? issue.description ?? ''
  const title = issue.title ?? ''

  return {
    id: issue.number ?? issue.iid ?? 0,
    name: title,
    description: splitBody(body).description,
    score: scoreOf(body),
    title,
    body,
  }
}

// The body to write: the new Score and description, every other record line
// kept as it was, in its place. A body with no record lines gets the Record
// format's own.
export const composeBody = (body: string, score: number, description: string): string => {
  const { head } = splitBody(body)
  const scoreLine = `Score: ${score}`
  const lines = head.length === 0 ? [scoreLine, 'Linked: none'] : head.map(line => (/^Score:/.test(line) ? scoreLine : line))

  return [...(lines.some(line => line === scoreLine) ? lines : [scoreLine, ...lines]), '', description.trim()].join('\n')
}

// Splits a command line into argv, honouring single and double quotes.
const splitArgv = (command: string): string[] => {
  const argv: string[] = []
  let current = ''
  let quote: string | null = null
  let hasToken = false

  for (const char of command) {
    if (quote !== null) {
      if (char === quote) {
        quote = null
      } else {
        current += char
      }
    } else if (char === '"' || char === "'") {
      quote = char
      hasToken = true
    } else if (/\s/.test(char)) {
      if (hasToken) {
        argv.push(current)
        current = ''
        hasToken = false
      }
    } else {
      current += char
      hasToken = true
    }
  }

  if (hasToken) {
    argv.push(current)
  }

  return argv
}

type RawIssue = {
  number?: number
  iid?: number
  title?: string
  body?: string | null
  description?: string | null
  createdAt?: string
  created_at?: string
}

const scoreOf = (body: string): number => {
  const match = body.match(/^Score:\s*(\d+)/m)

  return match?.[1] === undefined ? 0 : Number(match[1])
}
