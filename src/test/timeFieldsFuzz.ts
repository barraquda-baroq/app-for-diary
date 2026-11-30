// テスト用: 登録・詳細の画面の時刻の欄を、乱数で作った手順（打つ・離れる・一覧から選ぶ・戻る・待つ・ほかの端末で値が替わる・閉じる）で
// 動かす（docs/SPEC.md の 12.4・22. の「段階3の2回目の答えの結合の版（c36306b）を試した答え（入力のキャンセルの後に打てなくなる）」）。
// generate の away を true にすると、裏に回る（打ちかけを決めてしばらく戻らない）と、欄にフォーカスがあるままのほかの端末の変更も混ぜる
// （混ぜない時の手順は、混ぜる前と同じ）。generateMore は、それに欄の中で変換を決める（候補・確定を押す）・キーボードが変換を終えた
// ことにして印だけ残す・閉じた後に裏に回る・何度も裏に回るも混ぜる（generate とは別の手順）。
// iPhone・iPad は、WebKit の変換を真似て変換の途中のまま離れる（composing）のと、同じ字を変換を決めてから打つ（plain。Android・PC と
// 同じ道）の2通りで流し、保存した値・決めた回数・欄の字・元に戻すの数を比べる（compare）。Android・PC は、Chromium の変換の3通り
// （変換を使わない・離れる時に変換の終わりが来る・来ない）で流す。手順は種（id）から決まるので、同じ id は同じ手順
import { act, fireEvent, screen } from '@testing-library/react'
import { vi } from 'vitest'
import { mkItem } from '../domain/testData'
import type { Item } from '../domain/types'
import { screenOf } from '../features/calendar/common/calendarHistory'
import { PAGE_ID } from '../features/calendar/common/sheets'
import { testIds } from '../features/calendar/common/testIds'
import { resetListDraftsForTests } from '../features/lists/common/listDraft'
import { resetListPopupsForTests } from '../features/lists/common/listPopups'
import { consumeBackPress } from '../features/top/closeApp'
import { closeShownList, listOpenNow } from '../features/top/listBack'
import { resetTypingFlickForTests } from '../features/top/typingCancel'
import { createAppHistory, setHistoryHandler } from '../history/appHistory'
import type { SingleEntryHistory } from '../history/singleEntryHistory'
import { actions } from '../store/actions'
import { getData } from '../store/appStore'
import { flushAllDrafts } from '../store/draftRegistry'
import { DEFAULT_PREFS, initialCalendarUi, useCalendarUi, usePrefs, useStackedLists, useToasts } from '../store/uiStore'
import { resetUndoForTests, useUndo } from '../store/undoStore'
import { deferUntilCompositionEnd } from '../ui/compositionEnd'
import { cancelAllDialogs } from '../ui/dialogs'
import * as device from '../ui/device'
import { FakeWindow } from './fakeHistoryWindow'
import { renderAt } from './renderCalendar'
import { commitLog, realEditTimes } from './timeFieldsFuzzLog'
import { imitateWebkitIme, type WebkitIme } from './webkitIme'

// ---------------------------------------------------------------- 手順

export type F = 'start' | 'end'
export type Step =
  | { k: 'focus'; f: F }
  | { k: 'type'; d: string; how: 'replace' | 'append' }
  | { k: 'leave'; to: 'other' | 'memo' | 'title' | 'heading' }
  | { k: 'pick'; v: string }
  | { k: 'wait'; ms: number }
  | { k: 'back' }
  | { k: 'external'; patch: { startTime?: string | null; endTime?: string | null } }
  | { k: 'away'; ms: number }
  | { k: 'settle' }
  | { k: 'confirm' }
  | { k: 'drop' }
  | { k: 'end'; how: 'register' | 'close' | 'flick' | 'toast' | 'quiet'; away?: number }

export interface Seq {
  id: number
  sheet: 'detail' | 'register'
  item: string
  lateMs: number
  steps: Step[]
}

/** composing・plain は iPhone・iPad、and- は Android・PC（and-plain: 変換を使わない、and-endblur: 離れる時に終わりが来る、and-noend: 来ない） */
export type Mode = 'composing' | 'plain' | 'and-plain' | 'and-endblur' | 'and-noend'

const DETAIL_ITEMS: Record<string, Partial<Item>> = {
  o1: { title: '面談', start: '2026-11-10', startTime: '09:00', endTime: '10:00' },
  o2: { title: '散歩の会', start: '2026-11-11' },
  o3: { title: '朝会', start: '2026-11-12', startTime: '09:00' },
  m3: { title: '研修', start: '2026-11-10', due: '2026-11-12', startTime: '09:00', endTime: '18:00' },
  m3b: { title: '展示', start: '2026-11-10', due: '2026-11-12' },
  m4: { title: '出張', start: '2026-11-10', due: '2026-11-13', startTime: '09:00', endTime: '18:00' },
  m4s: { title: '合宿', start: '2026-11-10', due: '2026-11-13', startTime: '09:00' },
}
const REGISTER_ITEMS: Record<string, { due: string | null; startTime?: string; endTime?: string }> = {
  r1t: { due: null, startTime: '09:00', endTime: '10:00' },
  r1n: { due: null },
  r3t: { due: '2026-11-12', startTime: '09:00', endTime: '18:00' },
  r4n: { due: '2026-11-13' },
  r4s: { due: '2026-11-13', startTime: '09:00' },
}
const REG_TITLE = '会議ふぁず'

