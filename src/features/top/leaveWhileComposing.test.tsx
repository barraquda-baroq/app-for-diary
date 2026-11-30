// 日本語の変換の途中（下線の付いたかなのまま）に、小さな画面を閉じる・欄から離れる・一覧から選ぶ時（docs/SPEC.md の 3.1・12.2・22. の
// 「段階3の2回目の答えの結合の版（c36306b）を試した答え（入力のキャンセルの後に打てなくなる）」）。iPhone・iPad の WebKit は、ページが
// 欄から外しても変換を終えず、外れた後にキーボードが変換中の字を決める。その前に欄を外す（小さな画面を閉じる・行の中の直しを閉じる・
// ［依頼者］の欄を閉じる・詳細の画面のメモを文章に戻す）・欄の字を書き替える（時刻を 9:30 の形にする・一覧で選んだ字にする）と、
// WebKit の中の変換の印が消えた字を指したまま残り、その後はどの欄に打っても字が入らない（src/test/webkitIme.ts がこれを真似る）。
// どれも、先に欄から外し（キーボードを閉じる）、変換が終わってから閉じる・書き替える（src/ui/compositionEnd.ts。終わりが来なければ
// 300ms で）。閉じ方・決め方・保存する物は今までどおり（端からのフリックの登録の画面は書きかけを聞かずに捨てる ■27、［登録］は見えて
// いる字で足す、外を押した行の中の直しは保存する）。Android・PC（Chromium は外した時にすぐ変換を決める）は今までどおりその場で閉じる
import { act, fireEvent, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { mkFavorite, mkItem, mkRoutine, mkTask, T0 } from '../../domain/testData'
import type { Item } from '../../domain/types'
import { createAppHistory, setHistoryHandler } from '../../history/appHistory'
import type { SingleEntryHistory } from '../../history/singleEntryHistory'
import { actions } from '../../store/actions'
import { getData, useApp } from '../../store/appStore'
import { flushAllDrafts } from '../../store/draftRegistry'
import { FakeWindow } from '../../test/fakeHistoryWindow'
import { renderAt, setTestMedia, setupCalendarTests } from '../../test/renderCalendar'
import { imitateWebkitIme, type WebkitIme, type WebkitImeOptions } from '../../test/webkitIme'
import { deferUntilCompositionEnd, leaveAfterCompositionEnd } from '../../ui/compositionEnd'
import * as device from '../../ui/device'
import { screenOf } from '../calendar/common/calendarHistory'
import { testIds } from '../calendar/common/testIds'
import { listTestIds } from '../lists/common/testIds'
import { favoritePanelTestIds } from '../lists/favorite/favoriteTestIds'
import { routinePanelTestIds } from '../lists/routine/routineTestIds'
import { taskTestIds } from '../lists/task/taskTestIds'
import { MEMO_VIEW_TEST_ID } from '../item/fields/MemoField'
import { TIME_ERROR_TEST_ID, timeListTestId } from '../item/fields/TimeFields'
import { DISCARD_TEST_IDS } from '../item/RegisterSheet'
import { consumeBackPress } from './closeApp'
import { closeShownList, listOpenNow } from './listBack'

setupCalendarTests()

const disposers: (() => void)[] = []
afterEach(() => {
  for (const d of disposers.splice(0)) d()
  vi.restoreAllMocks()
})

const items = (...list: Item[]) => Object.fromEntries(list.map((it) => [it.id, it]))
const DATA = {
  items: items(
    mkTask({ id: 't1', title: '見積もりの返事', requester: 'さとう', createdAt: T0 - 86400000 }),
    mkItem({ id: 'a', title: '資料づくり', start: '2026-11-12', requester: 'さとう', createdAt: T0 - 86400000 }),
  ),
  routines: { r1: mkRoutine({ id: 'r1', title: '朝の体操' }) },
  favorites: { f1: mkFavorite({ id: 'f1', text: '積んでいる本を読む' }) },
}

/** src/App.tsx と同じ handlers を置いて path を描く（iPhone・iPad: 端からのフリック） */
async function openTop(path = '/week/2026-11-08', width: 'S' | 'L' | number = 'S', data: object = DATA) {
  vi.spyOn(device, 'currentPopSource').mockReturnValue('edge-flick')
  const win = new FakeWindow(`#${path}`, { swipes: true })
  const history = createAppHistory({ window: win, source: 'edge-flick', armOnLeaveFail: false, screenOf }) as SingleEntryHistory
  const offs = [
    setHistoryHandler('listOpen', listOpenNow),
    setHistoryHandler('closeList', closeShownList),
    setHistoryHandler('consumePop', consumeBackPress),
    setHistoryHandler('holdBack', deferUntilCompositionEnd),
  ]
  const r = await renderAt(path, { width, history, data: data as never })
  disposers.push(() => {
    for (const off of offs) off()
    r.router.dispose()
    history.dispose()
  })
  return { ...r, win, history }
}

/** WebKit の変換を真似る（テストの終わりにやめる） */
function webkit(options?: WebkitImeOptions): WebkitIme {
  const ime = imitateWebkitIme(options)
  disposers.push(ime.dispose)
  return ime
}

const wait = (ms: number) =>
  act(async () => {
    await new Promise((r) => setTimeout(r, ms))
  })
const frame = () =>
  act(async () => {
    await new Promise((r) => requestAnimationFrame(() => r(null)))
  })

async function openList(list: 'task' | 'routine' | 'favorite') {
  fireEvent.click(screen.getByTestId(`top-jump-${list}`))
  await frame()
}
const field = (list: 'task' | 'routine' | 'favorite') =>
  screen.getByTestId(listTestIds.input(list)) as HTMLInputElement | HTMLTextAreaElement
const sheetOpen = () => document.querySelector('.modal') !== null
const titles = () => Object.values(getData().items).map((i) => i.title)

/** 欄を押して（フォーカスして）text を変換の途中まで打つ。字が入ったか */
function compose(ime: WebkitIme, el: HTMLInputElement | HTMLTextAreaElement, text: string): boolean {
  if (document.activeElement !== el) act(() => el.focus())
  let ok = true
  for (let i = 1; i <= text.length; i++)
    act(() => {
      ok = ime.type(el, text.slice(0, i)) && ok
    })
  return ok
}

/** 欄を押して text を打ち、候補を押して決める。欄に text が入ったか */
function typeAndConfirm(ime: WebkitIme, el: HTMLInputElement | HTMLTextAreaElement, text: string): string {
  compose(ime, el, text)
  act(() => void ime.confirm())
  return el.value
}

function touch(target: EventTarget, type: string, x: number, y: number, down: boolean) {
  const ev = new Event(type, { bubbles: true, cancelable: true })
  const point = { clientX: x, clientY: y }
  Object.defineProperty(ev, 'touches', { value: down ? [point] : [] })
  Object.defineProperty(ev, 'changedTouches', { value: [point] })
  target.dispatchEvent(ev)
}
const pointer = (target: EventTarget, type: string, x: number, y: number, id: number) =>
  target.dispatchEvent(
    new PointerEvent(type, {
      bubbles: true,
      cancelable: true,
      pointerType: 'touch',
      pointerId: id,
      isPrimary: true,
      clientX: x,
      clientY: y,
      button: 0,
    }),
  )

/**
 * iPhone の押して離す（ms は押している長さ）。離した後に mousedown・mouseup・click が来る。押した物がフォーカスを取らない物（ボタン・
 * 見出し）で、mousedown を止めていなければ、WebKit は mousedown の時にフォーカスのある欄から外す（一覧の候補は mousedown を止めて
 * フォーカスを欄に残す）
 */
async function tap(target: HTMLElement, ms = 60, id = 71) {
  await act(async () => {
    pointer(target, 'pointerdown', 120, 120, id)
    touch(target, 'touchstart', 120, 120, true)
  })
  if (ms > 0) await wait(ms)
  await act(async () => {
    pointer(target, 'pointerup', 120, 120, id)
    touch(target, 'touchend', 120, 120, false)
    const md = new MouseEvent('mousedown', { bubbles: true, cancelable: true })
    target.dispatchEvent(md)
    const active = document.activeElement
    if (!md.defaultPrevented && (active instanceof HTMLInputElement || active instanceof HTMLTextAreaElement)) active.blur()
    target.dispatchEvent(new MouseEvent('mouseup', { bubbles: true, cancelable: true }))
    fireEvent.click(target)
  })
}

/** キーボードが後から決めるのを待つ（真似る物は 30ms。0ms の後に閉じる・書き替える。描き直しも済ませる） */
async function settle() {
  await wait(120)
  await frame()
}

/** その後も Routine List の入力欄に打った字が入り、足せる */
async function routineStillTakesText(ime: WebkitIme) {
  await openList('routine')
  expect(typeAndConfirm(ime, field('routine'), '散歩')).toBe('散歩')
  fireEvent.click(screen.getByTestId(listTestIds.add('routine')))
  expect(Object.values(getData().routines).map((r) => r.title)).toContain('散歩')
}

async function openSheet(router: Awaited<ReturnType<typeof renderAt>>['router'], sheet: object) {
  await act(async () => router.navigate('/week/2026-11-08', { state: { sheet } }))
  await frame()
}

describe('WebKit の変換のまね: 変換の途中に小さな画面を端から払って閉じる時は、先に欄から外し、変換が終わってから閉じる（iPhone・iPad）', () => {
  it('登録の画面（件名）: 書きかけを聞かずに捨てて閉じ（■27）、何も足さず、その後も Routine の入力欄に打てる', async () => {
    const ime = webkit()
    const { history } = await openTop()
    fireEvent.click(screen.getByTestId(testIds.calAdd))
    await frame()
    const title = screen.getByTestId(testIds.itemTitle) as HTMLTextAreaElement
    expect(compose(ime, title, 'かいぎ')).toBe(true)
    act(() => history.flick(-1))
    // まず欄から外す（閉じるのは変換が終わってから）
    expect(document.activeElement).not.toBe(title)
    await settle()
    expect(sheetOpen()).toBe(false)
    expect(screen.queryByRole('dialog', { name: '書きかけを捨てますか？' })).toBeNull()
    expect(titles()).not.toContain('かいぎ')
    expect(ime.stuck()).toBe(false)
    await routineStillTakesText(ime)
    expect(ime.stuck()).toBe(false)
  })

  it('詳細の画面（件名）: 閉じて、見えていた字のまま保存し、打てなくならない', async () => {
    const ime = webkit()
    const { history, router } = await openTop()
    await openSheet(router, { kind: 'detail', id: 'a' })
    const title = screen.getByTestId(testIds.itemTitle) as HTMLTextAreaElement
    expect(compose(ime, title, 'かいぎ')).toBe(true)
    act(() => history.flick(1))
    await settle()
    expect(sheetOpen()).toBe(false)
    expect(getData().items.a.title).toBe('資料づくりかいぎ')
    expect(ime.stuck()).toBe(false)
    await routineStillTakesText(ime)
  })

  it('Routine List の［詳しく］（名前）: 閉じて、打てなくならない', async () => {
    const ime = webkit()
    const { history, router } = await openTop()
    await openSheet(router, { kind: 'routine', id: 'r1' })
    const title = screen.getByTestId(routinePanelTestIds.title) as HTMLInputElement
    expect(compose(ime, title, 'さんぽ')).toBe(true)
    act(() => history.flick(1))
    await settle()
    expect(sheetOpen()).toBe(false)
    expect(ime.stuck()).toBe(false)
    await routineStillTakesText(ime)
  })

  it('待っている間にもう一度払っても、1つだけ戻る（カレンダーのモードは回さない）', async () => {
    const ime = webkit({ lateMs: 120 })
    const { history, router } = await openTop()
    await openSheet(router, { kind: 'detail', id: 'a' })
    const title = screen.getByTestId(testIds.itemTitle) as HTMLTextAreaElement
    expect(compose(ime, title, 'かいぎ')).toBe(true)
    act(() => history.flick(1))
    await wait(20)
    act(() => history.flick(1))
    await wait(300)
    await frame()
    expect(sheetOpen()).toBe(false)
    expect(router.state.location.pathname).toBe('/week/2026-11-08')
    expect(ime.stuck()).toBe(false)
  })
})

describe('WebKit の変換のまね: 変換の途中に小さな画面を［×］・背景・［登録］で閉じる時も、変換が終わってから閉じる（iPhone・iPad）', () => {
  it.each([
    ['［×］', () => screen.getByTestId('modal-close')],
    ['背景', () => document.querySelector('.modal-backdrop') as HTMLElement],
  ])('詳細の画面の%sを押す: 閉じて、打てなくならない', async (_, target) => {
    const ime = webkit()
    const { router } = await openTop()
    await openSheet(router, { kind: 'detail', id: 'a' })
    const title = screen.getByTestId(testIds.itemTitle) as HTMLTextAreaElement
    expect(compose(ime, title, 'かいぎ')).toBe(true)
    await tap(target())
    await settle()
    expect(sheetOpen()).toBe(false)
    expect(ime.stuck()).toBe(false)
    await routineStillTakesText(ime)
  })

  it('登録の画面の［登録］を押す: 見えている字で1回だけ足して閉じる（閉じるのを待っている間にもう一度押しても足さない）。打てなくならない', async () => {
    const ime = webkit({ lateMs: 80 })
    await openTop()
    fireEvent.click(screen.getByTestId(testIds.calAdd))
    await frame()
    const title = screen.getByTestId(testIds.itemTitle) as HTMLTextAreaElement
    expect(compose(ime, title, 'かいぎ')).toBe(true)
    const register = screen.getByTestId(testIds.itemRegister)
    await tap(register, 0)
    if (register.isConnected) await tap(register, 0)
    await wait(200)
    await frame()
    expect(sheetOpen()).toBe(false)
    expect(titles().filter((t) => t === 'かいぎ')).toHaveLength(1)
    expect(ime.stuck()).toBe(false)
    await routineStillTakesText(ime)
  })

  it('Favorite List の［詳しく］の［×］を押す（本文）: 閉じて、打てなくならない', async () => {
    const ime = webkit()
    const { router } = await openTop()
    await openSheet(router, { kind: 'favorite', id: 'f1' })
    const text = screen.getByTestId(favoritePanelTestIds.text) as HTMLTextAreaElement
    expect(compose(ime, text, 'よむ')).toBe(true)
    await tap(screen.getByTestId('modal-close'))
    await settle()
    expect(sheetOpen()).toBe(false)
    expect(ime.stuck()).toBe(false)
    await routineStillTakesText(ime)
  })
})

describe('WebKit の変換のまね: 変換の途中に欄から離れる・一覧から選ぶ時は、変換が終わってから決める・閉じる・書き替える', () => {
  it.each([
    ['Task List の件名', 'task', 't1', 'へんしん', () => getData().items.t1.title, '見積もりの返事へんしん'],
    ['Routine List の件名', 'routine', 'r1', 'さんぽ', () => getData().routines.r1.title, '朝の体操さんぽ'],
    ['Favorite List の本文（複数行）', 'favorite', 'f1', 'よむ', () => getData().favorites.f1.text, '積んでいる本を読むよむ'],
  ] as const)(
    '行の中の直し（%s）: 外を押すと、変換が終わってから見えている字で保存して閉じ、打てなくならない',
    async (_, list, id, typed, saved, expected) => {
      const ime = webkit()
      await openTop()
      await openList(list)
      fireEvent.click(screen.getByTestId(listTestIds.rowTitle(list, id)))
      const edit = screen.getByTestId(listTestIds.rowEdit(list, id)) as HTMLInputElement
      expect(compose(ime, edit, typed)).toBe(true)
      await tap(screen.getByTestId('top-jump-calendar'))
      // 欄は変換が終わるまで残す
      expect(edit.isConnected).toBe(true)
      await settle()
      expect(screen.queryByTestId(listTestIds.rowEdit(list, id))).toBeNull()
      expect(saved()).toBe(expected)
      expect(ime.stuck()).toBe(false)
      await routineStillTakesText(ime)
    },
  )

  it('行の中の直し: ほかの行の件名を押しても、打てなくならない', async () => {
    const ime = webkit()
    await openTop()
    await openList('routine')
    fireEvent.click(screen.getByTestId(listTestIds.rowTitle('routine', 'r1')))
    const edit = screen.getByTestId(listTestIds.rowEdit('routine', 'r1')) as HTMLInputElement
    expect(compose(ime, edit, 'さんぽ')).toBe(true)
    await openList('favorite')
    await tap(screen.getByTestId(listTestIds.rowTitle('favorite', 'f1')))
    await settle()
    expect(getData().routines.r1.title).toBe('朝の体操さんぽ')
    expect(ime.stuck()).toBe(false)
    await routineStillTakesText(ime)
  })

  it('行の中の直し: 待っている間に人が欄を押して戻ったら、閉じずに続けて直せる', async () => {
    const ime = webkit({ lateMs: 150 })
    await openTop()
    await openList('task')
    fireEvent.click(screen.getByTestId(listTestIds.rowTitle('task', 't1')))
    const edit = screen.getByTestId(listTestIds.rowEdit('task', 't1')) as HTMLInputElement
    expect(compose(ime, edit, 'へんしん')).toBe(true)
    // 外（フォーカスを取らない所。切り替えの列はフォーカスを見出しへ移すので使わない）を押して離れる
    await tap(document.body, 0)
    await act(async () => {
      edit.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true }))
      edit.focus()
    })
    await wait(400)
    expect(screen.queryByTestId(listTestIds.rowEdit('task', 't1'))).not.toBeNull()
    expect(document.activeElement).toBe(edit)
  })

  it('Task List の入力欄の下の［依頼者］の欄: 外を押すと、変換が終わってから見えている字で決めて閉じ、打てなくならない', async () => {
    const ime = webkit()
    await openTop()
    await openList('task')
    fireEvent.click(screen.getByTestId(listTestIds.taskChip('requester')))
    const box = screen.getByTestId(taskTestIds.chipRequesterInput) as HTMLInputElement
    expect(compose(ime, box, 'そうむ')).toBe(true)
    await tap(screen.getByTestId('top-jump-calendar'))
    expect(box.isConnected).toBe(true)
    await settle()
    expect(screen.queryByTestId(taskTestIds.chipRequesterInput)).toBeNull()
    expect(screen.getByTestId(listTestIds.taskChip('requester')).textContent).toContain('そうむ')
    expect(ime.stuck()).toBe(false)
    await routineStillTakesText(ime)
  })

  it('Task List の入力欄の下の［依頼者］の欄: 候補を押すと、変換が終わってからその名前で決めて閉じ、打てなくならない', async () => {
    const ime = webkit()
    await openTop()
    await openList('task')
    fireEvent.click(screen.getByTestId(listTestIds.taskChip('requester')))
    const box = screen.getByTestId(taskTestIds.chipRequesterInput) as HTMLInputElement
    expect(compose(ime, box, 'さ')).toBe(true)
    const option = screen.getAllByRole('option')[0] as HTMLElement
    expect(option.textContent).toBe('さとう')
    await tap(option)
    await settle()
    expect(screen.queryByTestId(taskTestIds.chipRequesterInput)).toBeNull()
    expect(screen.getByTestId(listTestIds.taskChip('requester')).textContent).toContain('さとう')
    expect(ime.stuck()).toBe(false)
    await routineStillTakesText(ime)
  })

  it('登録の画面の依頼者: 候補を押すと、変換が終わってからその名前にし、打てなくならない', async () => {
    const ime = webkit()
    await openTop()
    fireEvent.click(screen.getByTestId(testIds.calAdd))
    await frame()
    const box = screen.getByTestId(testIds.itemRequester) as HTMLInputElement
    act(() => box.focus())
    expect(compose(ime, box, 'さ')).toBe(true)
    const option = screen.getAllByRole('option')[0] as HTMLElement
    expect(option.textContent).toBe('さとう')
    await tap(option)
    await settle()
    expect(box.value).toBe('さとう')
    expect(ime.stuck()).toBe(false)
    const title = screen.getByTestId(testIds.itemTitle) as HTMLTextAreaElement
    expect(typeAndConfirm(ime, title, '会議')).toBe('会議')
  })

  it('登録の画面の開始の時刻: 全角の数字を変換の途中に外を押すと、変換が終わってから 9:30 にし、打てなくならない', async () => {
    const ime = webkit()
    await openTop()
    fireEvent.click(screen.getByTestId(testIds.calAdd))
    await frame()
    const time = screen.getByTestId(testIds.itemStartTime) as HTMLInputElement
    act(() => time.focus())
    expect(compose(ime, time, '９３０')).toBe(true)
    await tap(document.querySelector('.modal h2') as HTMLElement)
    // 変換が終わるまで書き替えない
    expect(time.value).toBe('９３０')
    await settle()
    expect(time.value).toBe('9:30')
    expect(ime.stuck()).toBe(false)
    const title = screen.getByTestId(testIds.itemTitle) as HTMLTextAreaElement
    expect(typeAndConfirm(ime, title, '会議')).toBe('会議')
  })

  it('登録の画面の開始の時刻: 変換の途中に 5分刻みの一覧から選ぶと、変換が終わってから選んだ時刻にし、打てなくならない', async () => {
    const ime = webkit()
    await openTop()
    fireEvent.click(screen.getByTestId(testIds.calAdd))
    await frame()
    const time = screen.getByTestId(testIds.itemStartTime) as HTMLInputElement
    act(() => time.focus())
    fireEvent.click(time)
    expect(compose(ime, time, '９')).toBe(true)
    const option = screen.getAllByRole('option')[0] as HTMLElement
    expect(option.textContent).toBe('0:00')
    await tap(option)
    await settle()
    expect(time.value).toBe('0:00')
    expect(ime.stuck()).toBe(false)
    const title = screen.getByTestId(testIds.itemTitle) as HTMLTextAreaElement
    expect(typeAndConfirm(ime, title, '会議')).toBe('会議')
  })
})

