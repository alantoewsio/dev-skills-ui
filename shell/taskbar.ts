// Asks Windows to pin this app to the taskbar. Windows 11 lets an app ask for
// itself, while its window is in front, and shows the user a prompt of its
// own; an installer may not ask, and nothing can pin without the user. The
// app needs a shortcut in the Start menu with its id.
//
// The API is WinRT's Windows.UI.Shell.TaskbarManager. Electron doesn't offer
// it, so its methods are called by their place in windows.ui.shell.idl.

import { setTimeout as wait } from 'node:timers/promises'

import koffi from 'koffi'

const MANAGER = 'Windows.UI.Shell.TaskbarManager'
const STATICS = 'db32ab74-de52-4fe6-b7b6-95ff9f8395df'
// Only there where a desktop app may use the manager.
const DESKTOP_SUPPORT = 'cdfefd63-e879-4134-b9a7-8283f05f9480'
const ASYNC_INFO = '00000036-0000-0000-c000-000000000046'

// Places in an interface: 0 to 2 are IUnknown's, 3 to 5 IInspectable's.
const QUERY_INTERFACE = 0
const GET_DEFAULT = 6
const IS_SUPPORTED = 6
const IS_PINNING_ALLOWED = 7
const IS_PINNED = 8
const REQUEST_PIN = 10
const STATUS = 7
const RESULTS = 8

const STARTED = 0
const COMPLETED = 1
const LOOK_MS = 250
const LONGEST_MS = 5 * 60_000

export type PinAnswer = 'pinned' | 'declined' | 'cannot'

const guid = (text: string) => {
  const hex = text.replaceAll('-', '')
  const bytes = Buffer.from(hex, 'hex')

  bytes.subarray(0, 4).reverse()
  bytes.subarray(4, 6).reverse()
  bytes.subarray(6, 8).reverse()

  return bytes
}

const load = () => {
  const winrt = koffi.load('combase.dll')
  const WindowsCreateString = winrt.func('int __stdcall WindowsCreateString(str16 text, uint32_t length, _Out_ void **made)')
  const RoGetActivationFactory = winrt.func('int __stdcall RoGetActivationFactory(void *name, const uint8_t *id, _Out_ void **factory)')
  const giving = koffi.proto('int __stdcall DevSkillsGiving(void *self, _Out_ void **given)')
  const telling = koffi.proto('int __stdcall DevSkillsTelling(void *self, _Out_ int32_t *told)')
  const querying = koffi.proto('int __stdcall DevSkillsQuerying(void *self, const uint8_t *id, _Out_ void **given)')

  const check = (result: number) => {
    if (result < 0) {
      throw new Error(`Windows error 0x${(result >>> 0).toString(16)}`)
    }
  }
  const method = (self: unknown, place: number, type: unknown) => koffi.decode(koffi.decode(koffi.decode(self, 'void *'), place * 8, 'void *'), type as never)

  const give = (self: unknown, place: number): unknown => {
    const given = [null]

    check(method(self, place, giving)(self, given))

    return given[0]
  }
  // A WinRT boolean is one byte; the rest of the number stays 0.
  const tell = (self: unknown, place: number): number => {
    const told = [0]

    check(method(self, place, telling)(self, told))

    return told[0] as number
  }
  const query = (self: unknown, id: string): unknown => {
    const given = [null]

    check(method(self, QUERY_INTERFACE, querying)(self, guid(id), given))

    return given[0]
  }
  const factoryOf = (name: string): unknown => {
    const made = [null]
    const factory = [null]

    check(WindowsCreateString(name, name.length, made))
    check(RoGetActivationFactory(made[0], guid(STATICS), factory))

    return factory[0]
  }

  return { give, tell, query, factoryOf }
}

export const askToPin = async (): Promise<PinAnswer> => {
  if (process.platform !== 'win32') {
    return 'cannot'
  }

  // What is taken here is few and small, and is let go when the app ends.
  const { give, tell, query, factoryOf } = load()
  const answerTo = async (operation: unknown): Promise<boolean> => {
    const info = query(operation, ASYNC_INFO)
    const end = Date.now() + LONGEST_MS

    while (tell(info, STATUS) === STARTED) {
      if (Date.now() > end) {
        return false
      }

      await wait(LOOK_MS)
    }

    if (tell(info, STATUS) !== COMPLETED) {
      throw new Error('Windows did not answer.')
    }

    return tell(operation, RESULTS) !== 0
  }

  const factory = factoryOf(MANAGER)

  query(factory, DESKTOP_SUPPORT)
  const manager = give(factory, GET_DEFAULT)

  if (tell(manager, IS_SUPPORTED) === 0 || tell(manager, IS_PINNING_ALLOWED) === 0) {
    return 'cannot'
  }

  if (await answerTo(give(manager, IS_PINNED))) {
    return 'pinned'
  }

  return (await answerTo(give(manager, REQUEST_PIN))) ? 'pinned' : 'declined'
}