function rng(seed: number) {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}
function pickW<T>(r: () => number, xs: [T, number][]): T {
  const total = xs.reduce((s, [, w]) => s + w, 0)
  let x = r() * total
  for (const [v, w] of xs) {
    x -= w
    if (x < 0) return v
  }
  return xs[xs.length - 1][0]
}

const DIGITS: [string, number][] = [
  ['0', 4],
  ['00', 2],
  ['０', 2],
  ['000', 1],
  ['0000', 1],
  ['9', 3],
  ['９', 1],
  ['900', 3],
  ['９００', 1],
  ['0900', 1],
  ['930', 3],
  ['９３０', 2],
  ['1030', 2],
  ['１０３０', 1],
  ['10', 2],
  ['12', 1],
  ['1200', 1],
  ['18', 1],
  ['1800', 1],
  ['2400', 3],
  ['２４００', 1],
  ['24', 1],
  ['2', 2],
  ['200', 1],
  ['23', 1],
  ['2359', 1],
  ['1', 1],
  ['5', 1],
  ['059', 1],
  ['99', 1],
  ['2460', 1],
  ['７７', 1],
  ['あ', 1],
  ['', 1.5],
]
const APPEND: [string, number][] = [
  ['0', 4],
  ['00', 2],
  ['3', 1],
  ['30', 2],
  ['5', 1],
  ['９', 1],
]
const PICKS: Record<F, [string, number][]> = {
  start: [
    ['00:00', 1],
    ['08:30', 1],
    ['09:00', 2],
    ['12:00', 2],
    ['18:00', 1],
    ['23:55', 1],
  ],
  end: [
    ['24:00', 3],
    ['09:00', 2],
    ['10:00', 2],
    ['12:00', 1],
    ['18:00', 1],
    ['00:05', 1],
    ['20:00', 1],
  ],
}
const WAITS: [number, number][] = [
  [0, 3],
  [10, 2],
  [25, 2],
  [60, 2],
  [200, 1],
  [500, 1],
]

/** 裏に回っている長さ（ms。変換の終わりを待つ上限の 0.3秒より長い） */
const AWAYS: [number, number][] = [
  [400, 1],
  [1000, 1],
]

/**
 * 種 id の手順（android: Android・PC の手順。キーボードが決めるまでの長さは 0、端からのフリックは無い。away: 裏に回るのと、欄に
 * フォーカスがあるままのほかの端末の変更も混ぜる）
 */