describe('Android・PC（OS の［戻る］。Chromium は外した時にすぐ変換を決める）', () => {
  it('詳細の画面の［×］は、変換の途中でも今までどおりその場で閉じる（待たない）', async () => {
    vi.spyOn(device, 'currentPopSource').mockReturnValue('os-back')
    const win = new FakeWindow('#/week/2026-11-08')
    const history = createAppHistory({ window: win, source: 'os-back', armOnLeaveFail: false, screenOf })
    const r = await renderAt('/week/2026-11-08', { width: 'S', history, data: DATA as never })
    disposers.push(() => {
      r.router.dispose()
      history.dispose()
    })
    await openSheet(r.router, { kind: 'detail', id: 'a' })
    const title = screen.getByTestId(testIds.itemTitle) as HTMLTextAreaElement
    act(() => title.focus())
    fireEvent.compositionStart(title)
    fireEvent.change(title, { target: { value: '資料づくりかいぎ' } })
    const spy = vi.spyOn(r.router, 'navigate')
    fireEvent.click(screen.getByTestId('modal-close'))
    expect(spy).toHaveBeenCalledWith(-1)
  })

  it('時刻の一覧から変換の途中に選んでも、今までどおりその場で選んだ時刻にし、フォーカスは欄に残す', async () => {
    vi.spyOn(device, 'currentPopSource').mockReturnValue('os-back')
    const win = new FakeWindow('#/week/2026-11-08')
    const history = createAppHistory({ window: win, source: 'os-back', armOnLeaveFail: false, screenOf })
    const r = await renderAt('/week/2026-11-08', { width: 'S', history, data: DATA as never })
    disposers.push(() => {
      r.router.dispose()
      history.dispose()
    })
    fireEvent.click(screen.getByTestId(testIds.calAdd))
    await frame()
    const time = screen.getByTestId(testIds.itemStartTime) as HTMLInputElement
    act(() => time.focus())
    fireEvent.click(time)
    fireEvent.compositionStart(time)
    fireEvent.change(time, { target: { value: '９' } })
    const option = screen.getAllByRole('option')[0] as HTMLElement
    await tap(option)
    expect(time.value).toBe('0:00')
    expect(document.activeElement).toBe(time)
  })
})

/**
 * iPhone の指で押す物（src/ui/fingerTap.ts の useFingerTap。お知らせの［開く］など）: 離した時に touchend を止めて自分で click を送るので、
 * mousedown が来ない（フォーカスのある欄から外れない）
 */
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

describe('WebKit の変換のまね: 変換の途中に、小さな画面の中の欄を消す・替える押し方（iPhone・iPad）', () => {
  it.each([
    ['Routine List', 'routine', 'r1', routinePanelTestIds.title, routinePanelTestIds.remove, () => getData().routines.r1],
    ['Favorite List', 'favorite', 'f1', favoritePanelTestIds.text, favoritePanelTestIds.remove, () => getData().favorites.f1],
  ] as const)(
    '%sの［詳しく］の欄を変換の途中のまま［削除］を押す: 変換が終わってからゴミ箱へ移して閉じ、打てなくならない',
    async (_, kind, id, fieldId, removeId, record) => {
      // ゴミ箱へ移す（端末の記録に当てる所は jsdom では動かさない）: 押した時にその場で記録を外す（パネルは描かなくなる）
      const table = kind === 'routine' ? 'routines' : 'favorites'
      vi.spyOn(actions, kind === 'routine' ? 'trashRoutine' : 'trashFavorite').mockImplementation(async (rid: string) => {
        useApp.setState((st) => {
          const rows = { ...st.data[table] }
          delete rows[rid]
          return { data: { ...st.data, [table]: rows } }
        })
        return 'e1'
      })
      const ime = webkit({ lateMs: 150 })
      const { router } = await openTop()
      await openSheet(router, { kind, id })
      const el = screen.getByTestId(fieldId) as HTMLInputElement
      expect(compose(ime, el, 'かいぎ')).toBe(true)
      await tap(screen.getByTestId(removeId), 0)
      // ゴミ箱へ移すのは変換が終わってから（それまでパネルと欄を残す）
      await wait(60)
      expect(el.isConnected).toBe(true)
      await wait(400)
      await frame()
      expect(sheetOpen()).toBe(false)
      expect(record()).toBeUndefined()
      expect(ime.stuck()).toBe(false)
      await routineStillTakesText(ime)
    },
  )

  it('詳細の画面の件名を変換の途中のまま、複製のお知らせの［開く］を押す: 変換が終わってから複製の詳細に替え、打てなくならない', async () => {
    const ime = webkit({ lateMs: 150 })
    const { router } = await openTop()
    await openSheet(router, { kind: 'detail', id: 'a' })
    fireEvent.click(screen.getByTestId(testIds.itemDuplicate))
    await frame()
    fireEvent.click(screen.getByTestId(testIds.dupStart))
    fireEvent.click(screen.getByTestId('item-date-picker').querySelector('[data-date="2026-11-17"]') as HTMLElement)
    fireEvent.click(screen.getByTestId(testIds.dupSubmit))
    await frame()
    const action = screen.getByRole('button', { name: '開く' })
    const title = screen.getByTestId(testIds.itemTitle) as HTMLTextAreaElement
    expect(compose(ime, title, 'かいぎ')).toBe(true)
    await fingerTap(action)
    // 替えるのは変換が終わってから（それまで元の詳細と欄を残す）。欄からは先に外す（キーボードを閉じる）
    expect(title.isConnected).toBe(true)
    expect(document.activeElement).not.toBe(title)
    await wait(400)
    await frame()
    expect(getData().items.a.title).toBe('資料づくりかいぎ')
    const copy = Object.values(getData().items).find((i) => i.id !== 'a' && i.start === '2026-11-17')
    expect(copy).toBeDefined()
    expect(router.state.location.state).toMatchObject({ sheet: { kind: 'detail', id: copy?.id } })
    expect(ime.stuck()).toBe(false)
    const next = screen.getByTestId(testIds.itemTitle) as HTMLTextAreaElement
    expect(next).not.toBe(title)
    expect(typeAndConfirm(ime, next, '会議')).toBe('資料づくり会議')
  })
})

describe('WebKit の変換のまね: 登録の画面の時刻を変換の途中のまま［登録］を押す（iPhone・iPad）', () => {
  it('開始の時刻（９３０）: 打った時刻で足し（9:30）、1件だけ・打てなくならない', async () => {
    const ime = webkit()
    await openTop()
    fireEvent.click(screen.getByTestId(testIds.calAdd))
    await frame()
    const title = screen.getByTestId(testIds.itemTitle) as HTMLTextAreaElement
    expect(typeAndConfirm(ime, title, '会議')).toBe('会議')
    const start = screen.getByTestId(testIds.itemStartTime) as HTMLInputElement
    act(() => start.focus())
    expect(compose(ime, start, '９３０')).toBe(true)
    await tap(screen.getByTestId(testIds.itemRegister), 0)
    await settle()
    expect(sheetOpen()).toBe(false)
    const added = Object.values(getData().items).filter((i) => i.title === '会議')
    expect(added).toHaveLength(1)
    expect(added[0].startTime).toBe('09:30')
    expect(ime.stuck()).toBe(false)
    await routineStillTakesText(ime)
  })

  it('終了の時刻（開始 9:00・終了の１０３０）: 打った終了で足し（10:30）、打てなくならない', async () => {
    const ime = webkit()
    await openTop()
    fireEvent.click(screen.getByTestId(testIds.calAdd))
    await frame()
    const title = screen.getByTestId(testIds.itemTitle) as HTMLTextAreaElement
    expect(typeAndConfirm(ime, title, '会議')).toBe('会議')
    const start = screen.getByTestId(testIds.itemStartTime) as HTMLInputElement
    act(() => start.focus())
    expect(typeAndConfirm(ime, start, '９００')).toBe('９００')
    await tap(document.querySelector('.modal h2') as HTMLElement)
    await settle()
    expect(start.value).toBe('9:00')
    const end = screen.getByTestId(testIds.itemEndTime) as HTMLInputElement
    act(() => end.focus())
    expect(compose(ime, end, '１０３０')).toBe(true)
    await tap(screen.getByTestId(testIds.itemRegister), 0)
    await settle()
    const added = Object.values(getData().items).filter((i) => i.title === '会議')
    expect(added).toHaveLength(1)
    expect([added[0].startTime, added[0].endTime]).toEqual(['09:00', '10:30'])
    expect(ime.stuck()).toBe(false)
    await routineStillTakesText(ime)
  })
})

describe('WebKit の変換のまね: 行の中の直しを変換の途中のまま、その行を消す押し方（iPhone・iPad）', () => {
  it.each([
    [
      'Task List',
      'task',
      't1',
      'へんしん',
      () => [getData().items.t1.title, getData().items.t1.done],
      ['見積もりの返事へんしん', true],
    ],
    ['Routine List', 'routine', 'r1', 'さんぽ', () => [getData().routines.r1.title, true], ['朝の体操さんぽ', true]],
    [
      'Favorite List',
      'favorite',
      'f1',
      'よむ',
      () => [getData().favorites.f1.text, getData().favorites.f1.done === true],
      ['積んでいる本を読むよむ', true],
    ],
  ] as const)(
    '%s: その行のチェックを押す（済みの所は畳んである）: 変換が終わってから見えている字で保存して済みにし、打てなくならない',
    async (_, list, id, typed, saved, expected) => {
      const ime = webkit({ lateMs: 80 })
      await openTop()
      await openList(list)
      fireEvent.click(screen.getByTestId(listTestIds.rowTitle(list, id)))
      const edit = screen.getByTestId(listTestIds.rowEdit(list, id)) as HTMLInputElement
      expect(compose(ime, edit, typed)).toBe(true)
      await tap(screen.getByTestId(listTestIds.rowCheck(list, id)), 0)
      // 行を消す（済みにする）のは変換が終わってから
      expect(edit.isConnected).toBe(true)
      await wait(300)
      await frame()
      expect(saved()).toEqual(expected)
      expect(ime.stuck()).toBe(false)
      await routineStillTakesText(ime)
    },
  )

  it('L（右の列の Task List）: 件名を変換の途中のまま、その行の依頼者の名前を押す: 変換が終わってから依頼者の欄にし、件名は保存して、打てなくならない', async () => {
    const ime = webkit({ lateMs: 80 })
    await openTop('/week/2026-11-08', 'L')
    fireEvent.click(screen.getByTestId(listTestIds.rowTitle('task', 't1')))
    const edit = screen.getByTestId(listTestIds.rowEdit('task', 't1')) as HTMLInputElement
    expect(compose(ime, edit, 'へんしん')).toBe(true)
    await tap(screen.getByTestId(listTestIds.taskRequester('t1')), 0)
    expect(edit.isConnected).toBe(true)
    await wait(300)
    await frame()
    expect(getData().items.t1.title).toBe('見積もりの返事へんしん')
    expect(screen.queryByTestId(taskTestIds.requesterEdit('t1'))).not.toBeNull()
    expect(ime.stuck()).toBe(false)
    const input = field('routine')
    expect(typeAndConfirm(ime, input, '散歩')).toBe('散歩')
  })
})

describe('Android・PC: 変換の途中に一覧から選んだ後（Chromium は字を書き替えた欄に compositionend を送らない）も、今までどおり', () => {
  async function openAndroid() {
    vi.spyOn(device, 'currentPopSource').mockReturnValue('os-back')
    const win = new FakeWindow('#/week/2026-11-08')
    const history = createAppHistory({ window: win, source: 'os-back', armOnLeaveFail: false, screenOf })
    const r = await renderAt('/week/2026-11-08', { width: 'S', history, data: DATA as never })
    disposers.push(() => {
      r.router.dispose()
      history.dispose()
    })
    return r
  }

  it.each([
    ['空にして', '', null],
    ['1330 と打ち直して', '1330', '13:30'],
  ] as const)(
    '登録の画面の開始を変換の途中に一覧の 12:00 から選び、%s［登録］を押す: 欄の字のとおりに足す',
    async (_, retyped, expected) => {
      await openAndroid()
      fireEvent.click(screen.getByTestId(testIds.calAdd))
      await frame()
      const title = screen.getByTestId(testIds.itemTitle) as HTMLTextAreaElement
      fireEvent.change(title, { target: { value: 'じこく' } })
      const time = screen.getByTestId(testIds.itemStartTime) as HTMLInputElement
      act(() => time.focus())
      fireEvent.click(time)
      fireEvent.compositionStart(time)
      fireEvent.change(time, { target: { value: '11' } })
      const option = screen.getAllByRole('option').find((o) => o.textContent === '12:00') as HTMLElement
      await tap(option)
      expect(time.value).toBe('12:00')
      expect(document.activeElement).toBe(time)
      fireEvent.change(time, { target: { value: retyped } })
      await tap(screen.getByTestId(testIds.itemRegister), 0)
      await frame()
      const added = Object.values(getData().items).filter((i) => i.title === 'じこく')
      expect(added).toHaveLength(1)
      expect(added[0].startTime).toBe(expected)
    },
  )

  it('行の中の直し: 変換の途中に字を書き替えた（200字で切った）後に外を押すと、今までどおりその場で保存して閉じる', async () => {
    await openAndroid()
    await openList('task')
    fireEvent.click(screen.getByTestId(listTestIds.rowTitle('task', 't1')))
    const edit = screen.getByTestId(listTestIds.rowEdit('task', 't1')) as HTMLInputElement
    fireEvent.compositionStart(edit)
    fireEvent.change(edit, { target: { value: '見積もりの返事へんしん' } })
    await tap(document.body, 0)
    expect(screen.queryByTestId(listTestIds.rowEdit('task', 't1'))).toBeNull()
    expect(getData().items.t1.title).toBe('見積もりの返事へんしん')
  })
})

describe('WebKit の変換のまね: 閉じる・替えるのを変換の終わりまで待っている間（iPhone・iPad）', () => {
  it.each([
    ['［やめる］', testIds.itemCancel],
    ['［登録］', testIds.itemRegister],
  ])(
    '登録の画面を変換の途中に端から払い、待っている間に%sを押す: 確かめを出さず・足さずに、書きかけを捨てて閉じる（■27）',
    async (_, button) => {
      const ime = webkit({ lateMs: 150 })
      const { history } = await openTop()
      fireEvent.click(screen.getByTestId(testIds.calAdd))
      await frame()
      const title = screen.getByTestId(testIds.itemTitle) as HTMLTextAreaElement
      expect(compose(ime, title, 'かいぎ')).toBe(true)
      act(() => history.flick(-1))
      await wait(20)
      expect(sheetOpen()).toBe(true)
      await tap(screen.getByTestId(button), 0)
      await wait(400)
      await frame()
      expect(sheetOpen()).toBe(false)
      expect(screen.queryByRole('dialog', { name: '書きかけを捨てますか？' })).toBeNull()
      expect(titles()).not.toContain('かいぎ')
      expect(ime.stuck()).toBe(false)
    },
  )

  it('詳細の画面の［×］を変換の途中に押し、待っている間にほかの所で別の小さな画面に替わった時は、替わった画面を閉じない', async () => {
    const ime = webkit({ lateMs: 150 })
    const { router } = await openTop()
    await openSheet(router, { kind: 'detail', id: 'a' })
    const title = screen.getByTestId(testIds.itemTitle) as HTMLTextAreaElement
    expect(compose(ime, title, 'かいぎ')).toBe(true)
    await tap(screen.getByTestId('modal-close'), 0)
    expect(sheetOpen()).toBe(true)
    await act(async () => router.navigate('/week/2026-11-08', { replace: true, state: { sheet: { kind: 'detail', id: 't1' } } }))
    await wait(400)
    await frame()
    expect(router.state.location.state).toMatchObject({ sheet: { kind: 'detail', id: 't1' } })
    expect(sheetOpen()).toBe(true)
  })

  it('ほかの所の欄（Routine の入力欄）に、外れた後に変換の終わりが来ないまま残った印では、詳細の画面の［×］を待たない', async () => {
    const { router } = await openTop()
    await openList('routine')
    const input = field('routine')
    act(() => input.focus())
    fireEvent.compositionStart(input)
    fireEvent.change(input, { target: { value: 'さんぽ' } })
    act(() => input.blur())
    await openSheet(router, { kind: 'detail', id: 'a' })
    const spy = vi.spyOn(router, 'navigate')
    fireEvent.click(screen.getByTestId('modal-close'))
    expect(spy).toHaveBeenCalledWith(-1)
  })
})

