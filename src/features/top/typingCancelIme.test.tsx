// 打っている間の端からのフリック（docs/SPEC.md の 3.1・12.1・22. の ■36）で、日本語の変換の途中にやめた時（22. の「段階3の2回目の答えの
// 結合の版（c36306b）を試した答え（入力のキャンセルの後に打てなくなる）」）。作者「何度か、入力のキャンセル処理をしていると ルーチンやタスクの
// ボックスへの文字入力が反映しなくなり、さらにリストの追加もできなくなる」。iPhone・iPad の WebKit は、ページが欄から外しても変換を
// 終えず、外れた後にキーボードが変換中の字を決める。その前に欄を空にする・外すと、WebKit の中の変換の印が消えた字を指したまま残り、
// その後はどの欄に打っても字が入らない（src/test/webkitIme.ts がこれを真似る）。やめる時は、先に欄から外し（キーボードを閉じる）、
// 変換が終わってから空にする・閉じる（src/ui/compositionEnd.ts。終わりが来なければ 300ms で）。打ちかけは今までどおり捨てる
// （決まった字も足さない・保存しない・書きかけに入れない）。
// あわせて、変換の途中に［足す］を押した指の離した出来事も取り消しも来なかった時（iPhone の身振りが指を取った）は、次に押した指で
// その押しを終え、次に押した物の操作を止めない（フォーカスも欄へ戻さない）
import { act, fireEvent, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { mkTask } from '../../domain/testData'
import type { Item } from '../../domain/types'
import { createAppHistory, setHistoryHandler } from '../../history/appHistory'
import { attachEdgeFlick } from '../../history/edgeFlick'
import type { SingleEntryHistory } from '../../history/singleEntryHistory'
import { setSwipeLogEnabled, swipeLogText } from '../../history/swipeLog'
import { getData } from '../../store/appStore'
import { flushAllDrafts, hasDirtyDrafts } from '../../store/draftRegistry'
import { quickDraftKey, readLocal } from '../../store/localDrafts'
import { useStackedLists } from '../../store/uiStore'
import { FakeWindow } from '../../test/fakeHistoryWindow'
import { renderAt, setupCalendarTests } from '../../test/renderCalendar'
import { imitateWebkitIme, type WebkitIme, type WebkitImeOptions } from '../../test/webkitIme'
import * as device from '../../ui/device'
import { screenOf } from '../calendar/common/calendarHistory'
import { testIds } from '../calendar/common/testIds'
import { draftKey } from '../lists/common/listInputModel'
import { listTestIds } from '../lists/common/testIds'
import { taskTestIds } from '../lists/task/taskTestIds'
import { consumeBackPress } from './closeApp'
import * as keepOnScreen from './keepOnScreen'
import { closeShownList, listOpenNow } from './listBack'

setupCalendarTests()

const disposers: (() => void)[] = []
afterEach(() => {
  for (const d of disposers.splice(0)) d()
  vi.restoreAllMocks()
})

const items = (...list: Item[]) => Object.fromEntries(list.map((it) => [it.id, it]))
const DATA = { items: items(mkTask({ id: 't1', title: '見積もりの返事' })), favorites: {} }

/** src/App.tsx と同じ handlers を置いて path を描く（iPhone・iPad: 端からのフリック。edge は window で端の指を受け取る所も付ける） */
async function openTop(
  path = '/week/2026-11-08',
  { width = 'S', edge = false, data = DATA }: { width?: 'S' | 'M' | 'L'; edge?: boolean; data?: typeof DATA } = {},
) {
  vi.spyOn(device, 'currentPopSource').mockReturnValue('edge-flick')
  const win = new FakeWindow(`#${path}`, { swipes: true })
  const history = createAppHistory({ window: win, source: 'edge-flick', armOnLeaveFail: false, screenOf }) as SingleEntryHistory
  const offs = [
    setHistoryHandler('listOpen', listOpenNow),
    setHistoryHandler('closeList', closeShownList),
    setHistoryHandler('consumePop', consumeBackPress),
  ]
  const detach = edge ? attachEdgeFlick(history, { win: window, now: () => performance.now() }) : null
  const r = await renderAt(path, { width, history, data })
  disposers.push(() => {
    detach?.()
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
  expect(useStackedLists.getState().collapsed[list]).toBe(false)
}

const field = (list: 'task' | 'routine' | 'favorite') =>
  screen.getByTestId(listTestIds.input(list)) as HTMLInputElement | HTMLTextAreaElement
const quick = () => screen.queryByTestId(testIds.quickAddInput) as HTMLInputElement | null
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

/** 指の出来事（touch の座標だけを持つ Event。jsdom には Touch が無い） */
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

/** 右の端の幅の中の target から左へ払う（iPhone と同じ順: pointerdown・touchstart、少し動いて pointercancel、touchmove、touchend） */
async function swipeFromRight(target: Element, id = 51) {
  const W = window.innerWidth
  const y = 300
  await act(async () => {
    pointer(target, 'pointerdown', W - 6, y, id)
    touch(target, 'touchstart', W - 6, y, true)
    touch(target, 'touchmove', W - 20, y + 2, true)
    pointer(target, 'pointercancel', W - 20, y + 2, id)
    for (const dx of [50, 90, 122]) touch(target, 'touchmove', W - dx, y + 8, true)
    touch(target, 'touchend', W - 122, y + 10, false)
  })
}

describe('WebKit の変換のまね: 変換の途中に端から払って入力をやめた後も、どの欄にも打った字が入る（作者の報告）', () => {
  // 画面を何度も描き直す長いテスト（ほかの確かめと同時に流すと 5秒を超えることがあるので、待つ長さを延ばす）
  it('作者の記録と同じ順（S の週のすばやく足す2回・Routine List 2回・Task List 2回。どれも変換の途中に右の端から払う）でやめた後も、Routine・Task の入力欄・週のすばやく足す・ツールバーの＋の登録の画面の件名・日のすばやく足すに打った字が入り、足せる', async () => {
    const ime = webkit()
    const { history, router } = await openTop('/week/2026-11-08')
    for (const t of ['かいぎ', 'しりょう']) {
      fireEvent.click(screen.getByTestId(testIds.weekAdd('2026-11-12', 'work')))
      expect(compose(ime, quick()!, t)).toBe(true)
      act(() => history.flick(1))
      await wait(80)
      expect(quick()).toBeNull()
    }
    await openList('routine')
    for (const t of ['さんぽ', 'よむ']) {
      expect(compose(ime, field('routine'), t)).toBe(true)
      act(() => history.flick(1))
      await wait(80)
      expect(field('routine').value).toBe('')
    }
    await openList('task')
    for (const t of ['めいし', 'でんわ']) {
      expect(compose(ime, field('task'), t)).toBe(true)
      act(() => history.flick(1))
      await wait(80)
      expect(field('task').value).toBe('')
    }
    expect(titles()).toEqual(['見積もりの返事'])

    // ここから打つ: どの欄にも字が入って足せる
    expect(typeAndConfirm(ime, field('routine'), '散歩')).toBe('散歩')
    fireEvent.click(screen.getByTestId(listTestIds.add('routine')))
    expect(typeAndConfirm(ime, field('task'), '名刺')).toBe('名刺')
    fireEvent.click(screen.getByTestId(listTestIds.add('task')))
    fireEvent.click(screen.getByTestId(testIds.weekAdd('2026-11-13', 'work')))
    expect(typeAndConfirm(ime, quick()!, '会議')).toBe('会議')
    fireEvent.keyDown(quick()!, { key: 'Enter' })
    fireEvent.keyDown(quick()!, { key: 'Escape' })
    fireEvent.click(screen.getByTestId(testIds.calAdd))
    await frame()
    const title = screen.getByTestId(testIds.itemTitle) as HTMLTextAreaElement
    expect(typeAndConfirm(ime, title, '歯医者')).toBe('歯医者')
    fireEvent.click(screen.getByTestId(testIds.itemRegister))
    await frame()
    await act(async () => router.navigate('/day/2026-11-10'))
    fireEvent.click(screen.getByTestId(testIds.dayAdd('work')))
    expect(typeAndConfirm(ime, quick()!, '日の予定')).toBe('日の予定')
    fireEvent.keyDown(quick()!, { key: 'Enter' })
    expect(titles()).toEqual(expect.arrayContaining(['名刺', '会議', '歯医者', '日の予定']))
    expect(Object.values(getData().routines).map((r) => r.title)).toContain('散歩')
    expect(ime.stuck()).toBe(false)
  }, 20_000)
})

describe('変換の途中に払ってやめる時は、先に欄から外し、変換が終わってから空にする・閉じる（打ちかけは今までどおり捨てる）', () => {
  it('すばやく足す（S の週）: キーボードはすぐ閉じる（欄から外す）が、変換が終わるまで入力欄と字を残し、終わってから足さずに閉じる（書きかけも消す）', async () => {
    const ime = webkit()
    const { history } = await openTop('/week/2026-11-08')
    fireEvent.click(screen.getByTestId(testIds.weekAdd('2026-11-12', 'work')))
    const input = quick()!
    compose(ime, input, 'かいぎ')
    const kept = focusKept(input)
    act(() => history.flick(1))
    expect(document.activeElement).not.toBe(input)
    expect(input.isConnected).toBe(true)
    expect(input.value).toBe('かいぎ')
    await wait(80)
    expect(ime.refocused()).toBe(1)
    // WebKit が戻したフォーカスは、その出来事の中ですぐ外す（キーボードを開き直さない）
    expect(kept).toEqual([false])
    expect(quick()).toBeNull()
    expect(readLocal(quickDraftKey('2026-11-12', 'work'))).toBeNull()
    expect(titles()).toEqual(['見積もりの返事'])
    expect(ime.stuck()).toBe(false)
    // 開き直すと空
    fireEvent.click(screen.getByTestId(testIds.weekAdd('2026-11-12', 'work')))
    expect(quick()!.value).toBe('')
  })

  it('Routine List の入力欄: フォーカスはすぐ畳む・開くボタンへ移り、欄の字は変換が終わるまで残し、終わってから空にする（決まった字も入れない・書きかけも消す）', async () => {
    const ime = webkit()
    const { history } = await openTop('/week/2026-11-08')
    await openList('routine')
    const input = field('routine')
    compose(ime, input, 'さんぽ')
    act(() => history.flick(1))
    expect(document.activeElement).toBe(screen.getByTestId(listTestIds.fold('routine')))
    expect(input.value).toBe('さんぽ')
    expect(localStorage.getItem(draftKey('routine'))).toBeNull()
    await wait(80)
    // キーボードが変換を決める時に WebKit が欄へフォーカスを戻しても、捨てた字は戻らず、フォーカスもまた畳む・開くボタンへ
    expect(ime.refocused()).toBe(1)
    expect(input.value).toBe('')
    expect(document.activeElement).toBe(screen.getByTestId(listTestIds.fold('routine')))
    expect(localStorage.getItem(draftKey('routine'))).toBeNull()
    expect(titles()).toEqual(['見積もりの返事'])
    expect(ime.stuck()).toBe(false)
  })

  it('Task List の入力欄（複数行）とチップ: ［締め切り日］のチップはすぐ外し、字は変換が終わってから空にする', async () => {
    localStorage.setItem(draftKey('task'), JSON.stringify({ text: '', start: null, due: '2026-11-11', requester: '' }))
    const ime = webkit()
    const { history } = await openTop('/week/2026-11-08')
    await openList('task')
    const input = field('task')
    compose(ime, input, 'めいし')
    act(() => history.flick(1))
    expect(screen.getByTestId(listTestIds.taskChip('due')).textContent).toBe('締め切り日')
    expect(input.value).toBe('めいし')
    await wait(80)
    expect(ime.refocused()).toBe(1)
    expect(input.value).toBe('')
    expect(document.activeElement).not.toBe(input)
    expect(screen.getByTestId(listTestIds.taskChip('due')).textContent).toBe('締め切り日')
    expect(localStorage.getItem(draftKey('task'))).toBeNull()
    expect(ime.stuck()).toBe(false)
  })

  it('Task List の［依頼者］の欄（入力欄の下のチップ）: 欄は変換が終わるまで残し、終わってから決めずに閉じる（依頼者は入れない）', async () => {
    const ime = webkit()
    const { history } = await openTop('/week/2026-11-08')
    await openList('task')
    fireEvent.click(screen.getByTestId(listTestIds.taskChip('requester')))
    const box = screen.getByTestId(taskTestIds.chipRequesterInput) as HTMLInputElement
    compose(ime, box, 'そうむ')
    act(() => history.flick(1))
    expect(document.activeElement).not.toBe(box)
    expect(box.isConnected).toBe(true)
    await wait(80)
    expect(ime.refocused()).toBe(1)
    expect(screen.queryByTestId(taskTestIds.chipRequesterInput)).toBeNull()
    expect(screen.getByTestId(listTestIds.taskChip('requester')).textContent).toBe('依頼者')
    expect(localStorage.getItem(draftKey('task'))).toBeNull()
    expect(ime.stuck()).toBe(false)
  })

  it('Task List の行の件名をその場で直している時: 欄は変換が終わるまで残し、終わってから保存せずに閉じる（閉じる・裏に回る時に保存する分にも入れない）', async () => {
    const ime = webkit()
    const { history } = await openTop('/week/2026-11-08')
    await openList('task')
    fireEvent.click(screen.getByTestId(listTestIds.rowTitle('task', 't1')))
    const edit = screen.getByTestId(listTestIds.rowEdit('task', 't1')) as HTMLInputElement
    compose(ime, edit, 'へんしん')
    act(() => history.flick(1))
    expect(document.activeElement).not.toBe(edit)
    expect(edit.isConnected).toBe(true)
    expect(hasDirtyDrafts()).toBe(false)
    await wait(80)
    expect(ime.refocused()).toBe(1)
    expect(screen.queryByTestId(listTestIds.rowEdit('task', 't1'))).toBeNull()
    act(() => flushAllDrafts())
    expect(getData().items.t1.title).toBe('見積もりの返事')
    expect(ime.stuck()).toBe(false)
  })

  it('L の行の依頼者をその場で直している時: 欄は変換が終わるまで残し、終わってから決めずに閉じる（依頼者はそのまま）', async () => {
    const data = { ...DATA, items: items(mkTask({ id: 't1', title: '見積もりの返事', requester: '営業部' })) }
    const ime = webkit()
    const { history } = await openTop('/week/2026-11-08', { width: 'L', data })
    fireEvent.click(screen.getByTestId(listTestIds.taskRequester('t1')))
    const box = screen.getByTestId(taskTestIds.requesterEdit('t1')) as HTMLInputElement
    compose(ime, box, 'けいり')
    act(() => history.flick(1))
    expect(document.activeElement).not.toBe(box)
    expect(box.isConnected).toBe(true)
    await wait(80)
    expect(ime.refocused()).toBe(1)
    expect(screen.queryByTestId(taskTestIds.requesterEdit('t1'))).toBeNull()
    expect(getData().items.t1.requester).toBe('営業部')
    expect(ime.stuck()).toBe(false)
  })

  it('Routine List の右の端の幅の中の［足す］から、変換の途中に払う（［足す］が押した時に変換を決めるために欄から外す）: 字は変換が終わってから空にする（足さない）', async () => {
    const ime = webkit()
    await openTop('/week/2026-11-08', { edge: true })
    await openList('routine')
    const input = field('routine')
    compose(ime, input, 'さんぽ')
    await swipeFromRight(screen.getByTestId(listTestIds.add('routine')))
    expect(input.value).toBe('さんぽ')
    await wait(400)
    expect(ime.refocused()).toBe(1)
    expect(input.value).toBe('')
    expect(document.activeElement).not.toBe(input)
    expect(localStorage.getItem(draftKey('routine'))).toBeNull()
    expect(titles()).toEqual(['見積もりの返事'])
    expect(ime.stuck()).toBe(false)
  })

  it('変換の終わりが来ない時（iPhone は外れた後に送らないことがある）も、300ms で空にする・閉じる', async () => {
    const { history } = await openTop('/week/2026-11-08')
    fireEvent.click(screen.getByTestId(testIds.weekAdd('2026-11-12', 'work')))
    const q = quick()!
    fireEvent.compositionStart(q)
    fireEvent.change(q, { target: { value: 'かいぎ' } })
    act(() => history.flick(1))
    expect(q.isConnected).toBe(true)
    await wait(150)
    expect(q.isConnected).toBe(true)
    await wait(250)
    expect(quick()).toBeNull()
    await openList('routine')
    const input = field('routine')
    act(() => input.focus())
    fireEvent.compositionStart(input)
    fireEvent.change(input, { target: { value: 'さんぽ' } })
    act(() => history.flick(1))
    expect(input.value).toBe('さんぽ')
    await wait(400)
    expect(input.value).toBe('')
    expect(localStorage.getItem(draftKey('routine'))).toBeNull()
  })

  it('Android（OS の［戻る］で畳む。■34）: Chromium は外した時にすぐ変換を決めるので、今までどおりすぐ空にして畳む', async () => {
    vi.spyOn(device, 'currentPopSource').mockReturnValue('os-back')
    const win = new FakeWindow('#/week/2026-11-08')
    const history = createAppHistory({ window: win, source: 'os-back', armOnLeaveFail: false, screenOf })
    const offs = [setHistoryHandler('listOpen', listOpenNow), setHistoryHandler('closeList', closeShownList)]
    const r = await renderAt('/week/2026-11-08', { width: 'S', history, data: DATA })
    disposers.push(() => {
      for (const off of offs) off()
      r.router.dispose()
      history.dispose()
    })
    await openList('routine')
    const input = field('routine')
    act(() => input.focus())
    fireEvent.compositionStart(input)
    fireEvent.change(input, { target: { value: 'さんぽ' } })
    // Chromium: 欄から外れた時に、その中で変換を決める
    input.addEventListener('blur', () => fireEvent.compositionEnd(input), { once: true })
    await act(async () => closeShownList())
    expect(input.value).toBe('')
    expect(useStackedLists.getState().collapsed.routine).toBe(true)
  })
})

describe('変換の途中に［足す］を押した指の離した出来事も取り消しも来なかった時（iPhone の身振りが指を取った）は、次に押した指でその押しを終える', () => {
  it('Routine List: 次にツールバーの＋を押すと、その押しの mousedown・click を止めず登録の画面が開き、フォーカスを Routine の欄へ戻さない（字は欄に残る）', async () => {
    await openTop('/week/2026-11-08')
    await openList('routine')
    const input = field('routine')
    act(() => input.focus())
    fireEvent.compositionStart(input)
    fireEvent.change(input, { target: { value: 'さんぽ' } })
    const add = screen.getByTestId(listTestIds.add('routine'))
    await act(async () => {
      pointer(add, 'pointerdown', 200, 300, 77)
      touch(add, 'touchstart', 200, 300, true)
      touch(add, 'touchend', 200, 300, false)
    })
    await wait(400)
    const plus = screen.getByTestId(testIds.calAdd)
    const md = new MouseEvent('mousedown', { bubbles: true, cancelable: true })
    await act(async () => {
      pointer(plus, 'pointerdown', 10, 10, 78)
      pointer(plus, 'pointerup', 10, 10, 78)
      plus.dispatchEvent(md)
      fireEvent.click(plus)
    })
    await frame()
    expect(md.defaultPrevented).toBe(false)
    expect(screen.queryByTestId(testIds.itemTitle)).not.toBeNull()
    expect(document.activeElement).not.toBe(input)
    expect(input.value).toBe('さんぽ')
    expect(titles()).toEqual(['見積もりの返事'])
  })

  it('すばやく足す: 次にツールバーの＋を押すと、その押しの mousedown・click を止めず登録の画面が開く（すばやく足すは外を押した時と同じく、見えている字を足して閉じる）', async () => {
    await openTop('/week/2026-11-08')
    fireEvent.click(screen.getByTestId(testIds.weekAdd('2026-11-12', 'work')))
    const q = quick()!
    fireEvent.compositionStart(q)
    fireEvent.change(q, { target: { value: 'かいぎ' } })
    const ok = screen.getByTestId(testIds.quickAddButton)
    await act(async () => {
      pointer(ok, 'pointerdown', 200, 300, 87)
      touch(ok, 'touchstart', 200, 300, true)
      touch(ok, 'touchend', 200, 300, false)
    })
    await wait(400)
    const plus = screen.getByTestId(testIds.calAdd)
    const md = new MouseEvent('mousedown', { bubbles: true, cancelable: true })
    await act(async () => {
      pointer(plus, 'pointerdown', 10, 10, 88)
      pointer(plus, 'pointerup', 10, 10, 88)
      plus.dispatchEvent(md)
      fireEvent.click(plus)
    })
    await frame()
    expect(md.defaultPrevented).toBe(false)
    expect(screen.queryByTestId(testIds.itemTitle)).not.toBeNull()
    // 変換の終わりが来ていない（押した時に外したが、iPhone が送らなかった）: 閉じるのは 0.3秒待ってから
    await wait(400)
    expect(quick()).toBeNull()
    expect(titles()).toEqual(expect.arrayContaining(['かいぎ']))
  })
})

describe('キーボードが変換を決める時に WebKit が欄へフォーカスを戻しても（選び直すと戻る）、捨てた打ちかけは戻らず、キーボードも開き直さない', () => {
  it.each(['routine', 'task', 'favorite'] as const)(
    '%s の入力欄: フォーカスを戻した後にページがほかへ移しても決めた字を書く WebKit でも、欄は空・書きかけも無く、フォーカスは畳む・開くボタンのまま。その後も打てる',
    async (list) => {
      const ime = webkit({ writeAfterFocusMoved: true })
      const { history } = await openTop('/week/2026-11-08')
      await openList(list)
      const input = field(list)
      expect(compose(ime, input, 'めも')).toBe(true)
      act(() => history.flick(1))
      await wait(80)
      expect(ime.refocused()).toBe(1)
      expect(input.value).toBe('')
      expect(document.activeElement).toBe(screen.getByTestId(listTestIds.fold(list)))
      await wait(DRAFT_WAIT)
      expect(localStorage.getItem(draftKey(list))).toBeNull()
      expect(ime.stuck()).toBe(false)
      expect(typeAndConfirm(ime, input, 'メモ')).toBe('メモ')
    },
  )

  it('すばやく足す: 同じ WebKit でも、足さずに閉じて書きかけも消す', async () => {
    const ime = webkit({ writeAfterFocusMoved: true })
    const { history } = await openTop('/week/2026-11-08')
    fireEvent.click(screen.getByTestId(testIds.weekAdd('2026-11-12', 'work')))
    expect(compose(ime, quick()!, 'かいぎ')).toBe(true)
    act(() => history.flick(1))
    await wait(80)
    expect(quick()).toBeNull()
    expect(readLocal(quickDraftKey('2026-11-12', 'work'))).toBeNull()
    expect(titles()).toEqual(['見積もりの返事'])
    expect(ime.stuck()).toBe(false)
  })
})

/** el にフォーカスが来るたびに、その出来事の後もフォーカスが el に残ったか */
function focusKept(el: HTMLElement): boolean[] {
  const kept: boolean[] = []
  el.addEventListener('focus', () => queueMicrotask(() => kept.push(document.activeElement === el)))
  return kept
}

/** 書きかけを控えるまでの待ち（listDraft の DRAFT_WRITE_MS より長く） */
const DRAFT_WAIT = 350

/**
 * iPhone の押して離す（ms は押している長さ）。押せない物（ボタン）を押すと、WebKit は mousedown の時にフォーカスのある欄から外す
 */
async function tap(target: HTMLElement, ms: number, id = 71) {
  await act(async () => {
    pointer(target, 'pointerdown', 120, 120, id)
    touch(target, 'touchstart', 120, 120, true)
  })
  if (ms > 0) await wait(ms)
  await act(async () => {
    pointer(target, 'pointerup', 120, 120, id)
    touch(target, 'touchend', 120, 120, false)
    const active = document.activeElement
    if (active instanceof HTMLInputElement || active instanceof HTMLTextAreaElement) active.blur()
    target.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true }))
    fireEvent.click(target)
  })
}