export function generate(id: number, android = false, away = false): Seq {
  const r = rng(id * 7919 + 101)
  const sheet = r() < 0.55 ? 'detail' : 'register'
  const item =
    sheet === 'detail'
      ? pickW(
          r,
          Object.keys(DETAIL_ITEMS).map((k) => [k, 1]),
        )
      : pickW(
          r,
          Object.keys(REGISTER_ITEMS).map((k) => [k, 1]),
        )
  const lateMs = android
    ? 0
    : pickW(r, [
        [0, 2],
        [40, 4],
        [150, 3],
        [400, 2],
      ])
  const steps: Step[] = []
  let focused: F | null = null
  let lastLeft: F | null = null
  let last: Step['k'] | null = null
  const n = 2 + Math.floor(r() * 7)
  for (let i = 0; i < n; i++) {
    if (focused === null) {
      const k = pickW<Step['k']>(r, [
        ['focus', 5],
        ['back', lastLeft ? 3 : 0],
        ['wait', 1],
        ['external', sheet === 'detail' ? 0.6 : 0],
        ['settle', 1],
        ...(away ? ([['away', 0.6]] as [Step['k'], number][]) : []),
      ])
      if (k === 'focus') {
        focused = r() < 0.55 ? 'start' : 'end'
        steps.push({ k: 'focus', f: focused })
      } else if (k === 'back') {
        focused = lastLeft
        steps.push({ k: 'back' })
      } else if (k === 'wait') steps.push({ k: 'wait', ms: pickW(r, WAITS) })
      else if (k === 'external')
        steps.push({
          k: 'external',
          patch: pickW(r, [
            [{ endTime: '20:00' }, 2],
            [{ startTime: '08:00' }, 1],
            [{ startTime: null }, 1],
            [{ endTime: '00:00' }, 1],
          ]),
        })
      else if (k === 'away') steps.push({ k: 'away', ms: pickW(r, AWAYS) })
      else steps.push({ k: 'settle' })
      last = k
      continue
    }
    const k: Step['k'] | 'stop' = pickW<Step['k'] | 'stop'>(r, [
      ['type', last === 'type' ? 1.5 : 5],
      ['pick', last === 'focus' || last === 'back' || last === 'type' ? 1.5 : 0],
      ['leave', last === 'type' ? 4 : 1],
      ['wait', 0.6],
      ['stop', last === 'type' ? 1.2 : 0.3],
      ...(away
        ? ([
            ['away', last === 'type' ? 1.5 : 0.5],
            ['external', sheet === 'detail' ? 0.8 : 0],
          ] as [Step['k'], number][])
        : []),
    ])
    if (k === 'stop') break
    // 欄にフォーカスがあるまま裏に回る・ほかの端末で替わる（その後も同じ欄にいる。開始を空にする変更は、終了の欄を押せなくするので混ぜない）
    if (k === 'away') {
      steps.push({ k: 'away', ms: pickW(r, AWAYS) })
      last = k
      continue
    }
    if (k === 'external') {
      steps.push({
        k: 'external',
        patch: pickW(r, [
          [{ endTime: '20:00' }, 2],
          [{ startTime: '08:00' }, 1],
          [{ endTime: '00:00' }, 1],
        ]),
      })
      last = k
      continue
    }
    if (k === 'type') {
      const append = (last === 'back' || last === 'type') && r() < 0.6
      steps.push(append ? { k: 'type', d: pickW(r, APPEND), how: 'append' } : { k: 'type', d: pickW(r, DIGITS), how: 'replace' })
    } else if (k === 'pick') {
      steps.push({ k: 'pick', v: pickW(r, PICKS[focused]) })
      lastLeft = focused
      focused = null
      // 選んだ後は少し待つ（変換が決まるのを待っている間に戻ることもある）
      if (r() < 0.5) steps.push({ k: 'wait', ms: pickW(r, WAITS) })
    } else if (k === 'leave') {
      const to = pickW<'other' | 'memo' | 'title' | 'heading'>(r, [
        ['heading', 3],
        ['other', 2.5],
        ['memo', 1.2],
        ['title', 0.8],
      ])
      steps.push({ k: 'leave', to })
      lastLeft = focused
      focused = to === 'other' ? (focused === 'start' ? 'end' : 'start') : null
      if (to !== 'other' && r() < 0.6) steps.push({ k: 'wait', ms: pickW(r, WAITS) })
    } else steps.push({ k: 'wait', ms: pickW(r, WAITS) })
    last = k
  }
  const endOpts: [Step & { k: 'end' }, number][] =
    sheet === 'register'
      ? [
          [{ k: 'end', how: 'register' }, 6],
          [{ k: 'end', how: 'flick' }, android ? 0 : 1],
        ]
      : [
          [{ k: 'end', how: 'close' }, 3],
          [{ k: 'end', how: 'flick' }, android ? 0 : 2],
          [{ k: 'end', how: 'toast' }, 1.5],
          [{ k: 'end', how: 'quiet' }, 2],
        ]
  const end = pickW(r, endOpts)
  if (end.how === 'quiet') steps.push({ k: 'settle' })
  steps.push(end)
  return { id, sheet, item, lateMs, steps }
}

/**
 * 種 id の手順（iPhone・iPad だけ。generate の away に、欄の中で変換を決める・印だけ残す・閉じた後に裏に回る・何度も裏に回る・
 * 欄にいるままのほかの端末の変更の後の閉じるを足した物。generate とは別の手順）
 */