describe('WebKit の変換のまね: 詳細の画面の依頼者を変換の途中に候補から選んだ後（iPhone・iPad）', () => {
  it('欄に戻って変換を使わずに直した字も、止まってから 0.6秒で自動で保存する', async () => {
    const ime = webkit()
    const { router } = await openTop()
    await openSheet(router, { kind: 'detail', id: 'a' })
    const box = screen.getByTestId(testIds.itemRequester) as HTMLInputElement
    fireEvent.change(box, { target: { value: '' } })
    await wait(700)
    act(() => box.focus())
    expect(compose(ime, box, 'さ')).toBe(true)
    const option = screen.getAllByRole('option')[0] as HTMLElement
    expect(option.textContent).toBe('さとう')
    await tap(option)
    await settle()
    expect(getData().items.a.requester).toBe('さとう')
    expect(ime.stuck()).toBe(false)
    await act(async () => {
      box.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true }))
      box.focus()
    })
    fireEvent.change(box, { target: { value: 'さと' } })
    await wait(900)
    expect(getData().items.a.requester).toBe('さと')
  })
})

describe('WebKit の変換のまね: 時刻の欄を変換の途中に離れた・一覧から選んだ後（決めた時刻を、変換が終わってからもう一度決めない。iPhone・iPad）', () => {
  /** 4日の予定（11/10〜11/13 の 9:00〜18:00）と1日の予定（11/10 の 9:00〜10:00） */
  const TIMED = {
    ...DATA,
    items: {
      ...DATA.items,
      m4: mkItem({ id: 'm4', title: '出張', start: '2026-11-10', due: '2026-11-13', startTime: '09:00', endTime: '18:00' }),
      o1: mkItem({ id: 'o1', title: '面談', start: '2026-11-10', startTime: '09:00', endTime: '10:00' }),
    },
  }
  const when = (id: string) => {
    const it = getData().items[id]
    return `${it.start}..${it.due} ${it.startTime}-${it.endTime}`
  }
  const heading = () => document.querySelector('.modal h2') as HTMLElement
  /** 欄を押し、空にしてから text を変換の途中まで打つ */
  function composeTime(ime: WebkitIme, el: HTMLInputElement, text: string) {
    act(() => el.focus())
    fireEvent.change(el, { target: { value: '' } })
    expect(compose(ime, el, text)).toBe(true)
  }

  it.each([
    ['外を押してから［×］', 'leave'],
    ['［×］', 'close'],
    ['端から払う', 'flick'],
  ] as const)(
    '詳細の画面: 4日の予定の終了に 0 を打ち、変換の途中のまま%s: 締め切り日は1日だけ前（11/12）で終了は 24:00（欄も 24:00）。打てなくならない',
    async (_, how) => {
      const ime = webkit()
      const { router, history } = await openTop('/week/2026-11-08', 'S', TIMED)
      await openSheet(router, { kind: 'detail', id: 'm4' })
      const end = screen.getByTestId(testIds.itemEndTime) as HTMLInputElement
      composeTime(ime, end, '0')
      if (how === 'leave') {
        await tap(heading())
        await settle()
        expect(when('m4')).toBe('2026-11-10..2026-11-12 09:00-24:00')
        expect(end.value).toBe('24:00')
        await tap(screen.getByTestId('modal-close'))
      } else if (how === 'close') await tap(screen.getByTestId('modal-close'))
      else act(() => history.flick(1))
      await settle()
      await wait(400)
      expect(sheetOpen()).toBe(false)
      expect(when('m4')).toBe('2026-11-10..2026-11-12 09:00-24:00')
      expect(ime.stuck()).toBe(false)
      await routineStillTakesText(ime)
    },
  )

  it('詳細の画面: 4日の予定の終了に 0 を変換の途中のまま離れ、待っている間に人が欄を押して戻ってからまた離れても、締め切り日は1日だけ前', async () => {
    const ime = webkit({ lateMs: 150 })
    const { router } = await openTop('/week/2026-11-08', 'S', TIMED)
    await openSheet(router, { kind: 'detail', id: 'm4' })
    const end = screen.getByTestId(testIds.itemEndTime) as HTMLInputElement
    composeTime(ime, end, '0')
    await tap(heading())
    await wait(40)
    // 離れた時に決めた字は、書きかけ（ほかのタブの変更を読み込むのを止める物）にしない
    expect(useApp.getState().draftsDirty).toBe(false)
    await act(async () => {
      end.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true }))
      end.focus()
    })
    await wait(300)
    await tap(heading())
    await settle()
    expect(when('m4')).toBe('2026-11-10..2026-11-12 09:00-24:00')
    expect(end.value).toBe('24:00')
    await tap(screen.getByTestId('modal-close'))
    await settle()
    await wait(400)
    expect(sheetOpen()).toBe(false)
    expect(when('m4')).toBe('2026-11-10..2026-11-12 09:00-24:00')
    expect(ime.stuck()).toBe(false)
  })

  it('詳細の画面: 4日の予定の終了に 0 を変換の途中のまま離れ、待っている間に人が欄に戻って、変換が終わってから 0 を打ち足す: 欄は変換が終わった時に 24:00 になり（24:000 は読めずに戻す）、締め切り日は1日だけ前', async () => {
    const ime = webkit({ lateMs: 150 })
    const { router } = await openTop('/week/2026-11-08', 'S', TIMED)
    await openSheet(router, { kind: 'detail', id: 'm4' })
    const end = screen.getByTestId(testIds.itemEndTime) as HTMLInputElement
    composeTime(ime, end, '0')
    await tap(heading())
    await wait(40)
    await act(async () => {
      end.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true }))
      end.focus()
    })
    // 欄の中で変換が終わった（キーボードが決めた）後は、欄を今の値にする（変換を決めてから離れた時と同じ）
    await wait(200)
    expect(end.value).toBe('24:00')
    expect(compose(ime, end, '0')).toBe(true)
    expect(end.value).toBe('24:000')
    await tap(heading())
    await wait(400)
    await frame()
    expect(when('m4')).toBe('2026-11-10..2026-11-12 09:00-24:00')
    expect(end.value).toBe('24:00')
    expect(screen.queryByTestId(TIME_ERROR_TEST_ID)).not.toBeNull()
    expect(ime.stuck()).toBe(false)
  })

  it('詳細の画面: 4日の予定の終了に 0 を変換の途中のまま離れ、変換が決まる前に人が欄に戻って 0 を続けて打ち（欄は 00）、また離れる: 打った 00 は変換を決めてから打った時と同じく決める（24:00 の終了に 0 を打った時と同じく、締め切り日はもう1日前。どの端末でも今までどおり）', async () => {
    const ime = webkit({ lateMs: 150 })
    const { router } = await openTop('/week/2026-11-08', 'S', TIMED)
    await openSheet(router, { kind: 'detail', id: 'm4' })
    const end = screen.getByTestId(testIds.itemEndTime) as HTMLInputElement
    composeTime(ime, end, '0')
    await tap(heading())
    expect(when('m4')).toBe('2026-11-10..2026-11-12 09:00-24:00')
    await wait(40)
    await comeBack(end)
    composeMore(ime, end, '0', '0')
    expect(end.value).toBe('00')
    await tap(heading())
    await wait(400)
    await frame()
    expect(when('m4')).toBe('2026-11-10..2026-11-11 09:00-24:00')
    expect(end.value).toBe('24:00')
    expect(ime.stuck()).toBe(false)
  })

  it('詳細の画面: 4日の予定の終了に 0 を変換の途中のまま離れて欄に戻った後に、ほかの所で終了が 20:00 に替わると、欄は 20:00 になり、打ち直した 0 はまた決める', async () => {
    const ime = webkit({ lateMs: 150 })
    const { router } = await openTop('/week/2026-11-08', 'S', TIMED)
    await openSheet(router, { kind: 'detail', id: 'm4' })
    const end = screen.getByTestId(testIds.itemEndTime) as HTMLInputElement
    composeTime(ime, end, '0')
    await tap(heading())
    await wait(40)
    await act(async () => {
      end.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true }))
      end.focus()
    })
    await wait(200)
    expect(when('m4')).toBe('2026-11-10..2026-11-12 09:00-24:00')
    act(() => void actions.updateItem('m4', { endTime: '20:00' }))
    await frame()
    expect(end.value).toBe('20:00')
    fireEvent.change(end, { target: { value: '0' } })
    await tap(heading())
    await settle()
    expect(when('m4')).toBe('2026-11-10..2026-11-11 09:00-24:00')
    expect(end.value).toBe('24:00')
  })

  it('詳細の画面: 4日の予定の終了に 0 を変換の途中のまま離れて欄に戻り、一覧から今の 24:00 を選んでから 0 を打ち直して離れると、その 0 はまた決める', async () => {
    const ime = webkit({ lateMs: 150 })
    const { router } = await openTop('/week/2026-11-08', 'S', TIMED)
    await openSheet(router, { kind: 'detail', id: 'm4' })
    const end = screen.getByTestId(testIds.itemEndTime) as HTMLInputElement
    composeTime(ime, end, '0')
    await tap(heading())
    await wait(40)
    await act(async () => {
      end.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true }))
      end.focus()
    })
    await wait(200)
    fireEvent.click(end)
    await tap(screen.getAllByRole('option').find((o) => o.textContent === '24:00') as HTMLElement)
    expect(when('m4')).toBe('2026-11-10..2026-11-12 09:00-24:00')
    expect(end.value).toBe('24:00')
    fireEvent.change(end, { target: { value: '0' } })
    await tap(heading())
    await settle()
    expect(when('m4')).toBe('2026-11-10..2026-11-11 09:00-24:00')
  })

  it('詳細の画面: 1日の予定（9:00〜10:00）の終了に 900 を変換の途中のまま離れると、終了は空になり欄も空。後で開始を 8:00 にして閉じても終了は空のまま', async () => {
    const ime = webkit()
    const { router } = await openTop('/week/2026-11-08', 'S', TIMED)
    await openSheet(router, { kind: 'detail', id: 'o1' })
    const end = screen.getByTestId(testIds.itemEndTime) as HTMLInputElement
    composeTime(ime, end, '900')
    await tap(heading())
    await settle()
    expect(when('o1')).toBe('2026-11-10..null 09:00-null')
    expect(end.value).toBe('')
    const start = screen.getByTestId(testIds.itemStartTime) as HTMLInputElement
    act(() => start.focus())
    fireEvent.change(start, { target: { value: '8:00' } })
    await tap(heading())
    await settle()
    expect(when('o1')).toBe('2026-11-10..null 08:00-null')
    await tap(screen.getByTestId('modal-close'))
    await settle()
    expect(sheetOpen()).toBe(false)
    expect(when('o1')).toBe('2026-11-10..null 08:00-null')
    expect(ime.stuck()).toBe(false)
  })

  it('登録の画面: 開始に 11 を打ち、変換の途中のまま一覧の 12:00 を選んで、変換が決まる前に［登録］を押す: 選んだ 12:00 で1件だけ足し、打てなくならない', async () => {
    const ime = webkit({ lateMs: 250 })
    await openTop()
    fireEvent.click(screen.getByTestId(testIds.calAdd))
    await frame()
    const title = screen.getByTestId(testIds.itemTitle) as HTMLTextAreaElement
    expect(typeAndConfirm(ime, title, '会議')).toBe('会議')
    const start = screen.getByTestId(testIds.itemStartTime) as HTMLInputElement
    act(() => start.focus())
    fireEvent.click(start)
    expect(compose(ime, start, '11')).toBe(true)
    const option = screen.getAllByRole('option').find((o) => o.textContent === '12:00') as HTMLElement
    await tap(option)
    await wait(60)
    // 変換が決まる前（まだ欄の字は書き替えていない）
    expect(start.value).toBe('11')
    await tap(screen.getByTestId(testIds.itemRegister), 0)
    await wait(400)
    await frame()
    expect(sheetOpen()).toBe(false)
    const added = Object.values(getData().items).filter((i) => i.title === '会議')
    expect(added.map((i) => i.startTime)).toEqual(['12:00'])
    expect(ime.stuck()).toBe(false)
    await routineStillTakesText(ime)
  })

  it('登録の画面: 開始に 11 を打ち、変換の途中のまま一覧の 12:00 を選ぶと、変換が終わってから欄も 12:00 にし、閉じても 12:00 のまま', async () => {
    const ime = webkit()
    await openTop()
    fireEvent.click(screen.getByTestId(testIds.calAdd))
    await frame()
    const title = screen.getByTestId(testIds.itemTitle) as HTMLTextAreaElement
    expect(typeAndConfirm(ime, title, '会議')).toBe('会議')
    const start = screen.getByTestId(testIds.itemStartTime) as HTMLInputElement
    act(() => start.focus())
    fireEvent.click(start)
    expect(compose(ime, start, '11')).toBe(true)
    await tap(screen.getAllByRole('option').find((o) => o.textContent === '12:00') as HTMLElement)
    await settle()
    expect(start.value).toBe('12:00')
    await tap(screen.getByTestId(testIds.itemRegister), 0)
    await settle()
    expect(sheetOpen()).toBe(false)
    expect(
      Object.values(getData().items)
        .filter((i) => i.title === '会議')
        .map((i) => i.startTime),
    ).toEqual(['12:00'])
    expect(ime.stuck()).toBe(false)
  })

  /** 一覧の選び肢（字で） */
  const option = (label: string) => screen.getAllByRole('option').find((o) => o.textContent === label) as HTMLElement
  /** 人が欄を押して戻る（iPhone は指を離した後の mousedown の時にフォーカスが来る） */
  const comeBack = (el: HTMLElement) =>
    act(async () => {
      el.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true }))
      el.focus()
    })
  /** 人がほかの欄（終了・メモ）を押す: 指を離した後の mousedown の時にその欄へフォーカスが移り、click で時刻の一覧を開く */
  async function tapField(el: HTMLElement) {
    await act(async () => {
      pointer(el, 'pointerdown', 120, 120, 72)
      touch(el, 'touchstart', 120, 120, true)
    })
    await wait(40)
    await act(async () => {
      pointer(el, 'pointerup', 120, 120, 72)
      touch(el, 'touchend', 120, 120, false)
      el.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true }))
      el.focus()
      el.dispatchEvent(new MouseEvent('mouseup', { bubbles: true, cancelable: true }))
      fireEvent.click(el)
    })
  }
  /** 変換の途中の字（typed）に続けて more を1字ずつ打つ（同じ変換の続き） */
  function composeMore(ime: WebkitIme, el: HTMLInputElement, typed: string, more: string) {
    for (let i = 1; i <= more.length; i++) act(() => void expect(ime.type(el, typed + more.slice(0, i))).toBe(true))
  }

  it.each([[150], [40]])(
    '詳細の画面: 開始に 11 を変換の途中のまま一覧の 12:00 を選び、待っている間に欄を押して戻って 00 を続けて打ち（欄は 1100）、外を押す: 打った 11:00 にする（変換を決めてから打った時と同じ。lateMs %i）',
    async (late) => {
      const ime = webkit({ lateMs: late })
      const { router } = await openTop('/week/2026-11-08', 'S', TIMED)
      await openSheet(router, { kind: 'detail', id: 'o1' })
      const start = screen.getByTestId(testIds.itemStartTime) as HTMLInputElement
      composeTime(ime, start, '11')
      fireEvent.click(start)
      await tap(option('12:00'))
      expect(when('o1')).toBe('2026-11-10..2026-11-11 12:00-10:00')
      await comeBack(start)
      composeMore(ime, start, '11', '00')
      expect(start.value).toBe('1100')
      await tap(heading())
      await wait(late + 300)
      await frame()
      expect(when('o1')).toBe('2026-11-10..2026-11-11 11:00-10:00')
      expect(start.value).toBe('11:00')
      expect(ime.stuck()).toBe(false)
    },
  )

  it('登録の画面: 開始に 11 を変換の途中のまま一覧の 12:00 を選び、すぐ欄を押して戻って 00 を続けて打ち、［登録］: 打った 11:00 で足す', async () => {
    const ime = webkit({ lateMs: 40 })
    await openTop()
    fireEvent.click(screen.getByTestId(testIds.calAdd))
    await frame()
    const title = screen.getByTestId(testIds.itemTitle) as HTMLTextAreaElement
    expect(typeAndConfirm(ime, title, '会議')).toBe('会議')
    const start = screen.getByTestId(testIds.itemStartTime) as HTMLInputElement
    act(() => start.focus())
    fireEvent.click(start)
    expect(compose(ime, start, '11')).toBe(true)
    await tap(option('12:00'))
    await comeBack(start)
    composeMore(ime, start, '11', '00')
    await tap(screen.getByTestId(testIds.itemRegister), 0)
    await wait(400)
    await frame()
    expect(sheetOpen()).toBe(false)
    expect(
      Object.values(getData().items)
        .filter((i) => i.title === '会議')
        .map((i) => i.startTime),
    ).toEqual(['11:00'])
    expect(ime.stuck()).toBe(false)
  })

  it('詳細の画面: 1日の予定（9:00〜10:00）の終了に ９ を変換の途中のまま一覧の 24:00 を選び、欄に戻って ００ を続けて打ち（開始と同じ ９００）、［×］: 終了は空', async () => {
    const ime = webkit({ lateMs: 40 })
    const { router } = await openTop('/week/2026-11-08', 'S', TIMED)
    await openSheet(router, { kind: 'detail', id: 'o1' })
    const end = screen.getByTestId(testIds.itemEndTime) as HTMLInputElement
    composeTime(ime, end, '９')
    fireEvent.click(end)
    await tap(option('24:00'))
    expect(when('o1')).toBe('2026-11-10..null 09:00-24:00')
    await comeBack(end)
    composeMore(ime, end, '９', '００')
    expect(end.value).toBe('９００')
    await tap(screen.getByTestId('modal-close'))
    await settle()
    await wait(400)
    expect(sheetOpen()).toBe(false)
    expect(when('o1')).toBe('2026-11-10..null 09:00-null')
    expect(ime.stuck()).toBe(false)
  })

  it('詳細の画面: 開始に読めない字（あ）を変換の途中のまま一覧の 12:00 を選び、待っている間に欄に戻ってから外を押す: 読めない字の理由は出さず、12:00 のまま', async () => {
    const ime = webkit({ lateMs: 150 })
    const { router } = await openTop('/week/2026-11-08', 'S', TIMED)
    await openSheet(router, { kind: 'detail', id: 'o1' })
    const start = screen.getByTestId(testIds.itemStartTime) as HTMLInputElement
    composeTime(ime, start, 'あ')
    fireEvent.click(start)
    await tap(option('12:00'))
    await comeBack(start)
    await tap(heading())
    expect(screen.queryByTestId(TIME_ERROR_TEST_ID)).toBeNull()
    await wait(450)
    await frame()
    expect(screen.queryByTestId(TIME_ERROR_TEST_ID)).toBeNull()
    expect(when('o1')).toBe('2026-11-10..2026-11-11 12:00-10:00')
    expect(start.value).toBe('12:00')
    expect(ime.stuck()).toBe(false)
  })

  it.each([
    ['変換はそのまま', false],
    ['裏の間にキーボードが変換を決めた', true],
  ] as const)(
    '詳細の画面: 4日の予定の終了に 0 を変換の途中のまま、アプリを裏に回して戻り（%s）、外を押して［×］: 締め切り日は1日だけ前（11/12）で欄は 24:00',
    async (_, confirmInBackground) => {
      const ime = webkit()
      const { router } = await openTop('/week/2026-11-08', 'S', TIMED)
      await openSheet(router, { kind: 'detail', id: 'm4' })
      const end = screen.getByTestId(testIds.itemEndTime) as HTMLInputElement
      composeTime(ime, end, '0')
      // 裏に回る（src/store/lifecycle.ts の saveBeforeLeave が打ちかけを決める）
      act(() => flushAllDrafts())
      expect(when('m4')).toBe('2026-11-10..2026-11-12 09:00-24:00')
      if (confirmInBackground) act(() => void ime.confirm())
      await wait(50)
      await tap(heading())
      await settle()
      await wait(400)
      expect(when('m4'), '離れた時').toBe('2026-11-10..2026-11-12 09:00-24:00')
      expect(end.value).toBe('24:00')
      await tap(screen.getByTestId('modal-close'))
      await settle()
      await wait(400)
      expect(sheetOpen()).toBe(false)
      expect(when('m4'), '閉じた後').toBe('2026-11-10..2026-11-12 09:00-24:00')
      expect(ime.stuck()).toBe(false)
    },
  )

  // 欄にフォーカスがあるまま変換の途中の時に値が替わった（裏に回って打ちかけを決めた・ほかの端末で替わった）時は、時間がたっても
  // 欄の字を書き替えない（変換の終わりを待つ上限の 0.3秒は、欄から外れた後の物。人は変換の途中のまま、いくらでも止まっていられる）
  it('詳細の画面: 4日の予定の終了に 0 を変換の途中のまま、アプリを裏に回して 1秒たってから戻る: 欄は 0 のままで打てなくならず、外を押すと締め切り日は1日だけ前（11/12）で欄は 24:00。キーボードが決める時に戻したフォーカスもまた外す', async () => {
    const ime = webkit()
    const { router } = await openTop('/week/2026-11-08', 'S', TIMED)
    await openSheet(router, { kind: 'detail', id: 'm4' })
    const end = screen.getByTestId(testIds.itemEndTime) as HTMLInputElement
    composeTime(ime, end, '0')
    act(() => flushAllDrafts())
    expect(when('m4')).toBe('2026-11-10..2026-11-12 09:00-24:00')
    await wait(1000)
    await frame()
    expect(end.value).toBe('0')
    expect(ime.stuck()).toBe(false)
    await tap(heading())
    await settle()
    await wait(400)
    expect(ime.refocused()).toBe(1)
    expect(document.activeElement).not.toBe(end)
    expect(when('m4')).toBe('2026-11-10..2026-11-12 09:00-24:00')
    expect(end.value).toBe('24:00')
    await tap(screen.getByTestId('modal-close'))
    await settle()
    await wait(400)
    expect(sheetOpen()).toBe(false)
    expect(when('m4')).toBe('2026-11-10..2026-11-12 09:00-24:00')
    expect(ime.stuck()).toBe(false)
    await routineStillTakesText(ime)
  })

  it('詳細の画面: 4日の予定の終了に 0 を変換の途中のまま、アプリを裏に回して 1秒たってから戻り、欄の中で候補を押して決める: 欄は決めた後に 24:00 になり、締め切り日は1日だけ前のまま', async () => {
    const ime = webkit()
    const { router } = await openTop('/week/2026-11-08', 'S', TIMED)
    await openSheet(router, { kind: 'detail', id: 'm4' })
    const end = screen.getByTestId(testIds.itemEndTime) as HTMLInputElement
    composeTime(ime, end, '0')
    act(() => flushAllDrafts())
    await wait(1000)
    expect(ime.stuck()).toBe(false)
    let confirmed = false
    act(() => void (confirmed = ime.confirm()))
    expect(confirmed).toBe(true)
    await wait(20)
    await frame()
    expect(end.value).toBe('24:00')
    expect(document.activeElement).toBe(end)
    await tap(heading())
    await settle()
    expect(when('m4')).toBe('2026-11-10..2026-11-12 09:00-24:00')
    expect(end.value).toBe('24:00')
    expect(ime.stuck()).toBe(false)
  })

  it.each([
    ['1秒たってから戻って 0 を続けて打つ', 1000, 0],
    ['すぐ戻って 0 を続けて打ち、0.5秒止まる', 100, 500],
  ] as const)(
    '詳細の画面: 4日の予定の終了に 0 を変換の途中のまま、アプリを裏に回し、%sから外を押す: 打った 00 は変換を決めてから打った時と同じく決め（締め切り日はもう1日前）、欄は 24:00。打てなくならない',
    async (_, away, pause) => {
      const ime = webkit()
      const { router } = await openTop('/week/2026-11-08', 'S', TIMED)
      await openSheet(router, { kind: 'detail', id: 'm4' })
      const end = screen.getByTestId(testIds.itemEndTime) as HTMLInputElement
      composeTime(ime, end, '0')
      act(() => flushAllDrafts())
      await wait(away)
      expect(ime.stuck()).toBe(false)
      composeMore(ime, end, '0', '0')
      expect(end.value).toBe('00')
      await wait(pause)
      expect(ime.stuck()).toBe(false)
      await tap(heading())
      await settle()
      await wait(400)
      expect(when('m4')).toBe('2026-11-10..2026-11-11 09:00-24:00')
      expect(end.value).toBe('24:00')
      expect(ime.stuck()).toBe(false)
    },
  )

  it('登録の画面: 開始に 9 を変換の途中のまま、アプリを裏に回して 1秒たってから戻り、30 を続けて打って［登録］: 打った 9:30 で1件だけ足し、打てなくならない', async () => {
    const ime = webkit()
    await openTop()
    fireEvent.click(screen.getByTestId(testIds.calAdd))
    await frame()
    const title = screen.getByTestId(testIds.itemTitle) as HTMLTextAreaElement
    expect(typeAndConfirm(ime, title, '会議')).toBe('会議')
    const start = screen.getByTestId(testIds.itemStartTime) as HTMLInputElement
    composeTime(ime, start, '9')
    act(() => flushAllDrafts())
    await wait(1000)
    expect(start.value).toBe('9')
    expect(ime.stuck()).toBe(false)
    composeMore(ime, start, '9', '30')
    await tap(screen.getByTestId(testIds.itemRegister), 0)
    await settle()
    await wait(400)
    expect(sheetOpen()).toBe(false)
    expect(
      Object.values(getData().items)
        .filter((i) => i.title === '会議')
        .map((i) => i.startTime),
    ).toEqual(['09:30'])
    expect(ime.stuck()).toBe(false)
    await routineStillTakesText(ime)
  })

  it('詳細の画面: 開始に 93 を変換の途中のまま、ほかの端末で開始が 8:00 に替わり、0.5秒止まる: 欄は 93 のままで打てなくならず、外を押すと 8:00（93 は決めない。変換を決めてから打った字がほかの端末の 8:00 に書き替わった時と同じ）', async () => {
    const ime = webkit()
    const { router } = await openTop('/week/2026-11-08', 'S', TIMED)
    await openSheet(router, { kind: 'detail', id: 'o1' })
    const start = screen.getByTestId(testIds.itemStartTime) as HTMLInputElement
    composeTime(ime, start, '93')
    act(() => void actions.updateItem('o1', { startTime: '08:00' }))
    await frame()
    await wait(500)
    expect(start.value).toBe('93')
    expect(ime.stuck()).toBe(false)
    await tap(heading())
    await settle()
    await wait(400)
    expect(when('o1')).toBe('2026-11-10..null 08:00-10:00')
    expect(start.value).toBe('8:00')
    expect(ime.stuck()).toBe(false)
  })

  it('詳細の画面: 開始に 93 を変換の途中のまま、ほかの端末で開始が 8:00 に替わり、すぐ 0 を続けて打ち（930）、0.5秒止まってから外を押す: 打った 9:30 にし、打てなくならない', async () => {
    const ime = webkit()
    const { router } = await openTop('/week/2026-11-08', 'S', TIMED)
    await openSheet(router, { kind: 'detail', id: 'o1' })
    const start = screen.getByTestId(testIds.itemStartTime) as HTMLInputElement
    composeTime(ime, start, '93')
    act(() => void actions.updateItem('o1', { startTime: '08:00' }))
    await frame()
    composeMore(ime, start, '93', '0')
    await wait(500)
    expect(ime.stuck()).toBe(false)
    await tap(heading())
    await settle()
    await wait(400)
    expect(when('o1')).toBe('2026-11-10..null 09:30-10:00')
    expect(start.value).toBe('9:30')
    expect(ime.stuck()).toBe(false)
  })

  it('Android・PC（OS の［戻る］）: 4日の予定の終了に変換の途中の 0 を打ったまま裏に回ると、今までどおりその場で決めて欄も 24:00 にする', async () => {
    vi.spyOn(device, 'currentPopSource').mockReturnValue('os-back')
    const win = new FakeWindow('#/week/2026-11-08')
    const history = createAppHistory({ window: win, source: 'os-back', armOnLeaveFail: false, screenOf })
    const r = await renderAt('/week/2026-11-08', { width: 'S', history, data: TIMED as never })
    disposers.push(() => {
      r.router.dispose()
      history.dispose()
    })
    await openSheet(r.router, { kind: 'detail', id: 'm4' })
    const end = screen.getByTestId(testIds.itemEndTime) as HTMLInputElement
    act(() => end.focus())
    fireEvent.change(end, { target: { value: '' } })
    fireEvent.compositionStart(end)
    fireEvent.change(end, { target: { value: '0' } })
    act(() => flushAllDrafts())
    expect(when('m4')).toBe('2026-11-10..2026-11-12 09:00-24:00')
    expect(end.value).toBe('24:00')
    expect(document.activeElement).toBe(end)
    await wait(400)
    expect(end.value).toBe('24:00')
    expect(when('m4')).toBe('2026-11-10..2026-11-12 09:00-24:00')
  })

  it.each([
    ['終了の欄', 0],
    ['終了の欄', 40],
    ['終了の欄', 150],
    ['メモ', 40],
  ] as const)(
    '詳細の画面: 開始に 930 を変換の途中のまま%sを押す: 変換が終わった後も押した欄にフォーカスがあり（終了は一覧も開いたまま）、続けて打てる（lateMs %i）',
    async (target, late) => {
      const ime = webkit({ lateMs: late })
      const { router } = await openTop('/week/2026-11-08', 'S', TIMED)
      await openSheet(router, { kind: 'detail', id: 'o1' })
      const start = screen.getByTestId(testIds.itemStartTime) as HTMLInputElement
      composeTime(ime, start, '930')
      const next = screen.getByTestId(target === 'メモ' ? testIds.itemMemo : testIds.itemEndTime) as HTMLInputElement
      await tapField(next)
      await wait(late + 60)
      await frame()
      expect(ime.refocused()).toBe(1)
      expect(document.activeElement).toBe(next)
      expect(start.value).toBe('9:30')
      expect(when('o1')).toBe('2026-11-10..null 09:30-10:00')
      if (target === 'メモ') return
      // 押した時に開いた終了の一覧も開いたまま（外れた時に閉じた物を開き直す）
      expect(screen.queryByTestId(timeListTestId('end'))).not.toBeNull()
      fireEvent.change(next, { target: { value: '' } })
      expect(compose(ime, next, '1030')).toBe(true)
      await tap(heading())
      await wait(late + 300)
      await frame()
      expect(when('o1')).toBe('2026-11-10..null 09:30-10:30')
      expect(next.value).toBe('10:30')
      expect(ime.stuck()).toBe(false)
    },
  )

  /** 押してもフォーカスを取らず、欄からも外さないボタンを押す（iPhone・iPad で、押した欄にフォーカスが残る時） */
  async function tapKeepingFocus(target: HTMLElement) {
    await act(async () => {
      pointer(target, 'pointerdown', 120, 120, 73)
      touch(target, 'touchstart', 120, 120, true)
    })
    await act(async () => {
      pointer(target, 'pointerup', 120, 120, 73)
      touch(target, 'touchend', 120, 120, false)
      target.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true }))
      target.dispatchEvent(new MouseEvent('mouseup', { bubbles: true, cancelable: true }))
      fireEvent.click(target)
    })
  }

  it('詳細の画面: 開始に 930 を変換の途中のまま終了の欄を押し、変換が決まる前に終了の一覧の 12:00 を選ぶ: 変換が終わった後に、閉じた終了の一覧を開き直さない（lateMs 250）', async () => {
    const ime = webkit({ lateMs: 250 })
    const { router } = await openTop('/week/2026-11-08', 'S', TIMED)
    await openSheet(router, { kind: 'detail', id: 'o1' })
    const start = screen.getByTestId(testIds.itemStartTime) as HTMLInputElement
    composeTime(ime, start, '930')
    const end = screen.getByTestId(testIds.itemEndTime) as HTMLInputElement
    await tapField(end)
    expect(screen.queryByTestId(timeListTestId('end'))).not.toBeNull()
    await tap(option('12:00'))
    expect(screen.queryByTestId(timeListTestId('end'))).toBeNull()
    await wait(400)
    await frame()
    expect(ime.refocused()).toBe(1)
    expect(screen.queryByTestId(timeListTestId('end'))).toBeNull()
    expect(document.activeElement).not.toBe(start)
    expect(when('o1')).toBe('2026-11-10..null 09:30-12:00')
    expect(start.value).toBe('9:30')
    expect(end.value).toBe('12:00')
    expect(ime.stuck()).toBe(false)
  })

  it('詳細の画面: 開始に 930 を変換の途中のまま終了の欄を押し、変換が決まる前に種類のボタンを押す（終了の一覧が閉じる）: 変換が終わった後に、終了の一覧を開き直さない（lateMs 150）', async () => {
    const ime = webkit({ lateMs: 150 })
    const { router } = await openTop('/week/2026-11-08', 'S', TIMED)
    await openSheet(router, { kind: 'detail', id: 'o1' })
    const start = screen.getByTestId(testIds.itemStartTime) as HTMLInputElement
    composeTime(ime, start, '930')
    await tapField(screen.getByTestId(testIds.itemEndTime))
    await tapKeepingFocus(screen.getByTestId(testIds.itemKind('private')))
    expect(screen.queryByTestId(timeListTestId('end'))).toBeNull()
    await wait(400)
    await frame()
    expect(ime.refocused()).toBe(1)
    expect(screen.queryByTestId(timeListTestId('end'))).toBeNull()
    expect(document.activeElement).not.toBe(start)
    expect(when('o1')).toBe('2026-11-10..null 09:30-10:00')
    expect(ime.stuck()).toBe(false)
  })

  it('詳細の画面: 開始に 930 を変換の途中のまま終了の欄を押し、キーボードが変換を決めてから欄へ戻す前に人がボタンを押す: 終了の欄へ戻さない（押した所を替えない）', async () => {
    const ime = webkit({ lateMs: 40 })
    const { router } = await openTop('/week/2026-11-08', 'S', TIMED)
    await openSheet(router, { kind: 'detail', id: 'o1' })
    const start = screen.getByTestId(testIds.itemStartTime) as HTMLInputElement
    composeTime(ime, start, '930')
    const button = screen.getByTestId(testIds.itemKind('private'))
    // WebKit が変換を決めるために開始の欄へフォーカスを戻した直後（欄へ戻す前の 0ms より先）に、ボタンを押した指の mousedown が来る
    // （終了の欄を押す前に見張り始める: 押すのに 40ms より長くかかっても、戻したフォーカスを見落とさない）
    const onFocus = (e: FocusEvent) => {
      if (e.target !== start) return
      document.removeEventListener('focus', onFocus, true)
      queueMicrotask(() => button.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true })))
    }
    document.addEventListener('focus', onFocus, true)
    disposers.push(() => document.removeEventListener('focus', onFocus, true))
    await tapField(screen.getByTestId(testIds.itemEndTime))
    await wait(150)
    await frame()
    expect(ime.refocused()).toBe(1)
    expect(document.activeElement).toBe(document.body)
    expect(screen.queryByTestId(timeListTestId('end'))).toBeNull()
    expect(when('o1')).toBe('2026-11-10..null 09:30-10:00')
    expect(ime.stuck()).toBe(false)
  })

  it('詳細の画面: 開始に 930 を変換の途中のまま終了の欄を押し、変換が決まる前にメモを押す: 変換が終わった後もメモにフォーカスがある（最後に押した欄へ戻す。lateMs 150）', async () => {
    const ime = webkit({ lateMs: 150 })
    const { router } = await openTop('/week/2026-11-08', 'S', TIMED)
    await openSheet(router, { kind: 'detail', id: 'o1' })
    const start = screen.getByTestId(testIds.itemStartTime) as HTMLInputElement
    composeTime(ime, start, '930')
    await tapField(screen.getByTestId(testIds.itemEndTime))
    const memo = screen.getByTestId(testIds.itemMemo) as HTMLTextAreaElement
    await tapField(memo)
    await wait(300)
    await frame()
    expect(ime.refocused()).toBe(1)
    expect(document.activeElement).toBe(memo)
    expect(screen.queryByTestId(timeListTestId('end'))).toBeNull()
    expect(when('o1')).toBe('2026-11-10..null 09:30-10:00')
    expect(ime.stuck()).toBe(false)
  })

  it.each([
    ['', false],
    ['（WebKit がほかへ移したフォーカスの後にも決めた字を書く時も）', true],
  ] as const)(
    '登録の画面: 開始に ９３０ を変換の途中のまま［×］を押し（閉じるのも変換の終わりを待つ）、「書きかけを捨てますか？」で［戻る］: 欄は 9:30 になり、［登録］で 9:30 の予定を足す%s',
    async (_, writeAfterFocusMoved) => {
      const ime = webkit({ writeAfterFocusMoved })
      await openTop()
      fireEvent.click(screen.getByTestId(testIds.calAdd))
      await frame()
      const title = screen.getByTestId(testIds.itemTitle) as HTMLTextAreaElement
      expect(typeAndConfirm(ime, title, '会議')).toBe('会議')
      const start = screen.getByTestId(testIds.itemStartTime) as HTMLInputElement
      act(() => start.focus())
      expect(compose(ime, start, '９３０')).toBe(true)
      await tap(screen.getByTestId('modal-close'))
      await settle()
      expect(ime.refocused()).toBe(1)
      fireEvent.click(await screen.findByTestId(DISCARD_TEST_IDS.keep))
      await frame()
      expect(sheetOpen()).toBe(true)
      expect(start.value).toBe('9:30')
      await tap(screen.getByTestId(testIds.itemRegister), 0)
      await settle()
      expect(sheetOpen()).toBe(false)
      expect(
        Object.values(getData().items)
          .filter((i) => i.title === '会議')
          .map((i) => i.startTime),
      ).toEqual(['09:30'])
      expect(ime.stuck()).toBe(false)
    },
  )

  it('詳細の画面: 開始に 11 を変換の途中のまま一覧の 12:00 を選び、変換が決まる前にアプリを裏に回す: 選ぶ前に打っていた 11 は決めず（書きかけにもしない）、12:00 のまま', async () => {
    const ime = webkit({ lateMs: 150 })
    const { router } = await openTop('/week/2026-11-08', 'S', TIMED)
    await openSheet(router, { kind: 'detail', id: 'o1' })
    const start = screen.getByTestId(testIds.itemStartTime) as HTMLInputElement
    composeTime(ime, start, '11')
    fireEvent.click(start)
    await tap(option('12:00'))
    expect(useApp.getState().draftsDirty).toBe(false)
    act(() => flushAllDrafts())
    expect(when('o1')).toBe('2026-11-10..2026-11-11 12:00-10:00')
    await wait(400)
    await frame()
    expect(when('o1')).toBe('2026-11-10..2026-11-11 12:00-10:00')
    expect(start.value).toBe('12:00')
    expect(ime.stuck()).toBe(false)
  })

  it('詳細の画面: 開始に 11 を変換の途中のまま一覧の 12:00 を選び、変換が決まる前にほかの所で画面が替わって詳細の画面が消える: 選ぶ前に打っていた 11 は決めず、12:00 のまま', async () => {
    const ime = webkit({ lateMs: 150 })
    const { router } = await openTop('/week/2026-11-08', 'S', TIMED)
    await openSheet(router, { kind: 'detail', id: 'o1' })
    const start = screen.getByTestId(testIds.itemStartTime) as HTMLInputElement
    composeTime(ime, start, '11')
    fireEvent.click(start)
    await tap(option('12:00'))
    await act(async () => router.navigate('/week/2026-11-08', { state: {} }))
    await frame()
    expect(sheetOpen()).toBe(false)
    expect(when('o1')).toBe('2026-11-10..2026-11-11 12:00-10:00')
    await wait(400)
    expect(when('o1')).toBe('2026-11-10..2026-11-11 12:00-10:00')
  })

  // WebKit は変換を決める時に、変換中の字を消して（入力の出来事 deleteCompositionText）から決めた字を書き直す（insertFromComposition）。
  // 片付けた後に残った字（今の値とみなす字）を同じ時刻の字で書き直しただけなら、人が打った字ではない（変換の終わりに今の値にする）
  it('詳細の画面: 4日の予定の終了に 0 を変換の途中のまま、アプリを裏に回して 1秒たってから戻り、欄の中で全角の ０ の候補を押す: 欄は決めた後に 24:00 になり、外を押しても締め切り日は1日だけ前（11/12）のまま', async () => {
    const ime = webkit()
    const { router } = await openTop('/week/2026-11-08', 'S', TIMED)
    await openSheet(router, { kind: 'detail', id: 'm4' })
    const end = screen.getByTestId(testIds.itemEndTime) as HTMLInputElement
    composeTime(ime, end, '0')
    act(() => flushAllDrafts())
    await wait(1000)
    let confirmed = false
    act(() => void (confirmed = ime.confirm('０')))
    expect(confirmed).toBe(true)
    await wait(20)
    await frame()
    expect(end.value).toBe('24:00')
    await tap(heading())
    await settle()
    await wait(400)
    expect(when('m4')).toBe('2026-11-10..2026-11-12 09:00-24:00')
    expect(end.value).toBe('24:00')
    await tap(screen.getByTestId('modal-close'))
    await settle()
    await wait(400)
    expect(when('m4')).toBe('2026-11-10..2026-11-12 09:00-24:00')
    expect(ime.stuck()).toBe(false)
  })

  it('詳細の画面: 開始に 930 を変換の途中のまま、ほかの端末で開始が 8:00 に替わり、0.5秒止まってから欄の中で候補を押して決める: 欄は決めた後に 8:00 になり、外を押しても 8:00（930 は決めない）', async () => {
    const ime = webkit()
    const { router } = await openTop('/week/2026-11-08', 'S', TIMED)
    await openSheet(router, { kind: 'detail', id: 'o1' })
    const start = screen.getByTestId(testIds.itemStartTime) as HTMLInputElement
    composeTime(ime, start, '930')
    act(() => void actions.updateItem('o1', { startTime: '08:00' }))
    await frame()
    await wait(500)
    expect(start.value).toBe('930')
    act(() => void expect(ime.confirm()).toBe(true))
    await wait(20)
    await frame()
    expect(start.value).toBe('8:00')
    expect(document.activeElement).toBe(start)
    await tap(heading())
    await settle()
    await wait(400)
    expect(when('o1')).toBe('2026-11-10..null 08:00-10:00')
    expect(start.value).toBe('8:00')
    expect(ime.stuck()).toBe(false)
  })

  it('詳細の画面: 開始に 11 を変換の途中のまま一覧の 12:00 を選び、変換が決まる前に欄を押して戻ると欄の中で変換が決まる: 欄は 12:00 になり、外を押しても 12:00（選ぶ前の 11 は決めない）', async () => {
    const ime = webkit({ lateMs: 150 })
    const { router } = await openTop('/week/2026-11-08', 'S', TIMED)
    await openSheet(router, { kind: 'detail', id: 'o1' })
    const start = screen.getByTestId(testIds.itemStartTime) as HTMLInputElement
    composeTime(ime, start, '11')
    fireEvent.click(start)
    await tap(option('12:00'))
    expect(when('o1')).toBe('2026-11-10..2026-11-11 12:00-10:00')
    await comeBack(start)
    await wait(200)
    await frame()
    expect(ime.mark()).toBeNull()
    expect(start.value).toBe('12:00')
    await tap(heading())
    await settle()
    await wait(400)
    expect(when('o1')).toBe('2026-11-10..2026-11-11 12:00-10:00')
    expect(start.value).toBe('12:00')
    expect(ime.stuck()).toBe(false)
  })

  it('詳細の画面: 開始に 930 を変換の途中のまま、ほかの端末で開始が 8:00 に替わった後に、変換中の字を全部消す: 欄は空のままで、外を押すと開始も空にする（変換を決めてから打った字を消した時と同じ）', async () => {
    const ime = webkit()
    const { router } = await openTop('/week/2026-11-08', 'S', TIMED)
    await openSheet(router, { kind: 'detail', id: 'o1' })
    const start = screen.getByTestId(testIds.itemStartTime) as HTMLInputElement
    composeTime(ime, start, '930')
    act(() => void actions.updateItem('o1', { startTime: '08:00' }))
    await frame()
    act(() => void expect(ime.type(start, '')).toBe(true))
    await wait(20)
    await frame()
    expect(start.value).toBe('')
    await tap(heading())
    await settle()
    await wait(400)
    expect(when('o1')).toBe('2026-11-10..null null-null')
    expect(start.value).toBe('')
    expect(ime.stuck()).toBe(false)
  })

  it('Android・PC（OS の［戻る］）: 4日の予定の終了に変換の途中の 0 を打って離れても、今までどおりその場で決め（締め切り日は1日だけ前・欄は 24:00）、［×］もその場で閉じる', async () => {
    vi.spyOn(device, 'currentPopSource').mockReturnValue('os-back')
    const win = new FakeWindow('#/week/2026-11-08')
    const history = createAppHistory({ window: win, source: 'os-back', armOnLeaveFail: false, screenOf })
    const r = await renderAt('/week/2026-11-08', { width: 'S', history, data: TIMED as never })
    disposers.push(() => {
      r.router.dispose()
      history.dispose()
    })
    await openSheet(r.router, { kind: 'detail', id: 'm4' })
    const end = screen.getByTestId(testIds.itemEndTime) as HTMLInputElement
    act(() => end.focus())
    fireEvent.change(end, { target: { value: '' } })
    // Chromium が変換の終わりを送らなかった（印が残った）時も
    fireEvent.compositionStart(end)
    fireEvent.change(end, { target: { value: '0' } })
    await tap(heading())
    expect(when('m4')).toBe('2026-11-10..2026-11-12 09:00-24:00')
    expect(end.value).toBe('24:00')
    const spy = vi.spyOn(r.router, 'navigate')
    fireEvent.click(screen.getByTestId('modal-close'))
    expect(spy).toHaveBeenCalledWith(-1)
    expect(when('m4')).toBe('2026-11-10..2026-11-12 09:00-24:00')
  })
})

