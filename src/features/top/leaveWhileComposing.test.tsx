// 日本語の変換の途中（下線の付いたかなのまま）に、小さな画面を閉じる・欄から離れる・一覧から選ぶ時（docs/SPEC.md の 3.1・12.2・22. の
// 「段階3の2回目の答えの結合の版（c36306b）を試した答え（入力のキャンセルの後に打てなくなる）」）。iPhone・iPad の WebKit は、ページが
// 欄から外しても変換を終えず、外れた後にキーボードが変換中の字を決める。その前に欄を外す（小さな画面を閉じる・行の中の直しを閉じる・
// ［依頼者］の欄を閉じる）・欄の字を書き替える（時刻を 9:30 の形にする・一覧で選んだ字にする）と、WebKit の中の変換の印が消えた字を
// 指したまま残り、その後はどの欄に打っても字が入らない（src/test/webkitIme.ts がこれを真似る）。どれも、先に欄から外し（キーボードを
// 閉じる）、変換が終わってから閉じる・書き替える（src/ui/compositionEnd.ts。終わりが来なければ 300ms で）。閉じ方・決め方・保存する
// 物は今までどおり（端からのフリックの登録の画面は書きかけを聞かずに捨てる ■27、［登録］は見えている字で足す、外を押した行の中の直しは
// 保存する）。Android・PC（Chromium は外した時にすぐ変換を決める）は今までどおりその場で閉じる
import { act, fireEvent, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { mkFavorite, mkItem, mkRoutine, mkTask, T0 } from '../../domain/testData'
import type { Item } from '../../domain/types'
import { createAppHistory, setHistoryHandler } from '../../history/appHistory'
import type { SingleEntryHistory } from '../../history/singleEntryHistory'
import { getData } from '../../store/appStore'
import { FakeWindow } from '../../test/fakeHistoryWindow'
import { renderAt, setupCalendarTests } from '../../test/renderCalendar'
import { imitateWebkitIme, type WebkitIme, type WebkitImeOptions } from '../../test/webkitIme'
import { deferUntilCompositionEnd } from '../../ui/compositionEnd'
import * as device from '../../ui/device'
import { screenOf } from '../calendar/common/calendarHistory'
import { testIds } from '../calendar/common/testIds'
import { listTestIds } from '../lists/common/testIds'
import { favoritePanelTestIds } from '../lists/favorite/favoriteTestIds'
import { routinePanelTestIds } from '../lists/routine/routineTestIds'
import { taskTestIds } from '../lists/task/taskTestIds'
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
async function openTop(path = '/week/2026-11-08') {
  vi.spyOn(device, 'currentPopSource').mockReturnValue('edge-flick')
  const win = new FakeWindow(`#${path}`, { swipes: true })
  const history = createAppHistory({ window: win, source: 'edge-flick', armOnLeaveFail: false, screenOf }) as SingleEntryHistory
  const offs = [
    setHistoryHandler('listOpen', listOpenNow),
    setHistoryHandler('closeList', closeShownList),
    setHistoryHandler('consumePop', consumeBackPress),
    setHistoryHandler('holdBack', deferUntilCompositionEnd),
  ]
  const r = await renderAt(path, { width: 'S', history, data: DATA as never })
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