export function generateMore(id: number): Seq {
  const r = rng(id * 104729 + 7)
  const sheet = r() < 0.6 ? 'detail' : 'register'
  const item =
    sheet === 'detail'
      ? pickW(
          r,
          Object.keys(DETAIL_ITEMS).map((k) => [k, 1]),
        )
      : pickW(
          r,
          Object.keys(REGISTER_ITEMS).map((k) => [k, 1]),
        )
  const lateMs = pickW(r, [
    [0, 1],
    [40, 4],
    [150, 3],
    [400, 1],
  ])
  const steps: Step[] = []
  let focused: F | null = null
  let lastLeft: F | null = null
  let last: Step['k'] | null = null
  const away = (): Step => ({ k: 'away', ms: pickW(r, AWAYS) })
  const n = 3 + Math.floor(r() * 9)
  for (let i = 0; i < n; i++) {
    if (focused === null) {
      const k: Step['k'] = pickW<Step['k']>(r, [
        ['focus', 5],
        ['back', lastLeft ? 3 : 0],
        ['wait', 1],
        ['external', sheet === 'detail' ? 0.8 : 0],
        ['settle', 0.8],
        ['away', 1.2],
        ['drop', last === 'leave' || last === 'pick' ? 1 : 0],
      ])
      if (k === 'focus') {
        focused = r() < 0.55 ? 'start' : 'end'
        steps.push({ k: 'focus', f: focused })
      } else if (k === 'back') {
        focused = lastLeft
        steps.push({ k: 'back' })
      } else if (k === 'wait') steps.push({ k: 'wait', ms: pickW(r, WAITS) })
      else if (k === 'external')
        steps.push({
          k: 'external',
          patch: pickW<{ startTime?: string | null; endTime?: string | null }>(r, [
            [{ endTime: '20:00' }, 2],
            [{ startTime: '08:00' }, 1],
            [{ startTime: null }, 1],
            [{ endTime: '00:00' }, 1],
          ]),
        })
      else if (k === 'away') steps.push(away())
      else if (k === 'drop') steps.push({ k: 'drop' })
      else steps.push({ k: 'settle' })
      last = k
      continue
    }
    const k: Step['k'] | 'stop' = pickW<Step['k'] | 'stop'>(r, [
      ['type', last === 'type' ? 1.5 : 4],
      ['pick', ['focus', 'back', 'type', 'away', 'external', 'confirm'].includes(last ?? '') ? 1.5 : 0],
      ['leave', last === 'type' ? 3 : 1],
      ['wait', 0.5],
      ['stop', last === 'type' ? 1 : 0.4],
      ['away', last === 'type' || last === 'away' ? 2.5 : 1],
      ['external', sheet === 'detail' ? 1.2 : 0],
      ['confirm', last === 'type' || last === 'away' || last === 'external' ? 1.5 : 0.2],
      ['drop', 0.4],
    ])
    if (k === 'stop') break
    if (k === 'away') steps.push(away())
    else if (k === 'external')
      steps.push({
        k: 'external',
        patch: pickW<{ startTime?: string | null; endTime?: string | null }>(r, [
          [{ endTime: '20:00' }, 2],
          [{ startTime: '08:00' }, 1],
          [{ endTime: '00:00' }, 1],
        ]),
      })
    else if (k === 'confirm') steps.push({ k: 'confirm' })
    else if (k === 'drop') steps.push({ k: 'drop' })
    else if (k === 'type') {
      const append = ['back', 'type', 'away', 'external', 'confirm'].includes(last ?? '') && r() < 0.6
      steps.push(append ? { k: 'type', d: pickW(r, APPEND), how: 'append' } : { k: 'type', d: pickW(r, DIGITS), how: 'replace' })
    } else if (k === 'pick') {
      steps.push({ k: 'pick', v: pickW(r, PICKS[focused]) })
      lastLeft = focused
      focused = null
      const x = r()
      if (x < 0.4) steps.push(away())
      else if (x < 0.7) steps.push({ k: 'wait', ms: pickW(r, WAITS) })
    } else if (k === 'leave') {
      const to = pickW<'other' | 'memo' | 'title' | 'heading'>(r, [
        ['heading', 3],
        ['other', 2.5],
        ['memo', 1.2],
        ['title', 0.8],
      ])
      steps.push({ k: 'leave', to })
      lastLeft = focused
      focused = to === 'other' ? (focused === 'start' ? 'end' : 'start') : null
      const x = r()
      if (x < 0.3) steps.push(away())
      else if (x < 0.45) steps.push({ k: 'drop' })
      else if (to !== 'other' && x < 0.8) steps.push({ k: 'wait', ms: pickW(r, WAITS) })
    } else steps.push({ k: 'wait', ms: pickW(r, WAITS) })
    last = k
  }
  // 欄にいるまま、ほかの端末で替わってから閉じる・［登録］
  if (focused && sheet === 'detail' && r() < 0.3)
    steps.push({
      k: 'external',
      patch: pickW<{ startTime?: string | null; endTime?: string | null }>(r, [
        [{ endTime: '20:00' }, 1],
        [{ startTime: '08:00' }, 1],
      ]),
    })
  const endOpts: [Step & { k: 'end' }, number][] =
    sheet === 'register'
      ? [
          [{ k: 'end', how: 'register' }, 5],
          [{ k: 'end', how: 'flick' }, 1.5],
        ]
      : [
          [{ k: 'end', how: 'close' }, 3],
          [{ k: 'end', how: 'flick' }, 2.5],
          [{ k: 'end', how: 'toast' }, 1],
          [{ k: 'end', how: 'quiet' }, 1.5],
        ]
  const end = { ...pickW(r, endOpts) }
  if (end.how !== 'quiet' && r() < 0.35) end.away = pickW(r, AWAYS)
  if (end.how === 'quiet') steps.push({ k: 'settle' })
  steps.push(end)
  return { id, sheet, item, lateMs, steps }
}

// ---------------------------------------------------------------- 画面を動かす

const wait = (ms: number) =>
  act(async () => {
    await new Promise((r) => setTimeout(r, ms))
  })
const frame = () =>
  act(async () => {
    await new Promise((r) => requestAnimationFrame(() => r(null)))
  })

function touch(target: EventTarget, type: string, down: boolean) {
  const ev = new Event(type, { bubbles: true, cancelable: true })
  const point = { clientX: 120, clientY: 120 }
  Object.defineProperty(ev, 'touches', { value: down ? [point] : [] })
  Object.defineProperty(ev, 'changedTouches', { value: [point] })
  target.dispatchEvent(ev)
}
const pointer = (target: EventTarget, type: string) =>
  target.dispatchEvent(
    new PointerEvent(type, {
      bubbles: true,
      cancelable: true,
      pointerType: 'touch',
      pointerId: 71,
      isPrimary: true,
      clientX: 120,
      clientY: 120,
      button: 0,
    }),
  )

/** iPhone の押して離す: 離した後に mousedown。フォーカスを取れる欄ならその時に欄へ、ほかの物なら欄から外れる */
async function tap(target: HTMLElement) {
  await act(async () => {
    pointer(target, 'pointerdown')
    touch(target, 'touchstart', true)
  })
  await act(async () => {
    pointer(target, 'pointerup')
    touch(target, 'touchend', false)
    const md = new MouseEvent('mousedown', { bubbles: true, cancelable: true })
    target.dispatchEvent(md)
    if (!md.defaultPrevented) {
      const focusable = (target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement) && !target.disabled
      if (focusable) target.focus()
      else {
        const active = document.activeElement
        if (active instanceof HTMLInputElement || active instanceof HTMLTextAreaElement) active.blur()
      }
    }
    target.dispatchEvent(new MouseEvent('mouseup', { bubbles: true, cancelable: true }))
    fireEvent.click(target)
  })
}