describe('WebKit の変換のまね: 詳細の画面のメモを変換の途中のまま離れる・閉じる時は、入力欄のまま変換の終わりを待ってから文章に戻す（iPhone・iPad）', () => {
  /** メモの入っている予定（11/11 の面談） */
  const MEMO = {
    ...DATA,
    items: {
      ...DATA.items,
      m: mkItem({ id: 'm', title: '面談', start: '2026-11-11', memo: '前のメモ', createdAt: T0 - 86400000 }),
    },
  }
  const memoField = () => screen.queryByTestId(testIds.itemMemo) as HTMLTextAreaElement | null
  const memoView = () => screen.queryByTestId(MEMO_VIEW_TEST_ID)
  const heading = () => document.querySelector('.modal h2') as HTMLElement
  /** 詳細の画面を開き、メモを押して（文章なら押して入力欄にして）めもを変換の途中まで打つ */
  async function composeMemo(ime: WebkitIme, id: 'a' | 'm') {
    const r = await openTop('/week/2026-11-08', 'S', MEMO)
    await openSheet(r.router, { kind: 'detail', id })
    if (id === 'm') {
      fireEvent.click(memoView()!)
      await frame()
    }
    const memo = memoField()!
    expect(document.activeElement === memo || id === 'a').toBe(true)
    expect(compose(ime, memo, 'めも')).toBe(true)
    return { ...r, memo }
  }

  it.each([
    ['空のメモ', '見出しを押す', 'a', 'heading'],
    ['空のメモ', '件名を押す', 'a', 'title'],
    ['空のメモ', 'キーボードの次の欄へのキーで離れる', 'a', 'blur'],
    ['入っているメモ', '見出しを押す', 'm', 'heading'],
  ] as const)(
    '%sに打ち、変換の途中のまま%s: 変換が終わるまで入力欄のまま、終わってから見えていた字で文章に戻し、その後も打てる',
    async (_, __, id, how) => {
      const ime = webkit()
      const { memo } = await composeMemo(ime, id)
      const typed = id === 'm' ? '前のメモめも' : 'めも'
      const title = screen.getByTestId(testIds.itemTitle) as HTMLTextAreaElement
      if (how === 'heading') await tap(heading())
      else if (how === 'title') {
        await tap(title)
        act(() => title.focus())
      } else act(() => memo.blur())
      // 変換が終わる前に入力欄を文章に替えると、WebKit の変換の印が消えた字を指したまま残り、どの欄にも打てなくなる
      expect(memoField()).toBe(memo)
      expect(getData().items[id].memo).toBe(typed)
      await settle()
      await wait(400)
      expect(ime.stuck()).toBe(false)
      expect(memoField()).toBeNull()
      expect(memoView()?.textContent).toBe(typed)
      expect(getData().items[id].memo).toBe(typed)
      expect(typeAndConfirm(ime, title, '確認')).toMatch(/確認$/)
      expect(ime.stuck()).toBe(false)
    },
  )

  it.each([
    ['［×］', 'close'],
    ['背景', 'backdrop'],
    ['端から払う', 'flick'],
  ] as const)('メモに打ち、変換の途中のまま%sで閉じる: 見えていた字で保存して閉じ、打てなくならない', async (_, how) => {
    const ime = webkit()
    const { history } = await composeMemo(ime, 'm')
    if (how === 'close') await tap(screen.getByTestId('modal-close'))
    else if (how === 'backdrop') await tap(document.querySelector('.modal-backdrop') as HTMLElement)
    else act(() => history.flick(1))
    await settle()
    await wait(400)
    expect(sheetOpen()).toBe(false)
    expect(getData().items.m.memo).toBe('前のメモめも')
    expect(ime.stuck()).toBe(false)
    await routineStillTakesText(ime)
  })

  it('メモに打ち、変換の途中のまま見出しを押す（WebKit がフォーカスをほかへ移した後にも決めた字を書く時も）: 書き終わるまで入力欄のまま、その後に文章に戻す', async () => {
    const ime = webkit({ writeAfterFocusMoved: true })
    const { memo } = await composeMemo(ime, 'a')
    const connectedAtWrite: boolean[] = []
    memo.addEventListener('input', () => connectedAtWrite.push(memo.isConnected))
    await tap(heading())
    await settle()
    await wait(400)
    expect(connectedAtWrite.length).toBeGreaterThan(0)
    expect(connectedAtWrite.every(Boolean)).toBe(true)
    expect(memoField()).toBeNull()
    expect(memoView()?.textContent).toBe('めも')
    expect(getData().items.a.memo).toBe('めも')
    expect(ime.stuck()).toBe(false)
  })

  it('メモに打ち、変換の途中のまま見出しを押して、変換が決まる前に人がメモを押して戻る: 入力欄のまま続けて打て、外を押すと打った字で文章に戻す', async () => {
    const ime = webkit({ lateMs: 150 })
    const { memo } = await composeMemo(ime, 'a')
    await tap(heading())
    await act(async () => {
      memo.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true }))
      memo.focus()
    })
    await wait(200)
    await frame()
    expect(memoField()).toBe(memo)
    expect(document.activeElement).toBe(memo)
    expect(typeAndConfirm(ime, memo, 'です')).toBe('めもです')
    await tap(heading())
    await settle()
    expect(memoView()?.textContent).toBe('めもです')
    expect(getData().items.a.memo).toBe('めもです')
    expect(ime.stuck()).toBe(false)
  })

  it('メモに打って候補を押して決めてから見出しを押す: 今までどおりすぐ文章に戻す（待たない）', async () => {
    const ime = webkit()
    const { memo } = await composeMemo(ime, 'a')
    act(() => void ime.confirm())
    await tap(heading())
    expect(memoField()).toBeNull()
    expect(memoView()?.textContent).toBe('めも')
    expect(getData().items.a.memo).toBe('めも')
    expect(memo.isConnected).toBe(false)
    expect(ime.stuck()).toBe(false)
  })

  it('Android・PC（OS の［戻る］）: メモに変換の途中の字を打ったまま見出しを押すと、今までどおりその場で文章に戻す', async () => {
    vi.spyOn(device, 'currentPopSource').mockReturnValue('os-back')
    const win = new FakeWindow('#/week/2026-11-08')
    const history = createAppHistory({ window: win, source: 'os-back', armOnLeaveFail: false, screenOf })
    const r = await renderAt('/week/2026-11-08', { width: 'S', history, data: MEMO as never })
    disposers.push(() => {
      r.router.dispose()
      history.dispose()
    })
    await openSheet(r.router, { kind: 'detail', id: 'a' })
    const memo = memoField()!
    act(() => memo.focus())
    fireEvent.compositionStart(memo)
    fireEvent.change(memo, { target: { value: 'めも' } })
    await tap(heading())
    expect(memoField()).toBeNull()
    expect(memoView()?.textContent).toBe('めも')
    expect(getData().items.a.memo).toBe('めも')
    fireEvent.compositionEnd(document.body)
  })
})