describe('すばやく足すで変換の途中に外を押して閉じる時も、変換が終わってから閉じる（iPhone・iPad）', () => {
  it('ツールバーの＋を押す（押している長さ 60ms）: 押した時に入力欄から外して変換を決めてもらい、見えている字を1回だけ足して閉じ、登録の画面の件名にフォーカスが来て打てる', async () => {
    const ime = webkit()
    await openTop('/week/2026-11-08')
    fireEvent.click(screen.getByTestId(testIds.weekAdd('2026-11-12', 'work')))
    expect(compose(ime, quick()!, 'かいぎ')).toBe(true)
    await tap(screen.getByTestId(testIds.calAdd), 60)
    await frame()
    expect(quick()).toBeNull()
    expect(titles().filter((t) => t === 'かいぎ')).toHaveLength(1)
    const title = screen.getByTestId(testIds.itemTitle) as HTMLTextAreaElement
    expect(document.activeElement).toBe(title)
    expect(ime.stuck()).toBe(false)
    expect(typeAndConfirm(ime, title, '歯医者')).toBe('歯医者')
  })

  it('ツールバーの＋をすぐ離す（変換が決まる前に click が来る）: 入力欄は変換が終わるまで残し、終わってから見えている字を1回だけ足して閉じる（キーボードが決める時に WebKit が戻したフォーカスは、すぐ外す）。登録の画面の件名に打てる', async () => {
    const ime = webkit({ lateMs: 150 })
    await openTop('/week/2026-11-08')
    fireEvent.click(screen.getByTestId(testIds.weekAdd('2026-11-12', 'work')))
    const q = quick()!
    expect(compose(ime, q, 'かいぎ')).toBe(true)
    const kept = focusKept(q)
    await tap(screen.getByTestId(testIds.calAdd), 0)
    expect(q.isConnected).toBe(true)
    expect(screen.queryByTestId(testIds.itemTitle)).not.toBeNull()
    await wait(500)
    expect(ime.refocused()).toBe(1)
    expect(kept).toEqual([false])
    expect(quick()).toBeNull()
    expect(titles().filter((t) => t === 'かいぎ')).toHaveLength(1)
    expect(document.activeElement).not.toBe(q)
    expect(ime.stuck()).toBe(false)
    const title = screen.getByTestId(testIds.itemTitle) as HTMLTextAreaElement
    expect(typeAndConfirm(ime, title, '歯医者')).toBe('歯医者')
  })

  it('ほかの日の「＋」を押す（押している長さ 60ms）: 見えている字を1回だけ足して閉じ、押した日のすばやく足すが開いて打てる', async () => {
    const ime = webkit()
    await openTop('/week/2026-11-08')
    fireEvent.click(screen.getByTestId(testIds.weekAdd('2026-11-12', 'work')))
    expect(compose(ime, quick()!, 'かいぎ')).toBe(true)
    await tap(screen.getByTestId(testIds.weekAdd('2026-11-13', 'work')), 60)
    expect(titles().filter((t) => t === 'かいぎ')).toHaveLength(1)
    const next = quick()!
    expect(next.getAttribute('aria-label')).toContain('11/13')
    expect(ime.stuck()).toBe(false)
    expect(typeAndConfirm(ime, next, '資料')).toBe('資料')
  })

  it('押した指でなぞってスクロールした（pointercancel）時は、今までどおり足さず閉じない（打った字は残り、入力欄へ戻す）', async () => {
    const ime = webkit()
    await openTop('/week/2026-11-08')
    fireEvent.click(screen.getByTestId(testIds.weekAdd('2026-11-12', 'work')))
    const q = quick()!
    expect(compose(ime, q, 'かいぎ')).toBe(true)
    const card = screen.getByTestId(testIds.calAdd)
    await act(async () => {
      pointer(card, 'pointerdown', 120, 120, 72)
      touch(card, 'touchstart', 120, 120, true)
    })
    await wait(60)
    await act(async () => {
      pointer(card, 'pointercancel', 120, 160, 72)
      touch(card, 'touchmove', 120, 200, true)
      touch(card, 'touchend', 120, 220, false)
    })
    await wait(400)
    expect(quick()).toBe(q)
    expect(q.value).toBe('かいぎ')
    expect(document.activeElement).toBe(q)
    expect(titles()).toEqual(['見積もりの返事'])
    expect(ime.stuck()).toBe(false)
  })
})