/** 指で押す物（お知らせの［開く］。src/ui/fingerTap.ts）: touchend を止めて自分で click を送る（mousedown は来ない） */
async function fingerTap(target: HTMLElement) {
  const point = { clientX: 120, clientY: 120, identifier: 7 }
  const fire = (type: string, down: boolean) => {
    const ev = new Event(type, { bubbles: true, cancelable: true })
    Object.defineProperty(ev, 'touches', { value: down ? [point] : [] })
    Object.defineProperty(ev, 'changedTouches', { value: [point] })
    target.dispatchEvent(ev)
    return ev
  }
  await act(async () => {
    fire('touchstart', true)
  })
  await act(async () => {
    const end = fire('touchend', false)
    if (!end.defaultPrevented) {
      target.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true }))
      fireEvent.click(target)
    }
  })
}

const field = (f: F) => screen.getByTestId(f === 'start' ? testIds.itemStartTime : testIds.itemEndTime) as HTMLInputElement
const sheetOpen = () => document.querySelector('.modal') !== null

/** 落ち着いた時の欄の字（stored は詳細の画面の保存した値、shownMatches は欄の字が保存した値と同じか） */
export interface Snap {
  at: number
  start: string
  end: string
  endDisabled: boolean
  hint: string | null
  error: boolean
  stored?: string
  shownMatches?: boolean
}
export interface RunResult {
  mode: Mode
  /** 打った後の欄の字（plain はこの字を変換を決めてから打つ） */
  texts: string[]
  snaps: Snap[]
  /** 終わりの保存した値（登録の画面は足した予定） */
  final: string
  commits: string[]
  undo: number
  stuck: boolean
  stuckAt: number | null
  /** 打つ前に、欄からフォーカスが外れていた手順 */
  focusLost: number[]
  typeFailed: number[]
  sheetOpen: boolean
  sheetId: string | null
  dialog: boolean
  skipped: number[]
  notes: string[]
}

const whenStr = (it: Item | undefined) => (it ? `${it.start}..${it.due} ${it.startTime}-${it.endTime}` : 'none')
const hm = (v: string | null) => (v === null ? '' : v.replace(/^0(\d):/, '$1:'))

function snap(at: number, seq: Seq): Snap {
  const s = screen.queryByTestId(testIds.itemStartTime) as HTMLInputElement | null
  const e = screen.queryByTestId(testIds.itemEndTime) as HTMLInputElement | null
  const out: Snap = {
    at,
    start: s ? s.value : '<none>',
    end: e ? e.value : '<none>',
    endDisabled: e ? e.disabled : true,
    hint: screen.queryByTestId(testIds.itemTimeHint)?.textContent ?? null,
    error: screen.queryByTestId('item-time-error') !== null,
  }
  if (seq.sheet === 'detail') {
    const it = getData().items[seq.item]
    out.stored = whenStr(it)
    if (it && s && e) out.shownMatches = s.value === hm(it.startTime) && e.value === hm(it.endTime)
  }
  return out
}

/** Chromium の変換の様子（Android の流し方） */
interface AndroidComp {
  el: HTMLInputElement
  last: string
}