/** 押した後に今フォーカスのある欄 */
const activeId = () => {
  const el = document.activeElement
  return !el || el === document.body ? 'body' : (el.getAttribute('data-testid') ?? el.tagName)
}

/** iPhone で欄を押す（指を離した後の mousedown の時にその欄へフォーカスが移り、click） */
async function tapInto(el: HTMLElement) {
  await act(async () => {
    pointer(el, 'pointerdown', 120, 120, 75)
    touch(el, 'touchstart', 120, 120, true)
  })
  await wait(40)
  await act(async () => {
    pointer(el, 'pointerup', 120, 120, 75)
    touch(el, 'touchend', 120, 120, false)
    el.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true }))
    el.focus()
    el.dispatchEvent(new MouseEvent('mouseup', { bubbles: true, cancelable: true }))
    fireEvent.click(el)
  })
}

/** 今フォーカスのある欄に text を打って候補で決める（人がキーボードで打つ字は、フォーカスのある欄へ入る）。打った欄 */
function typeIntoFocused(ime: WebkitIme, text: string): string {
  const el = document.activeElement
  if (!(el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement)) return activeId()
  for (let i = 1; i <= text.length; i++) act(() => void ime.type(el, text.slice(0, i)))
  act(() => void ime.confirm())
  return activeId()
}
const enterOnFocused = () =>
  act(() => {
    const el = document.activeElement
    if (el) fireEvent.keyDown(el, { key: 'Enter', code: 'Enter', keyCode: 13 })
  })
/** リストの Task（件名|依頼者） */
const listedTasks = () =>
  Object.values(getData().items)
    .filter((i) => i.listed)
    .map((i) => `${i.title}|${i.requester}`)
    .sort()

/** Android・PC（OS の［戻る］）で path を描く */
async function openAndroidTop(path = '/week/2026-11-08', width: 'S' | 'L' | number = 'S', data: object = DATA) {
  vi.spyOn(device, 'currentPopSource').mockReturnValue('os-back')
  const win = new FakeWindow(`#${path}`)
  const history = createAppHistory({ window: win, source: 'os-back', armOnLeaveFail: false, screenOf })
  const r = await renderAt(path, { width, history, data: data as never })
  disposers.push(() => {
    r.router.dispose()
    history.dispose()
  })
  return r
}