/** 変換の途中まで打つ（終わりは送らない: 変換の終わりを待っている間を見る） */
function composeHeld(el: HTMLInputElement | HTMLTextAreaElement, text: string) {
  act(() => el.focus())
  fireEvent.compositionStart(el)
  fireEvent.change(el, { target: { value: text } })
}

/** 人が欄を指で押してフォーカスする（iPhone と同じ順: 離した後に mousedown が来て、その中でフォーカスが来る） */
async function userFocus(el: HTMLElement) {
  await act(async () => {
    pointer(el, 'pointerdown', 120, 300, 63)
    touch(el, 'touchstart', 120, 300, true)
    pointer(el, 'pointerup', 120, 300, 63)
    touch(el, 'touchend', 120, 300, false)
    el.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true }))
  })
  act(() => el.focus())
}

describe('変換の終わりを待っている間（字が消える・欄が閉じる前）にしたこと', () => {
  it('Routine List: 人がその欄を押して戻った時は、その場で空にして続けて打てる（後から消さない。書きかけにも入る）', async () => {
    const { history } = await openTop('/week/2026-11-08')
    await openList('routine')
    const input = field('routine')
    composeHeld(input, 'さんぽ')
    act(() => history.flick(1))
    expect(input.value).toBe('さんぽ')
    await userFocus(input)
    expect(input.value).toBe('')
    fireEvent.change(input, { target: { value: 'よむ' } })
    await wait(400)
    expect(input.value).toBe('よむ')
    expect(document.activeElement).toBe(input)
    expect(localStorage.getItem(draftKey('routine'))).toBe('よむ')
  })

  it('Routine List: 空のかたまりの「＋」を押して欄へ戻った時も、人が戻ったのと同じ（その場で空にして、フォーカスは欄のまま続けて打てる）', async () => {
    const { history } = await openTop('/week/2026-11-08')
    await openList('routine')
    const input = field('routine')
    composeHeld(input, 'さんぽ')
    act(() => history.flick(1))
    const plus = screen.getByTestId(listTestIds.routineGroupAdd('weekly'))
    await act(async () => {
      pointer(plus, 'pointerdown', 120, 300, 65)
      pointer(plus, 'pointerup', 120, 300, 65)
      fireEvent.click(plus)
    })
    expect(document.activeElement).toBe(input)
    expect(input.value).toBe('')
    fireEvent.change(input, { target: { value: 'よむ' } })
    await wait(400)
    expect(input.value).toBe('よむ')
    expect(document.activeElement).toBe(input)
  })

  it('Task List: チップ（［締め切り日］の「今日」）を選んだ時は、先に欄を空にし、選んだチップは後から消さない（その後に欄を押して打っても残る）', async () => {
    const { history } = await openTop('/week/2026-11-08')
    await openList('task')
    const input = field('task')
    composeHeld(input, 'めいし')
    act(() => history.flick(1))
    fireEvent.click(screen.getByTestId(listTestIds.taskChip('due')))
    fireEvent.click(screen.getByRole('menuitem', { name: '今日' }))
    expect(input.value).toBe('')
    const chip = screen.getByTestId(listTestIds.taskChip('due')).textContent
    expect(chip).not.toBe('締め切り日')
    await wait(400)
    await userFocus(input)
    fireEvent.change(input, { target: { value: 'でんわ' } })
    await wait(DRAFT_WAIT)
    expect(screen.getByTestId(listTestIds.taskChip('due')).textContent).toBe(chip)
    const saved = JSON.parse(localStorage.getItem(draftKey('task')) ?? 'null')
    expect(saved?.text).toBe('でんわ')
    expect(saved?.due).not.toBeNull()
  })

  it('Routine List: ［足す］を押しても、捨てた字は足さない', async () => {
    const { history } = await openTop('/week/2026-11-08')
    await openList('routine')
    const input = field('routine')
    composeHeld(input, 'さんぽ')
    act(() => history.flick(1))
    const add = screen.getByTestId(listTestIds.add('routine'))
    await act(async () => {
      pointer(add, 'pointerdown', 120, 300, 64)
      pointer(add, 'pointerup', 120, 300, 64)
      fireEvent.click(add)
    })
    expect(Object.values(getData().routines)).toHaveLength(0)
    await wait(400)
    expect(Object.values(getData().routines)).toHaveLength(0)
    expect(input.value).toBe('')
  })

  it('すばやく足す: 待っている間に画面が外した（ほかの日の「＋」を押した）時も、打った字は捨てる（書きかけも消す）', async () => {
    const { history } = await openTop('/week/2026-11-08')
    fireEvent.click(screen.getByTestId(testIds.weekAdd('2026-11-12', 'work')))
    composeHeld(quick()!, 'かいぎ')
    await wait(DRAFT_WAIT)
    expect(readLocal(quickDraftKey('2026-11-12', 'work'))).toBe('かいぎ')
    act(() => history.flick(1))
    expect(quick()).not.toBeNull()
    fireEvent.click(screen.getByTestId(testIds.weekAdd('2026-11-13', 'work')))
    expect(quick()!.getAttribute('aria-label')).toContain('11/13')
    await wait(400)
    expect(readLocal(quickDraftKey('2026-11-12', 'work'))).toBeNull()
    expect(titles()).toEqual(['見積もりの返事'])
  })

  it('すばやく足す: 人が入力欄を押して戻っても閉じるのは替わらない（その後に外を押しても足さない。書きかけも消す）', async () => {
    const { history } = await openTop('/week/2026-11-08')
    fireEvent.click(screen.getByTestId(testIds.weekAdd('2026-11-12', 'work')))
    const q = quick()!
    composeHeld(q, 'かいぎ')
    act(() => history.flick(1))
    await userFocus(q)
    await tap(screen.getByTestId(testIds.calAdd), 0, 73)
    await wait(400)
    expect(quick()).toBeNull()
    expect(titles()).toEqual(['見積もりの返事'])
    expect(readLocal(quickDraftKey('2026-11-12', 'work'))).toBeNull()
  })

  it('すばやく足す: 外を押して閉じると決めて待っている間に画面が外した（すぐ離したほかの日の「＋」）時も、見えている字を1回だけ足す', async () => {
    await openTop('/week/2026-11-08')
    fireEvent.click(screen.getByTestId(testIds.weekAdd('2026-11-12', 'work')))
    composeHeld(quick()!, 'かいぎ')
    await tap(screen.getByTestId(testIds.weekAdd('2026-11-13', 'work')), 0, 74)
    expect(quick()!.getAttribute('aria-label')).toContain('11/13')
    expect(titles().filter((t) => t === 'かいぎ')).toHaveLength(1)
    await wait(400)
    expect(titles().filter((t) => t === 'かいぎ')).toHaveLength(1)
  })

  it('すばやく足す: 外を押して閉じると決めて待っている間に端からのフリックが来たら、足さずに閉じる（書きかけも消す）', async () => {
    const { history } = await openTop('/week/2026-11-08')
    fireEvent.click(screen.getByTestId(testIds.weekAdd('2026-11-12', 'work')))
    const q = quick()!
    composeHeld(q, 'かいぎ')
    await wait(DRAFT_WAIT)
    await tap(document.body, 0, 75)
    expect(q.isConnected).toBe(true)
    act(() => history.flick(1))
    await wait(400)
    expect(quick()).toBeNull()
    expect(titles()).toEqual(['見積もりの返事'])
    expect(readLocal(quickDraftKey('2026-11-12', 'work'))).toBeNull()
  })

  it('すばやく足す: 閉じるのを待っている間に人が入力欄を押して戻り Esc を押しても、入力欄は変換が終わるまで外さない', async () => {
    const { history } = await openTop('/week/2026-11-08')
    fireEvent.click(screen.getByTestId(testIds.weekAdd('2026-11-12', 'work')))
    const q = quick()!
    composeHeld(q, 'かいぎ')
    act(() => history.flick(1))
    await userFocus(q)
    fireEvent.keyDown(q, { key: 'Escape' })
    expect(q.isConnected).toBe(true)
    await wait(400)
    expect(quick()).toBeNull()
    expect(titles()).toEqual(['見積もりの返事'])
  })

  it('すばやく足す: 変換の途中に外を押した指でなぞってスクロールした時は、押した時に外した入力欄へ戻し、閉じず足さない（変換の終わりが来なくても）', async () => {
    await openTop('/week/2026-11-08')
    fireEvent.click(screen.getByTestId(testIds.weekAdd('2026-11-12', 'work')))
    const q = quick()!
    composeHeld(q, 'かいぎ')
    const plus = screen.getByTestId(testIds.calAdd)
    await act(async () => {
      pointer(plus, 'pointerdown', 120, 120, 76)
      touch(plus, 'touchstart', 120, 120, true)
    })
    expect(document.activeElement).not.toBe(q)
    await act(async () => {
      pointer(plus, 'pointercancel', 120, 160, 76)
      touch(plus, 'touchend', 120, 220, false)
    })
    expect(document.activeElement).toBe(q)
    await wait(400)
    expect(quick()).toBe(q)
    expect(q.value).toBe('かいぎ')
    expect(titles()).toEqual(['見積もりの返事'])
  })

  it('見えている物を戻す所（keepOnScreen）は、欄の字が消えて縮んだ後に測る（記録の type-cancel-keep も、その後）', async () => {
    setSwipeLogEnabled(true)
    disposers.push(() => setSwipeLogEnabled(false))
    const seen: string[] = []
    vi.spyOn(keepOnScreen, 'measureKeep').mockImplementation((el) => () => {
      seen.push((el as HTMLTextAreaElement).value)
      return { moved: 6 } as keepOnScreen.Kept
    })
    const { history } = await openTop('/week/2026-11-08')
    await openList('routine')
    const input = field('routine')
    composeHeld(input, 'さんぽ')
    act(() => history.flick(1))
    await frame()
    await frame()
    expect(seen).toEqual([])
    expect(swipeLogText()).not.toContain('type-cancel-keep')
    await wait(400)
    expect(seen).toEqual([''])
    expect(swipeLogText()).toContain('type-cancel-keep')
  })

  it('見えている物を戻す所（keepOnScreen）: 変換の終わりを待っている間に続けて払ってそのリストをその場で畳んだ時は、やめた時に測った分を後から当てない（ページを動かさない。type-cancel-keep も控えない）', async () => {
    setSwipeLogEnabled(true)
    disposers.push(() => setSwipeLogEnabled(false))
    const kept: number[] = []
    vi.spyOn(keepOnScreen, 'measureKeep').mockImplementation(() => () => {
      kept.push(69)
      return { moved: 69 } as keepOnScreen.Kept
    })
    const { history } = await openTop('/week/2026-11-08')
    await openList('routine')
    composeHeld(field('routine'), 'さんぽ')
    act(() => history.flick(1))
    expect(useStackedLists.getState().collapsed.routine).toBe(false)
    act(() => history.flick(1))
    expect(useStackedLists.getState().collapsed.routine).toBe(true)
    await wait(400)
    await frame()
    expect(kept).toEqual([])
    expect(swipeLogText()).not.toContain('type-cancel-keep')
  })

  it.each(['routine', 'task', 'favorite'] as const)(
    '%s: 待っている間に、次の払う指がその欄の上から始まった（pointerdown・touchstart だけ。払いなので mousedown は来ない）後に WebKit が戻したフォーカスも、人が戻したのではない（捨てた字は戻らず、書きかけにも入らず、フォーカスもまた外す）',
    async (list) => {
      const ime = webkit({ lateMs: 120 })
      const { history } = await openTop('/week/2026-11-08')
      await openList(list)
      const input = field(list)
      expect(compose(ime, input, 'さんぽ')).toBe(true)
      act(() => history.flick(1))
      await act(async () => {
        pointer(input, 'pointerdown', 40, 300, 64)
        touch(input, 'touchstart', 40, 300, true)
      })
      await wait(300)
      expect(ime.refocused()).toBe(1)
      expect(input.value).toBe('')
      expect(document.activeElement).not.toBe(input)
      expect(localStorage.getItem(draftKey(list))).toBeNull()
      expect(ime.stuck()).toBe(false)
    },
  )
})