/** 手順を1通りで流す（typed: plain で打つ字。composing で流した時の texts） */
export async function runSeq(seq: Seq, mode: Mode, typed?: string[]): Promise<RunResult> {
  const iphone = mode === 'composing' || mode === 'plain'
  const res: RunResult = {
    mode,
    texts: [],
    snaps: [],
    final: '',
    commits: [],
    undo: 0,
    stuck: false,
    stuckAt: null,
    focusLost: [],
    typeFailed: [],
    sheetOpen: false,
    sheetId: null,
    dialog: false,
    skipped: [],
    notes: [],
  }
  // 1つのテストで2回流すので、setupCalendarTests の beforeEach と同じ物を戻す（前の回の変換の印も残さない）
  cancelAllDialogs()
  vi.setSystemTime(Date.now() + 5000)
  usePrefs.setState(DEFAULT_PREFS)
  useStackedLists.setState({ collapsed: { routine: true, task: true, favorite: true }, shown: 'calendar', layout: null })
  resetListDraftsForTests()
  resetListPopupsForTests()
  resetTypingFlickForTests()
  useCalendarUi.setState(initialCalendarUi())
  useToasts.setState({ toasts: [] })
  resetUndoForTests()
  fireEvent.compositionEnd(document.body)
  vi.spyOn(device, 'currentPopSource').mockReturnValue(iphone ? 'edge-flick' : 'os-back')
  const path = '/week/2026-11-08'
  const win = iphone ? new FakeWindow(`#${path}`, { swipes: true }) : new FakeWindow(`#${path}`)
  const history = createAppHistory({
    window: win,
    source: iphone ? 'edge-flick' : 'os-back',
    armOnLeaveFail: false,
    screenOf,
  })
  const offs: (() => void)[] = []
  if (iphone)
    offs.push(
      setHistoryHandler('listOpen', listOpenNow),
      setHistoryHandler('closeList', closeShownList),
      setHistoryHandler('consumePop', consumeBackPress),
      setHistoryHandler('holdBack', deferUntilCompositionEnd),
    )
  const items: Record<string, Item> = {}
  for (const [id, p] of Object.entries(DETAIL_ITEMS)) items[id] = mkItem({ id, ...p })
  const r = await renderAt(path, { width: 'S', history, data: { items } })
  let ime: WebkitIme | null = null
  try {
    if (seq.sheet === 'detail') {
      await act(async () => r.router.navigate(path, { state: { sheet: { kind: 'detail', id: seq.item }, sheetPage: PAGE_ID } }))
      await frame()
    } else {
      const reg = REGISTER_ITEMS[seq.item]
      const init: Record<string, string> = { start: '2026-11-10', title: REG_TITLE }
      if (reg.startTime) init.startTime = reg.startTime
      if (reg.endTime) init.endTime = reg.endTime
      await act(async () => r.router.navigate(path, { state: { sheet: { kind: 'register', init }, sheetPage: PAGE_ID } }))
      await frame()
      if (reg.due) {
        fireEvent.click(screen.getByTestId(testIds.itemDue))
        await frame()
        const day = screen.getByTestId('item-date-picker').querySelector(`[data-date="${reg.due}"]`) as HTMLElement
        fireEvent.click(day)
        await frame()
      }
      const t = screen.getByTestId(testIds.itemTitle) as HTMLTextAreaElement
      if (document.activeElement === t) act(() => t.blur())
    }
    if (seq.steps.some((s) => s.k === 'end' && s.how === 'toast')) {
      fireEvent.click(screen.getByTestId(testIds.itemDuplicate))
      await frame()
      fireEvent.click(screen.getByTestId(testIds.dupStart))
      fireEvent.click(screen.getByTestId('item-date-picker').querySelector('[data-date="2026-11-24"]') as HTMLElement)
      fireEvent.click(screen.getByTestId(testIds.dupSubmit))
      await frame()
    }
    if (iphone) ime = imitateWebkitIme({ lateMs: seq.lateMs })
    commitLog.length = 0
    const undoBefore = useUndo.getState().stack.past.length
    let focused: F | null = null
    let lastLeft: F | null = null
    let android: AndroidComp | null = null
    let typeIdx = 0
    const noteStuck = (i: number) => {
      if (ime && ime.stuck() && res.stuckAt === null) res.stuckAt = i
    }
    /** Android: ページが変換中の欄の字を替えた → Chromium は compositionend を送らずに変換をやめる */
    const androidCheck = () => {
      if (android && android.el.value !== android.last) android = null
    }
    /** Android: 欄から外れる前に、Chromium が変換を決める（and-endblur だけ compositionend が来る） */
    const androidLeave = () => {
      androidCheck()
      if (android && mode === 'and-endblur') fireEvent.compositionEnd(android.el, { data: android.last })
      if (mode === 'and-endblur') android = null
    }
    const settleMs = Math.max(seq.lateMs, 0) + 380

    for (let i = 0; i < seq.steps.length; i++) {
      const s = seq.steps[i]
      noteStuck(i)
      if (s.k === 'focus' || s.k === 'back') {
        const f: F | null = s.k === 'focus' ? s.f : lastLeft
        if (!f) {
          res.skipped.push(i)
          continue
        }
        const el = field(f)
        if (el.disabled) {
          res.skipped.push(i)
          focused = null
          continue
        }
        if (!iphone && focused && focused !== f) androidLeave()
        await tap(el)
        focused = f
      } else if (s.k === 'type') {
        if (!focused) {
          res.skipped.push(i)
          continue
        }
        const el = field(focused)
        if (el.disabled) {
          res.skipped.push(i)
          focused = null
          continue
        }
        if (mode !== 'composing' && document.activeElement !== el) {
          res.focusLost.push(i)
          await tap(el)
        }
        if (mode === 'composing' && ime) {
          // キーボードは、前の変換を決め終えてから別の欄のキーを送る
          for (let w = 0; w < 60; w++) {
            const m = ime.mark()
            if (!m || m.el === el) break
            await wait(10)
          }
          // 人が次の字を打つのは、少なくとも数 ms 後
          if (document.activeElement !== el) await wait(5)
          // フォーカスが外れた（前の欄の変換を決めた時に、押した欄から外れた）: 人はもう一度押す
          if (document.activeElement !== el) {
            res.focusLost.push(i)
            await tap(el)
          }
          const m = ime.mark()
          let ok = true
          const typeAll = (prefix: string, d: string) => {
            for (let j = 1; j <= d.length; j++)
              act(() => {
                ok = ime!.type(el, prefix + d.slice(0, j)) && ok
              })
          }
          if (s.how === 'replace') {
            if (m && m.el === el) {
              if (s.d === '') act(() => void (ok = ime!.type(el, '') && ok))
              else typeAll('', s.d)
            } else {
              if (el.value !== '') act(() => void fireEvent.change(el, { target: { value: '' } }))
              typeAll('', s.d)
            }
          } else if (m && m.el === el) typeAll(el.value.slice(m.base.length), s.d)
          else typeAll('', s.d)
          if (!ok) res.typeFailed.push(i)
          res.texts.push(el.value)
        } else if (mode === 'plain' && ime) {
          const t = typed ? typed[typeIdx] : s.d
          if (el.value !== '') act(() => void fireEvent.change(el, { target: { value: '' } }))
          for (let j = 1; j <= t.length; j++) act(() => void ime!.type(el, t.slice(0, j)))
          act(() => void ime!.confirm())
          res.texts.push(el.value)
          if (el.value !== t) res.notes.push(`plain text ${JSON.stringify(el.value)} != ${JSON.stringify(t)} at ${i}`)
        } else {
          // Android
          const t = s.how === 'replace' ? s.d : el.value + s.d
          if (mode === 'and-plain') act(() => void fireEvent.change(el, { target: { value: t } }))
          else {
            androidCheck()
            if (!android) {
              if (s.how === 'replace' && el.value !== '') act(() => void fireEvent.change(el, { target: { value: '' } }))
              fireEvent.compositionStart(el, { data: '' })
              android = { el, last: el.value }
            }
            for (let j = 1; j <= t.length; j++) {
              const v = t.slice(0, j)
              if (s.how === 'append' && v.length <= android.last.length && android.last.startsWith(v)) continue
              fireEvent.compositionUpdate(el, { data: v })
              act(() => void fireEvent.change(el, { target: { value: v } }))
              android.last = el.value
            }
          }
          res.texts.push(el.value)
        }
        typeIdx++
      } else if (s.k === 'leave') {
        if (!iphone) androidLeave()
        let target: HTMLElement
        let next: F | null = null
        if (s.to === 'other') {
          const o: F = focused === 'end' ? 'start' : 'end'
          const oel = field(o)
          if (oel.disabled) target = document.querySelector('.modal h2') as HTMLElement
          else {
            target = oel
            next = o
          }
        } else if (s.to === 'memo') target = screen.getByTestId(testIds.itemMemo)
        else if (s.to === 'title') target = screen.getByTestId(testIds.itemTitle)
        else target = document.querySelector('.modal h2') as HTMLElement
        await tap(target)
        if (focused) lastLeft = focused
        focused = next
      } else if (s.k === 'pick') {
        if (!focused) {
          res.skipped.push(i)
          continue
        }
        const list = screen.queryByTestId(`item-time-list-${focused}`)
        const label = hm(s.v)
        const option = list
          ? ([...list.querySelectorAll('[role="option"]')].find((o) => o.textContent === label) as HTMLElement | undefined)
          : undefined
        if (!option) {
          res.skipped.push(i)
          continue
        }
        if (mode === 'plain' && ime) act(() => void ime!.confirm())
        await tap(option)
        if (!iphone) androidCheck()
        lastLeft = focused
        focused = null
      } else if (s.k === 'wait') await wait(s.ms)
      else if (s.k === 'away') {
        // 裏に回る（src/store/lifecycle.ts の saveBeforeLeave が打ちかけを決める）。変換の途中の字はそのまま
        act(() => flushAllDrafts())
        if (!iphone) androidCheck()
        await wait(s.ms)
        await frame()
        if (!iphone) androidCheck()
      } else if (s.k === 'external') {
        if (seq.sheet !== 'detail') continue
        const cur = getData().items[seq.item]
        if (!cur) continue
        const edit = realEditTimes.fn as unknown as (c: unknown, p: unknown) => { ok: boolean; when?: Item }
        const out = edit(
          { origin: cur.origin, start: cur.start, due: cur.due, startTime: cur.startTime, endTime: cur.endTime },
          s.patch,
        )
        if (out.ok && out.when) {
          const w = out.when
          act(() => void actions.updateItem(seq.item, { start: w.start, due: w.due, startTime: w.startTime, endTime: w.endTime }))
        }
        await frame()
        if (!iphone) androidCheck()
      } else if (s.k === 'confirm') {
        // 欄の中で変換の候補・確定を押す（plain はもう決めてある）
        if (mode === 'composing' && ime) act(() => void ime!.confirm())
        await wait(5)
      } else if (s.k === 'drop') {
        // キーボードが変換を終えたことにする（compositionend は来ない。ページの見張りには変換中の欄が残る）
        if (mode === 'composing' && ime) ime.drop()
      } else if (s.k === 'settle') {
        await wait(settleMs)
        await frame()
        noteStuck(i)
        res.snaps.push(snap(i, seq))
      } else if (s.k === 'end') {
        if (!iphone && s.how !== 'quiet' && s.how !== 'toast') androidLeave()
        if (s.how === 'register') {
          if (mode === 'plain' && ime) act(() => void ime!.confirm())
          await tap(screen.getByTestId(testIds.itemRegister))
        } else if (s.how === 'close') await tap(screen.getByTestId('modal-close'))
        else if (s.how === 'flick') act(() => (history as SingleEntryHistory).flick(seq.sheet === 'register' ? -1 : 1))
        else if (s.how === 'toast') {
          const btn = screen.queryByRole('button', { name: '開く' })
          if (btn) await fingerTap(btn)
          else res.notes.push('no toast')
        }
        if (s.away !== undefined) {
          act(() => flushAllDrafts())
          await wait(s.away)
          await frame()
        }
        await wait(settleMs)
        await frame()
        await wait(150)
        await frame()
        noteStuck(i)
        if (s.how === 'quiet' && sheetOpen()) {
          await tap(screen.getByTestId('modal-close'))
          await wait(settleMs)
          await frame()
        }
      }
    }
    noteStuck(seq.steps.length)
    res.commits = commitLog.map((c) => JSON.stringify(c))
    res.undo = useUndo.getState().stack.past.length - undoBefore
    res.stuck = ime ? ime.stuck() : false
    res.sheetOpen = sheetOpen()
    const st = r.router.state.location.state as { sheet?: { kind: string; id?: string } } | null
    res.sheetId = st?.sheet
      ? `${st.sheet.kind}:${st.sheet.id === undefined ? '' : st.sheet.id === seq.item ? seq.item : 'copy'}`
      : null
    res.dialog = document.querySelector('[role="alertdialog"], .dialog') !== null
    if (seq.sheet === 'detail') res.final = whenStr(getData().items[seq.item])
    else
      res.final = JSON.stringify(
        Object.values(getData().items)
          .filter((i) => i.title === REG_TITLE)
          .map((i) => whenStr(i)),
      )
    return res
  } finally {
    ime?.dispose()
    for (const off of offs) off()
    r.router.dispose()
    ;(history as SingleEntryHistory).dispose()
    r.unmount()
    vi.restoreAllMocks()
  }
}