describe('WebKit の変換のまね: 3つのリストの入力欄で変換の途中にほかの欄・物を押した時（入力欄は残る。iPhone・iPad）', () => {
  for (const late of [40, 250])
    for (const confirmFirst of [false, true])
      describe(`lateMs ${late}・${confirmFirst ? '変換を決めてから押す（Android・PC と同じ流れ）' : '変換の途中のまま押す'}`, () => {
        /** Task List の入力欄に かいぎ を打つ（変換を決めてからなら決める） */
        async function lead(ime: WebkitIme) {
          await openList('task')
          expect(compose(ime, field('task'), 'かいぎ')).toBe(true)
          if (confirmFirst) act(() => void ime.confirm())
        }

        it('［依頼者］を押す: 変換が終わった後も依頼者の欄にフォーカスがあり、打った名前は依頼者に入る（かいぎ・さとう の Task を足す）', async () => {
          const ime = webkit({ lateMs: late })
          await openTop()
          const before = listedTasks()
          await lead(ime)
          await tap(screen.getByTestId(listTestIds.taskChip('requester')), 30)
          await wait(late + 100)
          await frame()
          expect(activeId()).toBe(taskTestIds.chipRequesterInput)
          expect(typeIntoFocused(ime, 'さとう')).toBe(taskTestIds.chipRequesterInput)
          enterOnFocused()
          await settle()
          // 依頼者を Enter で決めると件名の入力欄へ戻る。そこで Enter（足す）
          expect(document.activeElement).toBe(field('task'))
          enterOnFocused()
          await settle()
          expect(listedTasks().filter((t) => !before.includes(t))).toEqual(['かいぎ|さとう'])
          expect(ime.stuck()).toBe(false)
        })

        it('行の件名を押す: 変換が終わった後もその行の直しにフォーカスがあり、打った字はその行の件名に入る（入力欄は かいぎ のまま）', async () => {
          const ime = webkit({ lateMs: late })
          await openTop()
          const before = listedTasks()
          await lead(ime)
          await tap(screen.getByTestId(listTestIds.rowTitle('task', 't1')), 30)
          await wait(late + 100)
          await frame()
          expect(activeId()).toBe(listTestIds.rowEdit('task', 't1'))
          typeIntoFocused(ime, 'なおし')
          enterOnFocused()
          await settle()
          expect(getData().items.t1.title).toBe('見積もりの返事なおし')
          expect(field('task').value).toBe('かいぎ')
          expect(listedTasks().filter((t) => !before.includes(t))).toEqual(['見積もりの返事なおし|さとう'])
          expect(ime.stuck()).toBe(false)
        })

        it('週の＋を押す: 変換が終わった後もすばやく足すが開いていて、その入力欄にフォーカスがある', async () => {
          const ime = webkit({ lateMs: late })
          await openTop()
          await lead(ime)
          await tap(screen.getByTestId(testIds.weekAdd('2026-11-10', 'work')), 30)
          await wait(late + 100)
          await frame()
          expect(activeId()).toBe(testIds.quickAddInput)
          expect(typeIntoFocused(ime, 'さんぽ')).toBe(testIds.quickAddInput)
          expect((screen.getByTestId(testIds.quickAddInput) as HTMLInputElement).value).toBe('さんぽ')
          expect(field('task').value).toBe('かいぎ')
          expect(ime.stuck()).toBe(false)
        })

        it('切り替えの列の［ルーチン］を押す: 変換が終わった後も Routine List の見出しにフォーカスがある（入力欄へ戻さない）', async () => {
          const ime = webkit({ lateMs: late })
          await openTop()
          await lead(ime)
          await tap(screen.getByTestId('top-jump-routine'), 30)
          await wait(late + 100)
          await frame()
          const active = document.activeElement as HTMLElement
          expect(active.tagName).toBe('H2')
          expect(active.closest('[data-list="routine"]')).not.toBeNull()
          expect(ime.stuck()).toBe(false)
        })

        it('L: Routine List の入力欄を押す: 変換が終わった後も Routine の入力欄にフォーカスがあり、打った字は Routine に入る', async () => {
          const ime = webkit({ lateMs: late })
          await openTop('/week/2026-11-08', 'L')
          expect(compose(ime, field('task'), 'かいぎ')).toBe(true)
          if (confirmFirst) act(() => void ime.confirm())
          await tapInto(field('routine'))
          await wait(late + 100)
          await frame()
          expect(document.activeElement).toBe(field('routine'))
          typeIntoFocused(ime, 'さんぽ')
          expect(field('routine').value).toBe('さんぽ')
          expect(field('task').value).toBe('かいぎ')
          expect(ime.stuck()).toBe(false)
        })

        it('L: 週の＋を押す: 変換が終わった後もすばやく足すが開いていて、その入力欄にフォーカスがある', async () => {
          const ime = webkit({ lateMs: late })
          await openTop('/week/2026-11-08', 'L')
          expect(compose(ime, field('task'), 'さんぽ')).toBe(true)
          if (confirmFirst) act(() => void ime.confirm())
          await tap(screen.getByTestId(testIds.weekAdd('2026-11-12', 'work')), 30)
          await wait(late + 100)
          await frame()
          expect(activeId()).toBe(testIds.quickAddInput)
          expect(field('task').value).toBe('さんぽ')
          expect(ime.stuck()).toBe(false)
        })
      })

  it('Routine の入力欄で変換の途中に見出しの［▾］で畳む: 変換が終わった後に、畳んだリストの入力欄へフォーカスを戻さない', async () => {
    const ime = webkit({ lateMs: 40 })
    await openTop()
    await openList('routine')
    expect(compose(ime, field('routine'), 'さんぽ')).toBe(true)
    await tap(screen.getByTestId(listTestIds.fold('routine')), 30)
    await settle()
    expect(screen.getByTestId(listTestIds.section('routine')).getAttribute('data-collapsed')).toBe('true')
    expect(document.activeElement).not.toBe(field('routine'))
    expect(ime.stuck()).toBe(false)
  })

  it('Task List の入力欄で変換の途中に外を押し、変換が決まる前に人が入力欄を押して戻る: 続けて打てる', async () => {
    const ime = webkit({ lateMs: 150 })
    await openTop()
    await openList('task')
    const task = field('task')
    expect(compose(ime, task, 'かいぎ')).toBe(true)
    await tap(document.body, 0)
    await act(async () => {
      task.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true }))
      task.focus()
    })
    await wait(300)
    await frame()
    // 欄の中で変換が決まった（キーボードはフォーカスのある欄で決める）後も、続けて打てる
    expect(document.activeElement).toBe(task)
    expect(task.value).toBe('かいぎ')
    act(() => void ime.type(task, 'の'))
    act(() => void ime.confirm())
    expect(task.value).toBe('かいぎの')
    expect(ime.stuck()).toBe(false)
  })

  it('Android・PC（OS の［戻る］）: 入力欄に変換の途中の字を打ったまま週の＋を押しても、今までどおり（WebKit の変換の決め方を真似ても、離れた後の待ちは無い）', async () => {
    const ime = webkit({ lateMs: 40 })
    await openAndroidTop()
    await openList('task')
    expect(compose(ime, field('task'), 'かいぎ')).toBe(true)
    await tap(screen.getByTestId(testIds.weekAdd('2026-11-10', 'work')), 30)
    expect(activeId()).toBe(testIds.quickAddInput)
    await wait(140)
    await frame()
    // c36306b と同じ（キーボードが戻したフォーカスをそのまま受け取る）
    expect(document.activeElement).toBe(field('task'))
    expect(screen.queryByTestId(testIds.quickAddInput)).toBeNull()
  })
})

describe('WebKit の変換のまね: 件名・メモ・依頼者で変換の途中にほかの欄を押した時（欄は残る。iPhone・iPad）', () => {
  const MEMO = {
    ...DATA,
    items: {
      ...DATA.items,
      m: mkItem({ id: 'm', title: '面談', start: '2026-11-11', memo: '前のメモ', createdAt: T0 - 86400000 }),
    },
  }
  const memoField = () => screen.queryByTestId(testIds.itemMemo) as HTMLTextAreaElement | null
  const heading = () => document.querySelector('.modal h2') as HTMLElement

  for (const late of [40, 250])
    for (const confirmFirst of [false, true])
      describe(`lateMs ${late}・${confirmFirst ? '変換を決めてから押す' : '変換の途中のまま押す'}`, () => {
        it.each([
          ['メモ', testIds.itemMemo, (id: string) => getData().items[id].memo],
          ['依頼者', testIds.itemRequester, (id: string) => getData().items[id].requester],
        ] as const)(
          '詳細の画面: 件名に かい を打って%sを押す: 変換が終わった後もその欄にフォーカスがあり、打った字はその欄に入る（件名は 資料づくりかい）',
          async (_, target, stored) => {
            const ime = webkit({ lateMs: late })
            const { router } = await openTop('/week/2026-11-08', 'S', MEMO)
            await openSheet(router, { kind: 'detail', id: 'a' })
            const title = screen.getByTestId(testIds.itemTitle) as HTMLTextAreaElement
            expect(compose(ime, title, 'かい')).toBe(true)
            if (confirmFirst) act(() => void ime.confirm())
            await tapInto(screen.getByTestId(target))
            await wait(late + 100)
            await frame()
            expect(activeId()).toBe(target)
            expect(typeIntoFocused(ime, 'めも')).toBe(target)
            await tap(heading())
            await settle()
            await wait(700)
            expect(getData().items.a.title).toBe('資料づくりかい')
            expect(stored('a')).toBe(target === testIds.itemRequester ? 'さとうめも' : 'めも')
            expect(ime.stuck()).toBe(false)
          },
        )

        it('詳細の画面（メモが入っている）: 件名に かい を打ってメモの文章を押す: 変換が終わった後もメモが入力欄のままフォーカスがある', async () => {
          const ime = webkit({ lateMs: late })
          const { router } = await openTop('/week/2026-11-08', 'S', MEMO)
          await openSheet(router, { kind: 'detail', id: 'm' })
          const title = screen.getByTestId(testIds.itemTitle) as HTMLTextAreaElement
          expect(compose(ime, title, 'かい')).toBe(true)
          if (confirmFirst) act(() => void ime.confirm())
          await tap(screen.getByTestId(MEMO_VIEW_TEST_ID), 30)
          await wait(late + 100)
          await frame()
          expect(memoField()).not.toBeNull()
          expect(document.activeElement).toBe(memoField())
          typeIntoFocused(ime, 'たす')
          await tap(heading())
          await settle()
          await wait(700)
          expect(getData().items.m.title).toBe('面談かい')
          expect(getData().items.m.memo).toBe('前のメモたす')
          expect(ime.stuck()).toBe(false)
        })

        it.each([
          ['件名に かいぎ を打ってメモを押す', testIds.itemTitle, testIds.itemMemo],
          ['メモに かいぎ を打って件名を押す', testIds.itemMemo, testIds.itemTitle],
          ['依頼者に かいぎ を打って件名を押す', testIds.itemRequester, testIds.itemTitle],
        ] as const)(
          '登録の画面: %s: 変換が終わった後も押した欄にフォーカスがあり、打った字はその欄に入る',
          async (_, from, to) => {
            const ime = webkit({ lateMs: late })
            await openTop()
            fireEvent.click(screen.getByTestId(testIds.calAdd))
            await frame()
            const first = screen.getByTestId(from) as HTMLTextAreaElement
            expect(compose(ime, first, 'かいぎ')).toBe(true)
            if (confirmFirst) act(() => void ime.confirm())
            await tapInto(screen.getByTestId(to))
            await wait(late + 100)
            await frame()
            expect(activeId()).toBe(to)
            typeIntoFocused(ime, 'めも')
            expect((screen.getByTestId(from) as HTMLTextAreaElement).value).toBe('かいぎ')
            expect((screen.getByTestId(to) as HTMLTextAreaElement).value).toBe('めも')
            expect(ime.stuck()).toBe(false)
          },
        )
      })

  it('Android・PC（OS の［戻る］）: 詳細の画面の件名に変換の途中の字を打ったままメモを押しても、今までどおり（離れた後の待ちは無い）', async () => {
    const ime = webkit({ lateMs: 40 })
    const r = await openAndroidTop('/week/2026-11-08', 'S', MEMO)
    await openSheet(r.router, { kind: 'detail', id: 'a' })
    const title = screen.getByTestId(testIds.itemTitle) as HTMLTextAreaElement
    expect(compose(ime, title, 'かい')).toBe(true)
    await tapInto(memoField()!)
    await wait(140)
    await frame()
    // c36306b と同じ（キーボードが戻したフォーカスをそのまま受け取る）
    expect(document.activeElement).toBe(title)
  })
})

describe('WebKit の変換のまね: 詳細の画面のメモを変換の途中のまま、見出しの「メモ」の字を押す（iPhone・iPad）', () => {
  const MEMO = {
    ...DATA,
    items: {
      ...DATA.items,
      m: mkItem({ id: 'm', title: '面談', start: '2026-11-11', memo: '前のメモ', createdAt: T0 - 86400000 }),
    },
  }
  const memoField = () => screen.queryByTestId(testIds.itemMemo) as HTMLTextAreaElement | null
  /**
   * ラベルを押した時のブラウザの動き: WebKit（HTMLLabelElement の defaultEventHandler）は click の後に欄へ click を送ってから
   * フォーカスする。Chromium は click の中で欄へフォーカスする
   */
  function labelActivates(order: 'webkit' | 'chromium') {
    const onClick = (e: MouseEvent) => {
      const t = e.target
      if (!(t instanceof HTMLLabelElement) || !(t.control instanceof HTMLElement)) return
      if (order === 'webkit') t.control.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }))
      t.control.focus()
    }
    document.addEventListener('click', onClick)
    disposers.push(() => document.removeEventListener('click', onClick))
  }

  it.each(['webkit', 'chromium'] as const)(
    'ラベルを押すとメモへフォーカスが戻る（%s の順）: 人が戻ったとみて、入力欄のまま続けて打て、打てなくならない',
    async (order) => {
      const ime = webkit()
      const r = await openTop('/week/2026-11-08', 'S', MEMO)
      await openSheet(r.router, { kind: 'detail', id: 'm' })
      fireEvent.click(screen.getByTestId(MEMO_VIEW_TEST_ID))
      await frame()
      const memo = memoField()!
      expect(compose(ime, memo, 'めも')).toBe(true)
      labelActivates(order)
      await tap(document.querySelector(`label[for="${memo.id}"]`) as HTMLElement)
      await wait(5)
      expect(memo.isConnected).toBe(true)
      await settle()
      await wait(400)
      expect(ime.stuck()).toBe(false)
      // メモは入力欄のまま、欄の中で変換が決まり（キーボードはフォーカスのある欄で決める）、続けて打てる
      expect(memoField()).toBe(memo)
      expect(document.activeElement).toBe(memo)
      expect(memo.value).toBe('前のメモめも')
      act(() => void ime.type(memo, 'を'))
      act(() => void ime.confirm())
      expect(memo.value).toBe('前のメモめもを')
      const title = screen.getByTestId(testIds.itemTitle) as HTMLTextAreaElement
      expect(typeAndConfirm(ime, title, '確認')).toBe('面談確認')
    },
  )
})

describe('WebKit の変換のまね: 詳細の画面の件名・メモを変換の途中のまま裏に回り、ほかの端末で同じ欄が替わった時（iPhone・iPad）', () => {
  const MEMO = {
    ...DATA,
    items: {
      ...DATA.items,
      m: mkItem({ id: 'm', title: '面談', start: '2026-11-11', memo: '前のメモ', createdAt: T0 - 86400000 }),
    },
  }
  const memoField = () => screen.queryByTestId(testIds.itemMemo) as HTMLTextAreaElement | null
  const heading = () => document.querySelector('.modal h2') as HTMLElement

  it.each([
    ['メモ', 'memo', { memo: 'PCで直したメモ' }, 'PCで直したメモ'],
    ['件名', 'title', { title: 'PCで直した件名' }, 'PCで直した件名'],
  ] as const)(
    '%s: 変換が終わるまで欄の字を書き替えず（打てなくならない）、欄の中で変換を決めた後にほかの端末の字にする（変換を決めてから裏に回った時と同じ）',
    async (_, which, patch, external) => {
      const ime = webkit()
      const r = await openTop('/week/2026-11-08', 'S', MEMO)
      await openSheet(r.router, { kind: 'detail', id: 'm' })
      let el: HTMLTextAreaElement
      if (which === 'memo') {
        fireEvent.click(screen.getByTestId(MEMO_VIEW_TEST_ID))
        await frame()
        el = memoField()!
      } else el = screen.getByTestId(testIds.itemTitle) as HTMLTextAreaElement
      expect(compose(ime, el, 'めも')).toBe(true)
      act(() => flushAllDrafts())
      await wait(400)
      act(() => void actions.updateItem('m', patch))
      await frame()
      expect(ime.stuck()).toBe(false)
      expect(el.value).toBe(which === 'memo' ? '前のメモめも' : '面談めも')
      act(() => void ime.confirm())
      await wait(20)
      await frame()
      expect(el.value).toBe(external)
      await wait(800)
      expect(getData().items.m[which]).toBe(external)
      await tap(heading())
      await settle()
      await wait(800)
      expect(getData().items.m[which]).toBe(external)
      expect(ime.stuck()).toBe(false)
    },
  )

  it('メモに変換の途中のまま見出しを押して離れ、メモを押して戻って（変換を使わずに）貼った字も、止まってから自動で保存する', async () => {
    const ime = webkit()
    const r = await openTop('/week/2026-11-08', 'S', MEMO)
    await openSheet(r.router, { kind: 'detail', id: 'm' })
    fireEvent.click(screen.getByTestId(MEMO_VIEW_TEST_ID))
    await frame()
    expect(compose(ime, memoField()!, 'めも')).toBe(true)
    await tap(heading())
    await settle()
    await wait(400)
    expect(getData().items.m.memo).toBe('前のメモめも')
    fireEvent.click(screen.getByTestId(MEMO_VIEW_TEST_ID))
    await frame()
    const memo = memoField()!
    fireEvent.change(memo, { target: { value: '前のメモめも https://example.com' } })
    await wait(1700)
    expect(getData().items.m.memo).toBe('前のメモめも https://example.com')
    expect(ime.stuck()).toBe(false)
  })

  it('Android・PC（OS の［戻る］）: 変換の途中の字を打ったまま裏に回ってほかの端末でメモが替わると、今までどおりすぐ欄の字を替える', async () => {
    const r = await openAndroidTop('/week/2026-11-08', 'S', MEMO)
    await openSheet(r.router, { kind: 'detail', id: 'm' })
    fireEvent.click(screen.getByTestId(MEMO_VIEW_TEST_ID))
    await frame()
    const memo = memoField()!
    fireEvent.compositionStart(memo)
    fireEvent.change(memo, { target: { value: '前のメモめも' } })
    act(() => flushAllDrafts())
    act(() => void actions.updateItem('m', { memo: 'PCで直したメモ' }))
    await frame()
    expect(memo.value).toBe('PCで直したメモ')
    fireEvent.compositionEnd(memo)
  })
})

describe('WebKit の変換のまね: すばやく足すを変換の途中のまま、ツールバーの元に戻す・やり直すでほかの週・日・モードへ移る（iPhone・iPad）', () => {
  const DRAFT_17 = 'diary-studio:draft:quick:2026-11-17:work'
  const quick = () => screen.queryByTestId(testIds.quickAddInput) as HTMLInputElement | null

  it.each([
    [40, 'S'],
    [250, 'S'],
    [40, 'L'],
  ] as const)(
    '週（lateMs %i・%s）: 11/12 の予定を済みにして次の週の 11/17 の＋で かいぎ を打ち、［元に戻す］: 済みを戻して 11/08 の週へ移り、すばやく足すは足さずに閉じて書きかけに残り、打てなくならない',
    async (late, width) => {
      const ime = webkit({ lateMs: late })
      await openTop('/week/2026-11-08', width)
      fireEvent.click(screen.getByTestId(testIds.done('a')))
      fireEvent.click(screen.getByTestId(testIds.calNext))
      await frame()
      fireEvent.click(screen.getByTestId(testIds.weekAdd('2026-11-17', 'work')))
      const q = quick()!
      expect(compose(ime, q, 'かいぎ')).toBe(true)
      await tap(screen.getByTestId(testIds.calUndo))
      await settle()
      await wait(400)
      expect(getData().items.a.done).toBe(false)
      expect(screen.queryByTestId(testIds.weekCol('2026-11-12'))).not.toBeNull()
      expect(q.isConnected).toBe(false)
      expect(titles()).not.toContain('かいぎ')
      expect(localStorage.getItem(DRAFT_17)).toContain('かいぎ')
      expect(ime.stuck()).toBe(false)
      if (width === 'S') await routineStillTakesText(ime)
      else expect(typeAndConfirm(ime, field('routine'), '散歩')).toBe('散歩')
    },
  )

  it('週（lateMs 250）: ［元に戻す］の後、変換が終わって移る前に外を押して（押したまま移っても）、すばやく足すの字は足さない（すぐ移った時と同じ）', async () => {
    const ime = webkit({ lateMs: 250 })
    await openTop()
    fireEvent.click(screen.getByTestId(testIds.done('a')))
    fireEvent.click(screen.getByTestId(testIds.calNext))
    await frame()
    fireEvent.click(screen.getByTestId(testIds.weekAdd('2026-11-17', 'work')))
    const q = quick()!
    expect(compose(ime, q, 'かいぎ')).toBe(true)
    await tap(screen.getByTestId(testIds.calUndo))
    expect(q.isConnected).toBe(true)
    const header = document.querySelector('.app-header') as HTMLElement
    await act(async () => {
      pointer(header, 'pointerdown', 120, 40, 76)
      touch(header, 'touchstart', 120, 40, true)
    })
    await settle()
    await wait(300)
    expect(q.isConnected).toBe(false)
    await act(async () => {
      pointer(header, 'pointerup', 120, 40, 76)
      touch(header, 'touchend', 120, 40, false)
    })
    await wait(400)
    expect(titles()).not.toContain('かいぎ')
    expect(localStorage.getItem(DRAFT_17)).toContain('かいぎ')
    expect(ime.stuck()).toBe(false)
  })

  it('週: ［やり直す］でほかの週へ移る時も、変換が終わってから移り、打てなくならない', async () => {
    const ime = webkit({ lateMs: 40 })
    await openTop()
    fireEvent.click(screen.getByTestId(testIds.done('a')))
    fireEvent.click(screen.getByTestId(testIds.calUndo))
    await frame()
    expect(getData().items.a.done).toBe(false)
    fireEvent.click(screen.getByTestId(testIds.calNext))
    await frame()
    fireEvent.click(screen.getByTestId(testIds.weekAdd('2026-11-17', 'work')))
    const q = quick()!
    expect(compose(ime, q, 'かいぎ')).toBe(true)
    await tap(screen.getByTestId(testIds.calRedo))
    await settle()
    await wait(400)
    expect(getData().items.a.done).toBe(true)
    expect(screen.queryByTestId(testIds.weekCol('2026-11-12'))).not.toBeNull()
    expect(q.isConnected).toBe(false)
    expect(ime.stuck()).toBe(false)
    await routineStillTakesText(ime)
  })

  it.each([40, 250])(
    '日（lateMs %i）: 週で済みにしてから日へ替え、日のすばやく足すで かいぎ を打って［元に戻す］: 週へ戻り、打てなくならない',
    async (late) => {
      const ime = webkit({ lateMs: late })
      const { router } = await openTop()
      fireEvent.click(screen.getByTestId(testIds.done('a')))
      fireEvent.click(screen.getByTestId(testIds.calMode('day')))
      await frame()
      fireEvent.click(screen.getByTestId(testIds.dayAdd('work')))
      const q = quick()!
      expect(compose(ime, q, 'かいぎ')).toBe(true)
      await tap(screen.getByTestId(testIds.calUndo))
      await settle()
      await wait(400)
      expect(getData().items.a.done).toBe(false)
      expect(router.state.location.pathname).toMatch(/^\/week\//)
      expect(q.isConnected).toBe(false)
      expect(titles()).not.toContain('かいぎ')
      expect(ime.stuck()).toBe(false)
      await routineStillTakesText(ime)
    },
  )

  it('週: 変換を決めてから［元に戻す］: 今までどおりすぐ移り、足さずに閉じて書きかけに残る', async () => {
    const ime = webkit({ lateMs: 40 })
    await openTop()
    fireEvent.click(screen.getByTestId(testIds.done('a')))
    fireEvent.click(screen.getByTestId(testIds.calNext))
    await frame()
    fireEvent.click(screen.getByTestId(testIds.weekAdd('2026-11-17', 'work')))
    const q = quick()!
    expect(typeAndConfirm(ime, q, 'かいぎ')).toBe('かいぎ')
    await tap(screen.getByTestId(testIds.calUndo))
    expect(q.isConnected).toBe(false)
    await settle()
    expect(titles()).not.toContain('かいぎ')
    expect(localStorage.getItem(DRAFT_17)).toContain('かいぎ')
  })

  it('Android・PC（OS の［戻る］）: 変換の途中の字を打ったまま［元に戻す］でほかの週へ移ると、今までどおりその場で移って閉じる', async () => {
    await openAndroidTop()
    fireEvent.click(screen.getByTestId(testIds.done('a')))
    fireEvent.click(screen.getByTestId(testIds.calNext))
    await frame()
    fireEvent.click(screen.getByTestId(testIds.weekAdd('2026-11-17', 'work')))
    const q = quick()!
    fireEvent.compositionStart(q)
    fireEvent.change(q, { target: { value: 'かいぎ' } })
    await tap(screen.getByTestId(testIds.calUndo))
    expect(q.isConnected).toBe(false)
    expect(getData().items.a.done).toBe(false)
    await settle()
    expect(titles()).not.toContain('かいぎ')
    expect(localStorage.getItem(DRAFT_17)).toContain('かいぎ')
    fireEvent.compositionEnd(document.body)
  })
})

describe('WebKit の変換のまね: リストの欄を変換の途中のまま、ヘッダーの［MIM］・設定を押す（トップの画面の欄が消える。iPhone・iPad）', () => {
  it.each([40, 250])(
    'S（lateMs %i）: Task List の入力欄に打ったまま［MIM］: 変換が終わってから MIM を開き、打てなくならない',
    async (late) => {
      const ime = webkit({ lateMs: late })
      const { router } = await openTop()
      await openList('task')
      expect(compose(ime, field('task'), 'かいぎ')).toBe(true)
      await tap(screen.getByTestId('open-mim'), 30)
      await settle()
      await wait(late + 100)
      expect(router.state.location.pathname).toBe('/mim')
      expect(ime.stuck()).toBe(false)
      await tap(screen.getByTestId('open-mim'), 30)
      await settle()
      await routineStillTakesText(ime)
    },
  )

  it.each([40, 250])(
    'L（lateMs %i）: Routine List の入力欄に打ったまま設定の歯車: 変換が終わってから設定を開き、打てなくならない',
    async (late) => {
      await import('../appSettings/AppSettingsPage')
      const ime = webkit({ lateMs: late })
      const { router } = await openTop('/week/2026-11-08', 'L')
      expect(compose(ime, field('routine'), 'さんぽ')).toBe(true)
      await tap(screen.getByTestId('open-settings'), 30)
      await settle()
      await wait(late + 100)
      expect(router.state.location.pathname).toBe('/settings')
      expect(ime.stuck()).toBe(false)
    },
  )

  it('S: Task List の行の件名をその場で直したまま設定の歯車: 変換が終わってから設定を開き、見えていた字で保存して、打てなくならない', async () => {
    await import('../appSettings/AppSettingsPage')
    const ime = webkit({ lateMs: 40 })
    const { router } = await openTop()
    await openList('task')
    fireEvent.click(screen.getByTestId(listTestIds.rowTitle('task', 't1')))
    const edit = screen.getByTestId(listTestIds.rowEdit('task', 't1')) as HTMLInputElement
    expect(compose(ime, edit, 'へんしん')).toBe(true)
    await tap(screen.getByTestId('open-settings'), 30)
    await settle()
    await wait(200)
    expect(router.state.location.pathname).toBe('/settings')
    expect(getData().items.t1.title).toBe('見積もりの返事へんしん')
    expect(ime.stuck()).toBe(false)
  })

  it('Android・PC（OS の［戻る］）: 入力欄に変換の途中の字を打ったまま［MIM］を押すと、今までどおりその場で開く', async () => {
    const { router } = await openAndroidTop()
    await openList('task')
    const task = field('task')
    act(() => task.focus())
    fireEvent.compositionStart(task)
    fireEvent.change(task, { target: { value: 'かいぎ' } })
    await tap(screen.getByTestId('open-mim'), 30)
    expect(router.state.location.pathname).toBe('/mim')
    fireEvent.compositionEnd(document.body)
  })
})

describe('WebKit の変換のまね: Routine List の［詳しく］の名前で変換の途中に、閉じないボタン（種類）を押す（iPhone・iPad）', () => {
  it.each([40, 250])(
    'lateMs %i: 変換が終わった後に、名前の欄へフォーカスを戻さない（キーボードを開き直さない）。名前は見えていた字で保存する',
    async (late) => {
      const ime = webkit({ lateMs: late })
      const { router } = await openTop()
      await openSheet(router, { kind: 'routine', id: 'r1' })
      const title = screen.getByTestId(routinePanelTestIds.title) as HTMLInputElement
      expect(compose(ime, title, 'さんぽ')).toBe(true)
      await tap(screen.getByTestId(routinePanelTestIds.cycle('weekly')), 30)
      await wait(late + 100)
      await frame()
      expect(ime.refocused()).toBe(1)
      expect(document.activeElement).not.toBe(title)
      expect(title.value).toBe('朝の体操さんぽ')
      await wait(700)
      expect(getData().routines.r1.title).toBe('朝の体操さんぽ')
      expect(ime.stuck()).toBe(false)
    },
  )
})

/**
 * 向きを変える（画面の幅を替える）物を置く（openTop の前に呼ぶ）: renderAt の matchMedia（setTestMedia。change を送らない）を包み、
 * 返す関数で幅を px にして、答えの替わった問い合わせへ change を送る（iPhone を横向きにした時の resize・matchMedia の change）
 */
function rotatable(): (px: number) => void {
  let base = window.matchMedia
  const queries: { query: string; last: boolean; fns: Set<EventListener> }[] = []
  const wrapped = ((query: string) => {
    const q = { query, last: base(query).matches, fns: new Set<EventListener>() }
    queries.push(q)
    return {
      get matches() {
        return base(query).matches
      },
      media: query,
      onchange: null,
      addEventListener: (_: string, fn: EventListener) => q.fns.add(fn),
      removeEventListener: (_: string, fn: EventListener) => q.fns.delete(fn),
      addListener: (fn: EventListener) => q.fns.add(fn),
      removeListener: (fn: EventListener) => q.fns.delete(fn),
      dispatchEvent: () => false,
    } as unknown as MediaQueryList
  }) as typeof window.matchMedia
  Object.defineProperty(window, 'matchMedia', {
    configurable: true,
    get: () => wrapped,
    set: (fn: typeof window.matchMedia) => {
      base = fn
    },
  })
  disposers.push(() => Object.defineProperty(window, 'matchMedia', { configurable: true, writable: true, value: base }))
  return (px: number) => {
    setTestMedia({ width: px, pointer: 'coarse' })
    for (const q of queries) {
      const now = base(q.query).matches
      if (now === q.last) continue
      q.last = now
      for (const fn of [...q.fns]) fn({ matches: now, media: q.query } as unknown as Event)
    }
  }
}

describe('WebKit の変換のまね: すばやく足すを変換の途中のまま向きを変えて幅の区分が替わる（iPhone・iPad）', () => {
  const quick = () => screen.queryByTestId(testIds.quickAddInput) as HTMLInputElement | null
  const width = () => screen.getByTestId('top-page').getAttribute('data-width')
  const count = (title: string) => titles().filter((t) => t === title).length
  /**
   * 向きを変えられる画面を開く（ページのフォーカスは窓に残る: 欄から外しても document.hasFocus は true。jsdom は欄の blur の後に
   * false を返すので、ここで決める）
   */
  async function openRotatable(path: string, android = false, px = 412) {
    const rotate = rotatable()
    if (android) await openAndroidTop(path, px)
    else await openTop(path, px)
    vi.spyOn(document, 'hasFocus').mockReturnValue(true)
    return rotate
  }

  for (const [from, to] of [
    [412, 700],
    [700, 412],
  ] as const)
    for (const late of [40, 250])
      for (const confirmFirst of [false, true])
        it(`日 ${from}→${to} px（S・M のデイリーは同じ物を並べ直すだけで、すばやく足すは作り直さない。lateMs ${late}${confirmFirst ? '・変換を決めてから' : ''}）: 待たず外さずに並べ直し、同じ入力欄にフォーカスが残って続けて打てる。決めて Enter で かいぎを を1回だけ足す（変換を決めてから向きを変えた時と同じ）`, async () => {
          const ime = webkit({ lateMs: late })
          const rotate = await openRotatable('/day/2026-11-10', false, from)
          fireEvent.click(screen.getByTestId(testIds.dayAdd('work')))
          const q = quick()!
          if (confirmFirst) expect(typeAndConfirm(ime, q, 'かいぎ')).toBe('かいぎ')
          else expect(compose(ime, q, 'かいぎ')).toBe(true)
          act(() => rotate(to))
          expect(width()).toBe(to === 700 ? 'M' : 'S')
          await settle()
          await wait(late + 300)
          expect(count('かいぎ'), '向きを変えただけでは足さない').toBe(0)
          expect(quick()).toBe(q)
          expect(document.activeElement).toBe(q)
          expect(ime.refocused()).toBe(0)
          expect(ime.stuck()).toBe(false)
          // 続けて打つ（変換の途中なら同じ変換の続き）
          act(() => void ime.type(q, confirmFirst ? 'を' : 'かいぎを'))
          act(() => void ime.confirm())
          expect(q.value).toBe('かいぎを')
          fireEvent.keyDown(q, { key: 'Enter' })
          expect(count('かいぎを')).toBe(1)
          expect(count('かいぎ')).toBe(0)
          expect(ime.stuck()).toBe(false)
        })

  for (const late of [40, 250])
    for (const confirmFirst of [false, true])
      it(`週 S→M（412→700 px。ウィークリーは S の縦と M の横を替えるので、すばやく足すは並べ直しで消える。lateMs ${late}${confirmFirst ? '・変換を決めてから' : ''}）: 足さず、書きかけに残り、打てなくならない`, async () => {
        const ime = webkit({ lateMs: late })
        const rotate = await openRotatable('/week/2026-11-08')
        fireEvent.click(screen.getByTestId(testIds.weekAdd('2026-11-12', 'work')))
        const q = quick()!
        if (confirmFirst) expect(typeAndConfirm(ime, q, 'かいぎ')).toBe('かいぎ')
        else expect(compose(ime, q, 'かいぎ')).toBe(true)
        act(() => rotate(700))
        await settle()
        await wait(late + 300)
        expect(width()).toBe('M')
        expect(count('かいぎ'), '向きを変えただけでは足さない').toBe(0)
        expect(localStorage.getItem('diary-studio:draft:quick:2026-11-12:work')).toContain('かいぎ')
        expect(ime.stuck()).toBe(false)
        await routineStillTakesText(ime)
      })

  it('週 S→M（lateMs 250）: 変換が終わるのを待っている間に端から払うと、払った時と同じく足さずに閉じて打った字も捨て、打てなくならない', async () => {
    const ime = webkit({ lateMs: 250 })
    const rotate = rotatable()
    const { history } = await openTop('/week/2026-11-08', 412)
    vi.spyOn(document, 'hasFocus').mockReturnValue(true)
    fireEvent.click(screen.getByTestId(testIds.weekAdd('2026-11-12', 'work')))
    const q = quick()!
    expect(compose(ime, q, 'かいぎ')).toBe(true)
    act(() => rotate(700))
    await wait(20)
    // 変換が終わるまで並べ直さない（まだ S の週の中にある）
    expect(q.isConnected).toBe(true)
    expect(width()).toBe('S')
    act(() => history.flick(1))
    await settle()
    await wait(400)
    expect(width()).toBe('M')
    expect(quick()).toBeNull()
    expect(count('かいぎ')).toBe(0)
    expect(localStorage.getItem('diary-studio:draft:quick:2026-11-12:work')).toBeNull()
    expect(ime.stuck()).toBe(false)
    await routineStillTakesText(ime)
  })

  it.each([40, 250])(
    '日（lateMs %i）: 画面を替える前に外した（leaveAfterCompositionEnd）のに、替えた後もすばやく足すが残った時は、足さず閉じずに開いたまま。［足す］を押すとその場で かいぎ を1回だけ足す',
    async (late) => {
      const ime = webkit({ lateMs: late })
      await openRotatable('/day/2026-11-10')
      fireEvent.click(screen.getByTestId(testIds.dayAdd('work')))
      const q = quick()!
      expect(compose(ime, q, 'かいぎ')).toBe(true)
      let ran = 0
      act(() => {
        expect(leaveAfterCompositionEnd(() => ran++)).toBe(true)
      })
      expect(document.activeElement).not.toBe(q)
      await settle()
      await wait(late + 300)
      expect(ran).toBe(1)
      expect(count('かいぎ'), '外しただけでは足さない').toBe(0)
      expect(quick()).toBe(q)
      expect(q.value).toBe('かいぎ')
      expect(ime.stuck()).toBe(false)
      await tap(screen.getByTestId(testIds.quickAddButton))
      expect(count('かいぎ')).toBe(1)
      await wait(300)
      expect(count('かいぎ')).toBe(1)
      expect(ime.stuck()).toBe(false)
    },
  )

  it('日（lateMs 250）: 画面を替える前に外した後もすばやく足すが残った時、入力欄を押して続けて打つと、その欄に入り Enter で足せる', async () => {
    const ime = webkit({ lateMs: 250 })
    await openRotatable('/day/2026-11-10')
    fireEvent.click(screen.getByTestId(testIds.dayAdd('work')))
    const q = quick()!
    expect(compose(ime, q, 'かいぎ')).toBe(true)
    act(() => void leaveAfterCompositionEnd(() => {}))
    await settle()
    await wait(550)
    expect(count('かいぎ')).toBe(0)
    await tap(q)
    act(() => q.focus())
    expect(compose(ime, q, 'を')).toBe(true)
    act(() => void ime.confirm())
    fireEvent.keyDown(q, { key: 'Enter' })
    expect(count('かいぎを')).toBe(1)
    expect(count('かいぎ')).toBe(0)
    expect(ime.stuck()).toBe(false)
  })

  for (const late of [40, 250])
    for (const confirmFirst of [false, true])
      it(`週 S→L（412→1400 px。すばやく足すは並べ直しで消える。lateMs ${late}${confirmFirst ? '・変換を決めてから' : ''}）: 足さず、書きかけに残り、打てなくならない`, async () => {
        const ime = webkit({ lateMs: late })
        const rotate = await openRotatable('/week/2026-11-08')
        fireEvent.click(screen.getByTestId(testIds.weekAdd('2026-11-12', 'work')))
        const q = quick()!
        if (confirmFirst) expect(typeAndConfirm(ime, q, 'かいぎ')).toBe('かいぎ')
        else expect(compose(ime, q, 'かいぎ')).toBe(true)
        act(() => rotate(1400))
        await settle()
        await wait(late + 300)
        expect(width()).toBe('L')
        expect(count('かいぎ'), '向きを変えただけでは足さない').toBe(0)
        expect(localStorage.getItem('diary-studio:draft:quick:2026-11-12:work')).toContain('かいぎ')
        expect(ime.stuck()).toBe(false)
        expect(typeAndConfirm(ime, field('routine'), '散歩')).toBe('散歩')
      })

  it('Android・PC（OS の［戻る］）: すばやく足すに変換の途中の字を打ったまま幅の区分が替わると、今までどおりその場で替わり、足さない', async () => {
    const rotate = await openRotatable('/day/2026-11-10', true)
    fireEvent.click(screen.getByTestId(testIds.dayAdd('work')))
    const q = quick()!
    act(() => q.focus())
    fireEvent.compositionStart(q)
    fireEvent.change(q, { target: { value: 'かいぎ' } })
    act(() => rotate(700))
    expect(width()).toBe('M')
    expect(document.activeElement).toBe(q)
    await settle()
    await wait(300)
    expect(count('かいぎ')).toBe(0)
    expect(quick()).toBe(q)
    fireEvent.compositionEnd(q)
  })
})

describe('WebKit の変換のまね: ［詳しく］の欄を変換の途中のまま、欄を包む見出し（<label>）の字を押す（iPhone・iPad）', () => {
  /**
   * ラベルの中の字（<span>）を押した時のブラウザの動き: click の後にラベルの欄へフォーカスする（欄への click は jsdom も送る。欄の中を
   * 押した click では何もしない）
   */
  function labelActivates() {
    const onClick = (e: MouseEvent) => {
      const label = e.target instanceof Element ? e.target.closest('label') : null
      const control = label?.control
      if (!(control instanceof HTMLElement) || (e.target instanceof Node && control.contains(e.target))) return
      control.focus()
    }
    document.addEventListener('click', onClick)
    disposers.push(() => document.removeEventListener('click', onClick))
  }

  it.each([
    [40, 'routine'],
    [250, 'routine'],
    [40, 'favorite'],
  ] as const)(
    'lateMs %i・%s: 人が欄へ戻ったとみて、欄から外し直さない（キーボードを開き直さない）。続けて打った字はその欄に入る',
    async (late, kind) => {
      const ime = webkit({ lateMs: late })
      const { router } = await openTop()
      await openSheet(router, kind === 'routine' ? { kind: 'routine', id: 'r1' } : { kind: 'favorite', id: 'f1' })
      const el = screen.getByTestId(kind === 'routine' ? routinePanelTestIds.title : favoritePanelTestIds.text) as
        | HTMLInputElement
        | HTMLTextAreaElement
      expect(compose(ime, el, 'さんぽ')).toBe(true)
      labelActivates()
      let blurs = 0
      el.addEventListener('blur', () => blurs++)
      await tap(el.closest('label')!.querySelector('span') as HTMLElement)
      await wait(late + 100)
      await frame()
      // ラベルを押した時の1回だけ（mousedown で外れる）。WebKit が変換を決める時に戻すフォーカスは無い（人が戻した）
      expect(blurs).toBe(1)
      expect(ime.refocused()).toBe(0)
      expect(document.activeElement).toBe(el)
      act(() => void ime.type(el, 'を'))
      act(() => void ime.confirm())
      expect(el.value).toMatch(/さんぽを$/)
      expect(ime.stuck()).toBe(false)
    },
  )
})

describe('WebKit の変換のまね: 小さな画面の欄を変換の途中のまま向きを変える（小さな画面は並べ直しても欄を作り直さないので、外さずに並べ直す。iPhone・iPad）', () => {
  /** 小さな画面の欄（開き方・欄・保存される物・前の字） */
  interface SheetField {
    name: string
    testId: string
    sheet?: object
    stored?: () => string
    before: string
  }
  const FIELDS: SheetField[] = [
    { name: '登録の画面の件名', testId: testIds.itemTitle, before: '' },
    {
      name: '詳細の画面の件名',
      testId: testIds.itemTitle,
      sheet: { kind: 'detail', id: 'a' },
      stored: () => getData().items.a.title,
      before: '資料づくり',
    },
    {
      name: '詳細の画面のメモ',
      testId: testIds.itemMemo,
      sheet: { kind: 'detail', id: 'a' },
      stored: () => getData().items.a.memo,
      before: '',
    },
    {
      name: '詳細の画面の依頼者',
      testId: testIds.itemRequester,
      sheet: { kind: 'detail', id: 'a' },
      stored: () => getData().items.a.requester,
      before: 'さとう',
    },
    {
      name: 'Task List の［詳しく］の件名',
      testId: testIds.itemTitle,
      sheet: { kind: 'detail', id: 't1', from: 'task' },
      stored: () => getData().items.t1.title,
      before: '見積もりの返事',
    },
    {
      name: 'Routine List の［詳しく］の名前',
      testId: routinePanelTestIds.title,
      sheet: { kind: 'routine', id: 'r1' },
      stored: () => getData().routines.r1.title,
      before: '朝の体操',
    },
    {
      name: 'Favorite List の［詳しく］の中身',
      testId: favoritePanelTestIds.text,
      sheet: { kind: 'favorite', id: 'f1' },
      stored: () => getData().favorites.f1.text,
      before: '積んでいる本を読む',
    },
  ]
  const PX = { S: 412, M: 700, L: 1400 } as const
  const TURNS = [
    ['S', 'M'],
    ['M', 'S'],
    ['S', 'L'],
    ['L', 'S'],
    ['M', 'L'],
    ['L', 'M'],
  ] as const
  const width = () => screen.getByTestId('top-page').getAttribute('data-width')

  /** 向きを変えられる画面を from の幅で開き、小さな画面を開いてその欄を返す */
  async function openField(f: SheetField, from: keyof typeof PX) {
    const rotate = rotatable()
    const r = await openTop('/week/2026-11-08', PX[from])
    vi.spyOn(document, 'hasFocus').mockReturnValue(true)
    if (f.sheet) await openSheet(r.router, f.sheet)
    else {
      fireEvent.click(screen.getByTestId(testIds.calAdd))
      await frame()
    }
    return { ...r, rotate, el: screen.getByTestId(f.testId) as HTMLInputElement | HTMLTextAreaElement }
  }

  for (const f of FIELDS)
    for (const [from, to] of TURNS)
      it(`${f.name}（${from}→${to}）: 同じ欄のままフォーカスが残り、変換が続く（並べ直しで欄を作り直していたら、打てなくなる）。続けて打って決めた字が欄に入る`, async () => {
        const ime = webkit({ lateMs: 40 })
        const { rotate, el } = await openField(f, from)
        expect(compose(ime, el, 'かいぎ')).toBe(true)
        act(() => rotate(PX[to]))
        // 待たずに並べ直す
        expect(width()).toBe(to)
        await settle()
        await wait(300)
        expect(screen.getByTestId(f.testId), '小さな画面の欄は作り直さない').toBe(el)
        expect(document.activeElement).toBe(el)
        expect(ime.refocused()).toBe(0)
        expect(ime.mark()?.el).toBe(el)
        expect(ime.stuck()).toBe(false)
        let ok = false
        act(() => {
          ok = ime.type(el, 'かいぎを')
        })
        expect(ok).toBe(true)
        act(() => void ime.confirm())
        expect(el.value).toBe(`${f.before}かいぎを`)
        expect(ime.stuck()).toBe(false)
      })

  for (const late of [40, 250])
    for (const confirmFirst of [false, true])
      for (const f of FIELDS.filter((x) => x.stored && x.testId !== testIds.itemRequester))
        it(`${f.name}（S→L・lateMs ${late}${confirmFirst ? '・変換を決めてから' : ''}）: 向きを変えてから を を打って決め、外を押すと ${f.before}かいぎを を保存する（変換を決めてから向きを変えた時と同じ）`, async () => {
          const ime = webkit({ lateMs: late })
          const { rotate, el } = await openField(f, 'S')
          if (confirmFirst) expect(typeAndConfirm(ime, el, 'かいぎ')).toBe(`${f.before}かいぎ`)
          else expect(compose(ime, el, 'かいぎ')).toBe(true)
          act(() => rotate(PX.L))
          await settle()
          await wait(late + 300)
          expect(document.activeElement).toBe(el)
          act(() => void ime.type(el, confirmFirst ? 'を' : 'かいぎを'))
          act(() => void ime.confirm())
          await tap(document.querySelector('.modal h2') as HTMLElement)
          await settle()
          await wait(late + 700)
          expect(f.stored!()).toBe(`${f.before}かいぎを`)
          expect(ime.stuck()).toBe(false)
        })

  it('Android・PC（OS の［戻る］）: 詳細の画面の件名に変換の途中の字を打ったまま幅の区分が替わると、今までどおりその場で並べ直し、欄にフォーカスが残る', async () => {
    const rotate = rotatable()
    const { router } = await openAndroidTop('/week/2026-11-08', PX.S)
    await openSheet(router, { kind: 'detail', id: 'a' })
    const title = screen.getByTestId(testIds.itemTitle) as HTMLTextAreaElement
    act(() => title.focus())
    fireEvent.compositionStart(title)
    fireEvent.change(title, { target: { value: '資料づくりかいぎ' } })
    act(() => rotate(PX.L))
    expect(width()).toBe('L')
    expect(document.activeElement).toBe(title)
    expect(screen.getByTestId(testIds.itemTitle)).toBe(title)
    fireEvent.compositionEnd(title)
  })
})

describe('WebKit の変換のまね: リストの欄を変換の途中のまま S↔M に向きを変える（S も M も縦に積む並べ方で、リストの欄は作り直さないので、外さずに並べ直す。iPhone・iPad）', () => {
  const width = () => screen.getByTestId('top-page').getAttribute('data-width')
  /** リストの欄（開き方と前の字） */
  const CASES = [
    { name: 'Task List の入力欄', open: async () => (await openList('task'), field('task')), before: '' },
    { name: 'Routine List の入力欄', open: async () => (await openList('routine'), field('routine')), before: '' },
    { name: 'Favorite List の入力欄', open: async () => (await openList('favorite'), field('favorite')), before: '' },
    {
      name: 'Task List の行の中の直し',
      open: async () => {
        await openList('task')
        fireEvent.click(screen.getByTestId(listTestIds.rowTitle('task', 't1')))
        return screen.getByTestId(listTestIds.rowEdit('task', 't1')) as HTMLInputElement
      },
      before: '見積もりの返事',
    },
    {
      name: 'Task List の［依頼者］の欄',
      open: async () => {
        await openList('task')
        fireEvent.change(field('task'), { target: { value: '見積もり' } })
        fireEvent.click(screen.getByTestId(listTestIds.taskChip('requester')))
        await frame()
        return screen.getByTestId(taskTestIds.chipRequesterInput) as HTMLInputElement
      },
      before: '',
    },
  ]
  for (const c of CASES)
    for (const [from, to] of [
      [412, 700],
      [700, 412],
    ] as const)
      it(`${c.name}（${from}→${to} px）: 同じ欄のままフォーカスが残り、変換が続く。続けて打って決めた字が欄に入る`, async () => {
        const ime = webkit({ lateMs: 40 })
        const rotate = rotatable()
        await openTop('/week/2026-11-08', from)
        vi.spyOn(document, 'hasFocus').mockReturnValue(true)
        const el = await c.open()
        expect(compose(ime, el, 'かいぎ')).toBe(true)
        act(() => rotate(to))
        expect(width()).toBe(to === 700 ? 'M' : 'S')
        await settle()
        await wait(300)
        expect(el.isConnected, 'リストの欄は作り直さない').toBe(true)
        expect(document.activeElement).toBe(el)
        expect(ime.refocused()).toBe(0)
        expect(ime.mark()?.el).toBe(el)
        expect(ime.stuck()).toBe(false)
        act(() => void ime.type(el, 'かいぎを'))
        act(() => void ime.confirm())
        expect(el.value).toBe(`${c.before}かいぎを`)
        expect(ime.stuck()).toBe(false)
      })

  it.each([40, 250])(
    'Task List の入力欄（S→M・lateMs %i）: 続けて打って決め Enter で かいぎを の Task を1件足す（変換を決めてから向きを変えた時と同じ）',
    async (late) => {
      const ime = webkit({ lateMs: late })
      const rotate = rotatable()
      await openTop('/week/2026-11-08', 412)
      vi.spyOn(document, 'hasFocus').mockReturnValue(true)
      await openList('task')
      const task = field('task')
      expect(compose(ime, task, 'かいぎ')).toBe(true)
      act(() => rotate(700))
      await settle()
      await wait(late + 300)
      act(() => void ime.type(task, 'かいぎを'))
      act(() => void ime.confirm())
      fireEvent.keyDown(task, { key: 'Enter' })
      expect(titles().filter((t) => t === 'かいぎを')).toHaveLength(1)
      expect(ime.stuck()).toBe(false)
    },
  )

  it.each([40, 250])(
    'MIM を開いた M の Task List の入力欄（M→S・lateMs %i。S は MIM を全面にしてリストを隠す）: 欄から外して変換が終わってから並べ直し、打てなくならない',
    async (late) => {
      const ime = webkit({ lateMs: late })
      const rotate = rotatable()
      await openTop('/mim', 700)
      vi.spyOn(document, 'hasFocus').mockReturnValue(true)
      await openList('task')
      const task = field('task')
      expect(compose(ime, task, 'かいぎ')).toBe(true)
      act(() => rotate(412))
      // 変換が終わるまで並べ直さない（リストの欄はまだある）
      expect(width()).toBe('M')
      expect(task.isConnected).toBe(true)
      expect(document.activeElement).not.toBe(task)
      await settle()
      await wait(late + 300)
      expect(width()).toBe('S')
      expect(task.isConnected).toBe(false)
      expect(ime.stuck()).toBe(false)
    },
  )

  it('Task List の入力欄（S→L・412→1400 px。L は右の列に並べ直すので欄を作り直す）: 欄から外して変換が終わってから並べ直し、打てなくならない', async () => {
    const ime = webkit({ lateMs: 40 })
    const rotate = rotatable()
    await openTop('/week/2026-11-08', 412)
    vi.spyOn(document, 'hasFocus').mockReturnValue(true)
    await openList('task')
    const task = field('task')
    expect(compose(ime, task, 'かいぎ')).toBe(true)
    act(() => rotate(1400))
    expect(document.activeElement).not.toBe(task)
    expect(task.isConnected).toBe(true)
    await settle()
    await wait(300)
    expect(width()).toBe('L')
    expect(ime.stuck()).toBe(false)
    expect(field('task').value).toBe('かいぎ')
  })
})

describe('WebKit の変換のまね: 変換の終わりを待っている間に、ヘッダーの物をもう一度押す（待っている1つだけを、変換が終わってから効かせる。iPhone・iPad）', () => {
  for (const confirmFirst of [false, true])
    it(`設定の歯車を2回押す（2回目は 120ms 後・lateMs 250${confirmFirst ? '・変換を決めてから' : ''}）: 設定は1回だけ開き、端から払って1つ戻るとカレンダー（変換を決めてから押した時と同じ）`, async () => {
      await import('../appSettings/AppSettingsPage')
      const ime = webkit({ lateMs: 250 })
      const { router, history } = await openTop()
      const depth0 = history.shape().depth
      await openList('task')
      expect(compose(ime, field('task'), 'かいぎ')).toBe(true)
      if (confirmFirst) act(() => void ime.confirm())
      await tap(screen.getByTestId('open-settings'), 30)
      await wait(120)
      await tap(screen.getByTestId('open-settings'), 30)
      await settle()
      await wait(450)
      expect(router.state.location.pathname).toBe('/settings')
      expect(history.shape().depth).toBe(depth0 + 1)
      act(() => history.flick(-1))
      await settle()
      await wait(200)
      expect(router.state.location.pathname).toBe('/week/2026-11-08')
      expect(ime.stuck()).toBe(false)
    })

  it('［MIM］を2回押す（2回目は 120ms 後・lateMs 250）: MIM を1回だけ開き（2回目で閉じない）、端から払って1つ戻るとカレンダー', async () => {
    const ime = webkit({ lateMs: 250 })
    const { router, history } = await openTop()
    const depth0 = history.shape().depth
    await openList('task')
    expect(compose(ime, field('task'), 'かいぎ')).toBe(true)
    await tap(screen.getByTestId('open-mim'), 30)
    await wait(120)
    await tap(screen.getByTestId('open-mim'), 30)
    await settle()
    await wait(450)
    expect(router.state.location.pathname).toBe('/mim')
    expect(history.shape().depth).toBe(depth0 + 1)
    act(() => history.flick(-1))
    await settle()
    await wait(200)
    expect(router.state.location.pathname).toBe('/week/2026-11-08')
    expect(ime.stuck()).toBe(false)
  })

  it('変換の終わりが来ないまま（0.3秒で終わったとみなす）、設定の歯車を 150ms 後にもう一度押す: 設定は1回だけ開く', async () => {
    await import('../appSettings/AppSettingsPage')
    const ime = webkit({ lateMs: 40 })
    const { router, history } = await openTop()
    const depth0 = history.shape().depth
    await openList('task')
    expect(compose(ime, field('task'), 'かいぎ')).toBe(true)
    await tap(screen.getByTestId('open-settings'), 30)
    act(() => ime.drop())
    await wait(150)
    await tap(screen.getByTestId('open-settings'), 30)
    await wait(500)
    await frame()
    expect(router.state.location.pathname).toBe('/settings')
    expect(history.shape().depth).toBe(depth0 + 1)
  })

  it('待っている物が効かなくなった（すばやく足すが変換の終わりを待っている間に、ほかの所で週が替わってすばやく足すが消えた）後は、次にヘッダーの物を押すとすぐ効く', async () => {
    await import('../appSettings/AppSettingsPage')
    const ime = webkit({ lateMs: 250 })
    const { router } = await openTop()
    fireEvent.click(screen.getByTestId(testIds.weekAdd('2026-11-12', 'work')))
    const q = screen.getByTestId(testIds.quickAddInput) as HTMLInputElement
    expect(compose(ime, q, 'かいぎ')).toBe(true)
    // 押す前に入力欄から外れない click（読み上げの操作など）: すばやく足すが自分で外して、変換の終わりを待つ
    act(() => void fireEvent.click(screen.getByTestId('open-settings')))
    expect(document.activeElement).not.toBe(q)
    await wait(60)
    // 待っている間にほかの所で前の週へ（すばやく足すが消えて待つのをやめ、待っていた設定はもう効かない）
    await act(async () => router.navigate('/week/2026-11-01', { replace: true }))
    await settle()
    await wait(450)
    expect(router.state.location.pathname).toBe('/week/2026-11-01')
    expect(screen.queryByTestId(testIds.quickAddInput)).toBeNull()
    await tap(screen.getByTestId('open-settings'), 30)
    await settle()
    await wait(100)
    expect(router.state.location.pathname).toBe('/settings')
  })

  it('Android・PC（OS の［戻る］）: 入力欄に変換の途中の字を打ったまま設定の歯車を押すと、今までどおりその場で開く', async () => {
    await import('../appSettings/AppSettingsPage')
    const { router } = await openAndroidTop()
    await openList('task')
    const task = field('task')
    act(() => task.focus())
    fireEvent.compositionStart(task)
    fireEvent.change(task, { target: { value: 'かいぎ' } })
    await tap(screen.getByTestId('open-settings'), 30)
    expect(router.state.location.pathname).toBe('/settings')
    fireEvent.compositionEnd(document.body)
  })
})