// ---------------------------------------------------------------- 比べる

export interface Diff {
  kind: string
  detail: string
}

/** a と b の食い違い（iphone: a が composing。打てなくなった・フォーカスが外れた・打った字が入らなかったも食い違いにする） */
export function compare(a: RunResult, b: RunResult, { iphone }: { iphone: boolean }): Diff[] {
  const out: Diff[] = []
  if (a.final !== b.final) out.push({ kind: 'stored', detail: `${a.mode}=${a.final} ${b.mode}=${b.final}` })
  if (JSON.stringify(a.commits) !== JSON.stringify(b.commits))
    out.push({ kind: 'commits', detail: `${a.mode}=${a.commits.join(' ')} | ${b.mode}=${b.commits.join(' ')}` })
  const view = (r: RunResult) =>
    JSON.stringify(r.snaps.map(({ at, start, end, endDisabled, hint, error }) => ({ at, start, end, endDisabled, hint, error })))
  if (view(a) !== view(b)) out.push({ kind: 'shown', detail: `${a.mode}=${view(a)} ${b.mode}=${view(b)}` })
  const mid = (r: RunResult) => JSON.stringify(r.snaps.map((s) => s.stored ?? ''))
  if (mid(a) !== mid(b)) out.push({ kind: 'storedMid', detail: `${a.mode}=${mid(a)} ${b.mode}=${mid(b)}` })
  if (a.undo !== b.undo) out.push({ kind: 'undo', detail: `${a.mode}=${a.undo} ${b.mode}=${b.undo}` })
  if (a.sheetOpen !== b.sheetOpen || a.sheetId !== b.sheetId)
    out.push({ kind: 'sheet', detail: `${a.mode}=${a.sheetOpen}/${a.sheetId} ${b.mode}=${b.sheetOpen}/${b.sheetId}` })
  if (a.dialog !== b.dialog) out.push({ kind: 'dialog', detail: `${a.mode}=${a.dialog} ${b.mode}=${b.dialog}` })
  if (JSON.stringify(a.skipped) !== JSON.stringify(b.skipped))
    out.push({ kind: 'skipped', detail: `${a.mode}=${a.skipped} ${b.mode}=${b.skipped}` })
  if (iphone) {
    if (a.stuck) out.push({ kind: 'stuck', detail: `stuckAt=${a.stuckAt}` })
    if (a.focusLost.length) out.push({ kind: 'focusLost', detail: `${a.focusLost}` })
    if (a.typeFailed.length) out.push({ kind: 'typeFailed', detail: `${a.typeFailed}` })
  } else if (JSON.stringify(a.texts) !== JSON.stringify(b.texts))
    out.push({ kind: 'texts', detail: `${a.mode}=${JSON.stringify(a.texts)} ${b.mode}=${JSON.stringify(b.texts)}` })
  return out
}

/**
 * plain が、もう決めた字を欄に残したままもう一度決めた（どの端末でも今までどおりの所: 何日かにわたる予定の 24:00 の終了に 0 を打つと、
 * 保存は 24:00 のままで欄は 0:00 のまま残り、離れる・閉じるたびに締め切り日をもう1日前にする。1日の予定の終了 = 開始で空にした終了の欄に
 * 9:00 が残り、また決める）のに、composing は欄を保存した値にしたので決め直さなかった: composing の決めた物は plain の決めた物から、
 * 直前と同じ物を決め直した分を除いた物
 */
export function onlyPlainRepeats(a: RunResult, b: RunResult): boolean {
  const extra: string[] = []
  let i = 0
  for (let j = 0; j < b.commits.length; j++) {
    if (i < a.commits.length && a.commits[i] === b.commits[j]) i++
    else if (j > 0 && b.commits[j] === b.commits[j - 1]) extra.push(b.commits[j])
    else return false
  }
  return i === a.commits.length && extra.length > 0
}
