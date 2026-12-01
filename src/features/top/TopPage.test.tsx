// トップ画面（docs/SPEC.md の 3.1〜3.7）: ヘッダー、L の並べ方（カレンダーの領域と右の列）、S・M の積み方と切り替えの列、
// 右の列の3つのリストの見出し・畳む・入力欄、カレンダーの行き先と操作の列（#/ の置き換え・モードの切り替えも ‹ › 今日 も積まずに
// 置き換える（3.1）・見ている日を引き継ぐ・lastMode）、MIM の仮の画面への切り替え。S・M の表示中（切り替えの列の下線）の決め方
// （見えている高さ・打っていた所に留める・画面の端に指を置いている間は決め直さない。3.5）は、区切りの位置を仮に決めて確かめる
import { act, cleanup, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { createMemoryRouter, RouterProvider } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { routes } from '../../App'
import { installEdgeFlick } from '../../history/edgeFlick'
import {
  DEFAULT_PREFS,
  initialCalendarUi,
  PREFS_KEY,
  useCalendarUi,
  usePrefs,
  useStackedLists,
  useToasts,
  type PaneKey,
} from '../../store/uiStore'
import { getData } from '../../store/appStore'
import { useSync } from '../../sync/controller'
import { resizeObserved } from '../../test/renderCalendar'
import { setTestWidth, TEST_WIDTHS } from '../../test/width'
import { resetListDraftsForTests } from '../lists/common/listDraft'
import { draftKey } from '../lists/common/listInputModel'
import { ListSection } from '../lists/common/ListSection'
import { RoutineAllButton } from '../lists/routine/RoutineAllToggle'
import { holdShown } from './stackedFold'

const saved = () => JSON.parse(localStorage.getItem(PREFS_KEY) ?? 'null') as { collapsed?: Record<string, unknown> } | null

/** 行き先（配列なら履歴を並べて最後の物）を開く */
function renderAt(path: string | string[], width: number = TEST_WIDTHS.L) {
  setTestWidth(width)
  const entries = Array.isArray(path) ? path : [path]
  const router = createMemoryRouter(routes, { initialEntries: entries, initialIndex: entries.length - 1 })
  render(<RouterProvider router={router} />)
  return router
}

beforeEach(() => {
  // 今日は 2026年11月10日（火）
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date(2026, 10, 10, 9, 0))
  localStorage.clear()
  usePrefs.setState(DEFAULT_PREFS)
  useStackedLists.setState({ collapsed: { routine: true, task: true, favorite: true }, shown: 'calendar', layout: null })
  resetListDraftsForTests()
  useToasts.setState({ toasts: [] })
  useCalendarUi.setState(initialCalendarUi())
  useSync.setState({
    auth: 'signedIn',
    user: { uid: 'u1', name: 'テスト', email: 'test@example.com' },
    busy: false,
    error: null,
    owner: 'ok',
    ownerSeen: true,
    accountMismatch: null,
  })
  Element.prototype.scrollIntoView = vi.fn()
})

afterEach(() => {
  cleanup()
  vi.useRealTimers()
})

describe('ヘッダー（3.3）', () => {
  it('左に DS のアイコンと名前、右に 設定の歯車 → いちばん右に［MIM］', () => {
    renderAt('/')
    const header = screen.getByTestId('app-header')
    const brand = within(header).getByTestId('brand')
    expect(brand.getAttribute('href')).toBe('/')
    expect(brand.textContent).toContain('Diary Studio')
    expect(brand.querySelector('img')?.getAttribute('src')).toBe('./icon.svg')
    const items = Array.from(header.children)
    expect(items.at(-1)).toBe(screen.getByTestId('open-mim'))
    expect(items.at(-2)).toBe(screen.getByTestId('open-settings'))
    expect(screen.getByTestId('open-settings').getAttribute('href')).toBe('/settings')
    expect(screen.getByTestId('open-mim').getAttribute('aria-pressed')).toBe('false')
    expect(screen.getByTestId('open-mim').textContent).toBe('MIM')
  })

  it('［MIM］で MIM の仮の画面を開き（押した状態）、もう一度押すと閉じて前の画面へ戻る', async () => {
    const user = userEvent.setup()
    const router = renderAt('/')
    await user.click(screen.getByTestId('open-mim'))
    expect(router.state.location.pathname).toBe('/mim')
    expect(screen.getByTestId('open-mim').getAttribute('aria-pressed')).toBe('true')
    expect(within(screen.getByTestId('calendar-area')).getByTestId('mim-placeholder').textContent).toContain('段階4')
    // L は右の列がそのまま
    expect(screen.getByTestId('side-column')).toBeTruthy()
    await user.click(screen.getByTestId('open-mim'))
    // トップ #/ は開いた時にマンスリーの今月へ置き換わっているので、そこへ戻る
    expect(router.state.location.pathname).toBe('/month/2026-11')
    expect(screen.getByTestId('calendar')).toBeTruthy()
  })

  it('MIM の［‹ カレンダーに戻る］: カレンダーから開いた時は1つ前へ、直接開いた時はトップへ置き換える', async () => {
    const user = userEvent.setup()
    const router = renderAt('/')
    await user.click(screen.getByTestId('open-mim'))
    await user.click(screen.getByTestId('mim-back'))
    expect(router.state.location.pathname).toBe('/month/2026-11')
    expect(router.state.historyAction).toBe('POP')
    cleanup()

    // 直接開いた時はトップ #/ へ置き換え、トップは前回のモードの今日を含む期間へ置き換わる
    const direct = renderAt('/mim')
    await user.click(screen.getByTestId('mim-back'))
    expect(direct.state.location.pathname).toBe('/month/2026-11')
    expect(direct.state.historyAction).toBe('REPLACE')
  })

  it('MIM は4つのモードの行き先から開いても［‹ カレンダーに戻る］で1つ前のモード・期間へ戻る（FRAME-007）', async () => {
    const user = userEvent.setup()
    const router = renderAt('/week/2026-11-15')
    await user.click(screen.getByTestId('open-mim'))
    await user.click(screen.getByTestId('mim-back'))
    expect(router.state.location.pathname).toBe('/week/2026-11-15')
    expect(router.state.historyAction).toBe('POP')
  })
})

describe('L の並べ方（3.4）', () => {
  it('左にカレンダーの領域、右の列に Routine → Task → Favorite。切り替えの列は出さない', () => {
    renderAt('/')
    expect(screen.getByTestId('top-page').getAttribute('data-width')).toBe('L')
    expect(screen.getByTestId('calendar-area')).toBeTruthy()
    const side = screen.getByTestId('side-column')
    const lists = Array.from(side.querySelectorAll('[data-list]')).map((el) => el.getAttribute('data-list'))
    expect(lists).toEqual(['routine', 'task', 'favorite'])
    expect(screen.queryByTestId('top-switcher')).toBeNull()
  })

  it('リストの見出し: 英語の名前・小さな日本語・まだ済んでいない数・山形。入力欄は開いている間いつも出す', () => {
    renderAt('/')
    const task = screen.getByTestId('list-task')
    expect(within(task).getByRole('heading', { level: 2 }).textContent).toBe('Task Listタスク')
    expect(within(task).getByTestId('list-task-count').textContent).toContain('0')
    expect(within(task).getByTestId('list-task-fold').getAttribute('aria-expanded')).toBe('true')
    expect(within(task).getByPlaceholderText('タスクを入れる…')).toBeTruthy()
    expect(screen.getByPlaceholderText('ルーチンを足す…')).toBeTruthy()
    expect(screen.getByPlaceholderText('気になったことを入れる…')).toBeTruthy()
  })

  it('畳む・開く（山形でも見出しでも）。L の畳んだ状態は端末ごとに覚える', async () => {
    const user = userEvent.setup()
    renderAt('/')
    await user.click(screen.getByTestId('list-task-fold'))
    const task = screen.getByTestId('list-task')
    expect(task.getAttribute('data-collapsed')).toBe('true')
    expect(screen.getByTestId('list-task-body').className).toContain('is-closed')
    expect(saved()?.collapsed).toMatchObject({ task: true, routine: false, favorite: false })
    // 見出しを押しても開く
    await user.click(within(task).getByText('Task List'))
    expect(task.getAttribute('data-collapsed')).toBe('false')
    expect(saved()?.collapsed).toMatchObject({ task: false })
  })

  it('Routine List の［すべて開く／畳む］は、畳む種類のかたまりが無い間（段階0）は出さない', () => {
    renderAt('/')
    expect(within(screen.getByTestId('list-routine')).getByRole('heading', { level: 2 })).toBeTruthy()
    expect(screen.queryByTestId('routine-toggle-all')).toBeNull()
  })

  it('Routine List の［すべて畳む］／［すべて開く］で種類ごとのかたまりを切り替える（見出しは畳まない）', async () => {
    const user = userEvent.setup()
    // 種類のかたまりがある時（見出しの右に置く物。ルーチンのあるかたまりを数えて出すのは routine/RoutineAllToggle）
    render(
      <ListSection list="routine" stacked={false} count={0} headerExtra={<RoutineAllButton />}>
        {null}
      </ListSection>,
    )
    const toggle = screen.getByTestId('routine-toggle-all')
    expect(toggle.textContent).toBe('すべて畳む')
    await user.click(toggle)
    expect(Object.values(usePrefs.getState().collapsed.routineGroups)).toEqual([true, true, true, true, true])
    expect(screen.getByTestId('routine-toggle-all').textContent).toBe('すべて開く')
    expect(screen.getByTestId('list-routine').getAttribute('data-collapsed')).toBe('false')
    await user.click(screen.getByTestId('routine-toggle-all'))
    expect(Object.values(usePrefs.getState().collapsed.routineGroups)).toEqual([false, false, false, false, false])
  })

  it('入力欄で Enter を押すと、そのリストに足し（Favorite List は PC の Enter）、欄と書きかけを空にする（お知らせは出さない）', async () => {
    const user = userEvent.setup()
    renderAt('/')
    const input = screen.getByTestId('list-favorite-input') as HTMLTextAreaElement
    await user.type(input, 'あれを見る')
    await vi.waitFor(() => expect(localStorage.getItem(draftKey('favorite'))).toBe('あれを見る'))
    await user.keyboard('{Enter}')
    expect(input.value).toBe('')
    expect(Object.values(getData().favorites).map((f) => f.text)).toEqual(['あれを見る'])
    expect(useToasts.getState().toasts).toEqual([])
    expect(localStorage.getItem(draftKey('favorite'))).toBeNull()
  })
})

describe('カレンダーの行き先（3.1・6.13・7.12）', () => {
  it('トップ #/ は、前回のモード（初めはマンスリー）の今日を含む期間へ置き換える（FRAME-001・282）', () => {
    const router = renderAt('/')
    expect(router.state.location.pathname).toBe('/month/2026-11')
    expect(router.state.historyAction).toBe('REPLACE')
    expect(screen.getByTestId('view-month')).toBeTruthy()
    cleanup()

    usePrefs.setState({ lastMode: 'week' })
    const week = renderAt('/')
    expect(week.state.location.pathname).toBe('/week/2026-11-08')
    expect(screen.getByTestId('view-week')).toBeTruthy()
  })

  it.each([
    ['/year/abc', '/year/2026'],
    ['/month/2026-13', '/month/2026-11'],
    ['/day/2026-02-30', '/day/2026-11-10'],
  ])('日付の形が正しくない %s は、同じモードの今日を含む期間 %s へ置き換える（FRAME-017）', (path, to) => {
    const router = renderAt(path)
    expect(router.state.location.pathname).toBe(to)
    expect(router.state.historyAction).toBe('REPLACE')
  })

  it('#/week/ の日付が日曜でない時は、その日を見ている日にしてその週の日曜へ置き換える（「日」でその日。FRAME-018）', async () => {
    const user = userEvent.setup()
    const router = renderAt('/week/2026-11-12')
    expect(router.state.location.pathname).toBe('/week/2026-11-08')
    await user.click(screen.getByTestId('cal-mode-day'))
    expect(router.state.location.pathname).toBe('/day/2026-11-12')
  })

  it('知らない行き先（#/month だけ・#/month/2026-11/x）は「見つかりません」', () => {
    renderAt('/month')
    expect(screen.queryByTestId('top-page')).toBeNull()
    cleanup()
    renderAt('/month/2026-11/x')
    expect(screen.queryByTestId('top-page')).toBeNull()
  })

  it('モードを替えても履歴に積まずに置き換え、見ている日を引き継ぐ（11/10 → 週 11/8〜 → 年 2026 → 日 11/10）。「戻る」で前のモードへは戻らない（3.1）', async () => {
    const user = userEvent.setup()
    const router = renderAt(['/settings', '/month/2026-11'])
    await user.click(screen.getByTestId('cal-mode-week'))
    expect(router.state.location.pathname).toBe('/week/2026-11-08')
    expect(router.state.historyAction).toBe('REPLACE')
    await user.click(screen.getByTestId('cal-mode-year'))
    expect(router.state.location.pathname).toBe('/year/2026')
    await user.click(screen.getByTestId('cal-mode-day'))
    expect(router.state.location.pathname).toBe('/day/2026-11-10')
    expect(router.state.historyAction).toBe('REPLACE')
    // 「戻る」はカレンダーの前の履歴へ（前のモードは残っていない）
    await act(() => router.navigate(-1))
    expect(router.state.location.pathname).toBe('/settings')
  })

  it('‹ › ［今日］も置き換える（FRAME-016）。月をまたぐと見ている日は月末にそろえる', async () => {
    const user = userEvent.setup()
    const router = renderAt(['/settings', '/day/2027-01-31'])
    await user.click(screen.getByTestId('cal-mode-month'))
    expect(router.state.location.pathname).toBe('/month/2027-01')
    await user.click(screen.getByTestId('cal-next'))
    expect(router.state.location.pathname).toBe('/month/2027-02')
    expect(router.state.historyAction).toBe('REPLACE')
    // 見ている日は 2/28（1/31 → › → 2/28。FRAME-072）
    await user.click(screen.getByTestId('cal-mode-day'))
    expect(router.state.location.pathname).toBe('/day/2027-02-28')
    await user.click(screen.getByTestId('cal-next'))
    await user.click(screen.getByTestId('cal-next'))
    await user.click(screen.getByTestId('cal-today'))
    expect(router.state.location.pathname).toBe('/day/2026-11-10')
    expect(router.state.historyAction).toBe('REPLACE')
    await act(() => router.navigate(-1))
    expect(router.state.location.pathname).toBe('/settings')
  })

  it('月・年の行き先へ移った時、覚えている日が期間に無ければ今日、それも無ければ1日を見ている日にする（D02）', async () => {
    const user = userEvent.setup()
    const router = renderAt(['/month/2026-10', '/day/2026-11-10'])
    // 10月の中に覚えている日（11/10）も今日も無いので、10月1日
    await act(() => router.navigate(-1))
    expect(router.state.location.pathname).toBe('/month/2026-10')
    await user.click(screen.getByTestId('cal-mode-day'))
    expect(router.state.location.pathname).toBe('/day/2026-10-01')
    await user.click(screen.getByTestId('cal-mode-week'))
    expect(router.state.location.pathname).toBe('/week/2026-09-27')
  })

  it('描いたモードを lastMode に書く（行き先を直接開いた時・「戻る」で戻った時も。FRAME-261）', async () => {
    const router = renderAt('/week/2026-11-08')
    expect(usePrefs.getState().lastMode).toBe('week')
    expect(JSON.parse(localStorage.getItem(PREFS_KEY) ?? '{}').lastMode).toBe('week')
    await act(() => router.navigate('/year/2026'))
    expect(usePrefs.getState().lastMode).toBe('year')
    await act(() => router.navigate(-1))
    expect(usePrefs.getState().lastMode).toBe('week')
  })

  it('左のアイコンと名前: カレンダーからは前回のモードの今日を含む期間へ置き換え、設定からは積む（FRAME-029・D05）', async () => {
    const user = userEvent.setup()
    const router = renderAt('/week/2026-12-06')
    await user.click(screen.getByTestId('brand'))
    expect(router.state.location.pathname).toBe('/week/2026-11-08')
    expect(router.state.historyAction).toBe('REPLACE')
    // 見ている日も今日（日へ替えると 11/10）
    await user.click(screen.getByTestId('cal-mode-day'))
    expect(router.state.location.pathname).toBe('/day/2026-11-10')
    await user.click(screen.getByTestId('open-settings'))
    // 設定の画面は開いた時に読み込む（読み込むまではトップの画面のまま）
    await screen.findByTestId('app-settings')
    await user.click(screen.getByTestId('brand'))
    expect(router.state.location.pathname).toBe('/day/2026-11-10')
    await act(() => router.navigate(-1))
    expect(router.state.location.pathname).toBe('/settings')
  })
})

describe('カレンダーの操作の列（3.7）', () => {
  const numeral = () => screen.getByTestId('cal-numeral').textContent
  const period = () => screen.getByTestId('cal-period').textContent
  const hidden = (id: string) => screen.getByTestId(id).className.includes('cal-tool-hidden')

  it('初めは前回のモード（マンスリー）: 大きな数字 11、NOV・2026。［休み］［＋ 登録］［Task View］を出す', () => {
    renderAt('/')
    expect(numeral()).toBe('11')
    expect(period()).toContain('NOV')
    expect(period()).toContain('2026年11月')
    expect(screen.getByTestId('cal-mode-month').getAttribute('aria-pressed')).toBe('true')
    expect([hidden('cal-off'), hidden('cal-add'), hidden('cal-taskview')]).toEqual([false, false, false])
    expect(screen.getByTestId('calendar-month').getAttribute('data-rows')).toBe('5')
  })

  it('モードを替えると表記・出すボタン・モードの画面が替わる（無いボタンは消すが場所は残す）。最後のモードを覚える', async () => {
    const user = userEvent.setup()
    renderAt('/')
    await user.click(screen.getByTestId('cal-mode-year'))
    expect(numeral()).toBe('2026')
    expect(period()).toContain('YEAR')
    expect([hidden('cal-off'), hidden('cal-add'), hidden('cal-taskview')]).toEqual([true, true, false])
    expect(screen.getByTestId('view-year')).toBeTruthy()
    expect(screen.getByTestId('calendar').getAttribute('data-mode')).toBe('year')
    await user.click(screen.getByTestId('cal-mode-week'))
    expect(numeral()).toBe('11')
    expect(period()).toContain('11.08–11.14')
    expect([hidden('cal-off'), hidden('cal-add'), hidden('cal-taskview')]).toEqual([true, false, true])
    expect(screen.getByTestId('view-week')).toBeTruthy()
    await user.click(screen.getByTestId('cal-mode-day'))
    expect(numeral()).toBe('10')
    expect(period()).toContain('TUE')
    expect(period()).toContain('NOV 2026')
    expect([hidden('cal-off'), hidden('cal-add'), hidden('cal-taskview')]).toEqual([true, false, true])
    expect(usePrefs.getState().lastMode).toBe('day')
    expect(screen.getByTestId('view-day')).toBeTruthy()
    expect(screen.queryByTestId('view-week')).toBeNull()
  })

  it('‹ › でそのモードの期間を移り、［今日］で今日を含む期間へ戻る', async () => {
    const user = userEvent.setup()
    renderAt('/')
    await user.click(screen.getByTestId('cal-next'))
    expect(numeral()).toBe('12')
    expect(period()).toContain('DEC')
    await user.click(screen.getByTestId('cal-prev'))
    await user.click(screen.getByTestId('cal-prev'))
    expect(numeral()).toBe('10')
    await user.click(screen.getByTestId('cal-today'))
    expect(numeral()).toBe('11')
    expect(screen.getByTestId('cal-prev').getAttribute('aria-label')).toBe('前の月')
  })

  it('［休み］で休みを付ける状態に入り（押した状態）、もう一度押すと終わる。マンスリーを離れると終わる（9.5・D30）', async () => {
    const user = userEvent.setup()
    renderAt('/month/2026-11')
    const off = () => screen.getByTestId('cal-off')
    await user.click(off())
    expect(useCalendarUi.getState().offMode).toBe(true)
    expect(off().getAttribute('aria-pressed')).toBe('true')
    await user.click(off())
    expect(useCalendarUi.getState().offMode).toBe(false)
    expect(off().getAttribute('aria-pressed')).toBe('false')
    // ‹ › ［今日］では続き、モードを替えると終わる
    await user.click(off())
    await user.click(screen.getByTestId('cal-next'))
    await user.click(screen.getByTestId('cal-today'))
    expect(useCalendarUi.getState().offMode).toBe(true)
    await user.click(screen.getByTestId('cal-mode-week'))
    expect(useCalendarUi.getState().offMode).toBe(false)
  })

  it('休みを付ける状態は、「戻る」でほかのモードへ戻った時・MIM を開いた時も終わる（D30）', async () => {
    const user = userEvent.setup()
    const router = renderAt(['/week/2026-11-08', '/month/2026-11'])
    await user.click(screen.getByTestId('cal-off'))
    await act(() => router.navigate(-1))
    expect(useCalendarUi.getState().offMode).toBe(false)
    await act(() => router.navigate(1))
    await user.click(screen.getByTestId('cal-off'))
    await user.click(screen.getByTestId('open-mim'))
    expect(useCalendarUi.getState().offMode).toBe(false)
  })

  it('［＋ 登録］で登録の画面を開く（開始日はデイリーではその日、ほかは今日。区分は仕事）。［Task View］はまだ作っていない段階を知らせる', async () => {
    const user = userEvent.setup()
    const router = renderAt('/month/2026-12')
    await user.click(screen.getByTestId('cal-add'))
    expect(router.state.location.state).toMatchObject({
      sheet: { kind: 'register', init: { start: '2026-11-10', kind: 'work' } },
    })
    expect(screen.getByTestId('item-sheet').getAttribute('data-kind')).toBe('work')
    await user.click(screen.getByTestId('modal-close'))
    expect(screen.queryByTestId('item-sheet')).toBeNull()
    await user.click(screen.getByTestId('cal-mode-day'))
    expect(router.state.location.pathname).toBe('/day/2026-12-01')
    await user.click(screen.getByTestId('cal-add'))
    expect(router.state.location.state).toMatchObject({ sheet: { kind: 'register', init: { start: '2026-12-01' } } })
    await user.click(screen.getByTestId('modal-close'))
    await user.click(screen.getByTestId('cal-mode-month'))
    await user.click(screen.getByTestId('cal-taskview'))
    expect(useToasts.getState().toasts.map((t) => t.message)).toEqual(['Task View は段階4で作ります'])
  })

  it('今日の日付に印を付ける（マンスリーのマス目）', () => {
    renderAt('/')
    const marks = screen.getByTestId('calendar-month').querySelectorAll('.today-mark')
    expect(Array.from(marks).map((m) => m.textContent)).toEqual(['10'])
  })
})

describe('S・M の並べ方（3.5・3.6）', () => {
  it.each([
    ['S', TEST_WIDTHS.S],
    ['M', TEST_WIDTHS.M],
  ])('%s: 切り替えの列（カレンダー｜Routine｜Task｜Favorite）と、カレンダー → Routine → Task → Favorite の積み', (cls, width) => {
    renderAt('/', width)
    expect(screen.getByTestId('top-page').getAttribute('data-width')).toBe(cls)
    const names = Array.from(screen.getByTestId('top-switcher').querySelectorAll('button')).map(
      (b) => b.querySelector('.top-switcher-name')?.textContent,
    )
    expect(names).toEqual(['カレンダー', 'Routine', 'Task', 'Favorite'])
    const order = Array.from(screen.getByTestId('top-page').querySelectorAll('.top-pane')).map(
      (el) => el.getAttribute('data-list') ?? 'calendar',
    )
    expect(order).toEqual(['calendar', 'routine', 'task', 'favorite'])
    expect(screen.queryByTestId('side-column')).toBeNull()
  })

  it('3つのリストは畳んだ状態で始まる（L で開いていても）。開いた・畳んだは端末に覚えない', async () => {
    const user = userEvent.setup()
    renderAt('/', TEST_WIDTHS.S)
    for (const key of ['routine', 'task', 'favorite']) {
      expect(screen.getByTestId(`list-${key}`).getAttribute('data-collapsed')).toBe('true')
    }
    await user.click(screen.getByTestId('list-routine-fold'))
    expect(screen.getByTestId('list-routine').getAttribute('data-collapsed')).toBe('false')
    expect(useStackedLists.getState().collapsed.routine).toBe(false)
    // 端末に覚える L の状態（初めは開いている）は変えず、保存もしない
    expect(usePrefs.getState().collapsed.routine).toBe(false)
    expect(localStorage.getItem(PREFS_KEY)).toBeNull()
  })

  it('切り替えの列で畳んでいるリストを押すと、開いてからその先頭へスクロールし、押した物を表示中にする', async () => {
    const user = userEvent.setup()
    renderAt('/', TEST_WIDTHS.S)
    await user.click(screen.getByTestId('top-jump-task'))
    expect(screen.getByTestId('list-task').getAttribute('data-collapsed')).toBe('false')
    expect(screen.getByTestId('list-routine').getAttribute('data-collapsed')).toBe('true')
    expect(screen.getByTestId('top-jump-task').getAttribute('aria-current')).toBe('true')
    expect(screen.getByTestId('top-jump-calendar').getAttribute('aria-current')).toBeNull()
    await vi.waitFor(() => expect(Element.prototype.scrollIntoView).toHaveBeenCalled())
    expect(document.activeElement?.textContent).toBe('Task Listタスク')
  })

  it('S の MIM は全面（切り替えの列とリストを隠す）。M はカレンダーの区切りが MIM に替わり、リストと切り替えの列は残す', () => {
    renderAt('/mim', TEST_WIDTHS.S)
    expect(screen.getByTestId('mim-placeholder')).toBeTruthy()
    expect(screen.queryByTestId('top-switcher')).toBeNull()
    expect(screen.queryByTestId('list-task')).toBeNull()
    cleanup()

    renderAt('/mim', TEST_WIDTHS.M)
    expect(within(screen.getByTestId('calendar-area')).getByTestId('mim-placeholder')).toBeTruthy()
    expect(screen.getByTestId('top-switcher')).toBeTruthy()
    expect(screen.getByTestId('list-task')).toBeTruthy()
  })
})

describe('S・M の表示中（切り替えの列の下線。3.5）: 見えている高さ・打っていた所に留める・端に指を置いている間', () => {
  type Rects = Partial<Record<PaneKey, [number, number]>>
  const PANE_ORDER: PaneKey[] = ['calendar', 'routine', 'task', 'favorite']
  /** 今の区切りの縦の位置（画面の上からの [上, 下]） */
  let rects: Rects = {}
  const restores: (() => void)[] = []
  afterEach(() => {
    for (const r of restores.splice(0)) r()
    vi.restoreAllMocks()
  })

  /** 画面の高さ（956）・切り替えの列の下の端（92）・区切りの位置を仮に決める（jsdom は 0） */
  function fakeLayout(initial: Rects) {
    rects = initial
    const inner = Object.getOwnPropertyDescriptor(window, 'innerHeight')
    Object.defineProperty(window, 'innerHeight', { configurable: true, value: 956 })
    restores.push(() => {
      if (inner) Object.defineProperty(window, 'innerHeight', inner)
    })
    const switcher = screen.getByTestId('top-switcher')
    vi.spyOn(switcher, 'getBoundingClientRect').mockImplementation(() => ({ top: 52, bottom: 92, height: 40 }) as DOMRect)
    const panes = Array.from(screen.getByTestId('top-page').querySelectorAll<HTMLElement>('.top-pane'))
    panes.forEach((el, i) => {
      const key = PANE_ORDER[i]
      vi.spyOn(el, 'getBoundingClientRect').mockImplementation(() => {
        const [top, bottom] = rects[key] ?? [0, 0]
        return { top, bottom, height: bottom - top, y: top, x: 0, left: 0, right: 0, width: 0 } as DOMRect
      })
    })
  }

  /** 次の描画まで待つ（表示中は次の描画の前に決める） */
  const frame = () =>
    act(async () => {
      await new Promise((r) => requestAnimationFrame(() => r(null)))
    })
  const scrolled = async () => {
    act(() => {
      window.dispatchEvent(new Event('scroll'))
    })
    await frame()
  }
  /** 下線のある所（aria-current） */
  const underlined = () => PANE_ORDER.filter((k) => screen.getByTestId(`top-jump-${k}`).getAttribute('aria-current') === 'true')

  /** 指の出来事（jsdom には Touch が無いので、座標だけを持たせる） */
  function touch(type: string, x: number, y: number, down: boolean) {
    const ev = new Event(type, { bubbles: true, cancelable: true })
    const point = { clientX: x, clientY: y }
    Object.defineProperty(ev, 'touches', { value: down ? [point] : [] })
    Object.defineProperty(ev, 'changedTouches', { value: [point] })
    act(() => {
      document.body.dispatchEvent(ev)
    })
  }

  it('スクロールすると、見えている所（切り替えの列の下の端から画面の下の端まで）に見えている高さがいちばん大きい区切りを表示中にする（見出しが切り替えの列のすぐ下に来る前でも）', async () => {
    renderAt('/month/2026-11', TEST_WIDTHS.S)
    fakeLayout({ calendar: [108, 540], routine: [564, 1169], task: [1193, 1239], favorite: [1263, 1309] })
    await scrolled()
    expect(underlined()).toEqual(['calendar'])
    // 見出しの［▾］で開いて打った後のキーボードの送りで、Routine List の見出しが画面の真ん中ほど（前の決め方はカレンダー）
    rects = { calendar: [5, 437], routine: [461, 1066], task: [1090, 1136], favorite: [1160, 1206] }
    await scrolled()
    expect(underlined()).toEqual(['routine'])
    expect(useStackedLists.getState().shown).toBe('routine')
    // Routine List と Task List が開いていて、Task List の見出しが4分の1ほど下（前の決め方は上の Routine List）
    rects = { calendar: [-1400, -900], routine: [-876, 284], task: [308, 1400], favorite: [1424, 1470] }
    await scrolled()
    expect(underlined()).toEqual(['task'])
  })

  it('見出しの［▾］で開いて（スクロールせずに）区切りの大きさが替わった時も、決め直す', async () => {
    renderAt('/month/2026-11', TEST_WIDTHS.S)
    fakeLayout({ calendar: [-200, 600], routine: [624, 670], task: [694, 740], favorite: [764, 810] })
    await scrolled()
    expect(underlined()).toEqual(['calendar'])
    rects = { calendar: [-200, 232], routine: [256, 1400], task: [1424, 1470], favorite: [1494, 1540] }
    const stack = screen.getByTestId('top-page').querySelector('.top-stack')!
    act(() => resizeObserved(412, 2000, stack))
    await frame()
    expect(underlined()).toEqual(['routine'])
  })

  it('打っている間のフリックでやめた時（holdShown）は、打っていた所を表示中にし（ページは動かさない）、スクロール・大きさが替わっても、次に触れてページが動くまでそのまま', async () => {
    renderAt('/month/2026-11', TEST_WIDTHS.S)
    fakeLayout({ calendar: [108, 540], routine: [564, 610], task: [634, 1400], favorite: [1424, 1470] })
    await scrolled()
    expect(underlined()).toEqual(['calendar'])
    const scrollTo = vi.fn()
    const saved = window.scrollTo
    window.scrollTo = scrollTo as typeof window.scrollTo
    restores.push(() => {
      window.scrollTo = saved
    })
    act(() => holdShown('task'))
    expect(underlined()).toEqual(['task'])
    expect(useStackedLists.getState().shown).toBe('task')
    await scrolled()
    act(() => {
      window.dispatchEvent(new Event('resize'))
    })
    await frame()
    act(() => resizeObserved(412, 2000, screen.getByTestId('top-page').querySelector('.top-stack')!))
    await frame()
    expect(underlined()).toEqual(['task'])
    expect(scrollTo).not.toHaveBeenCalled()
    // 次に画面に触れて（指）ページが動くと、見えている高さで決め直す
    touch('touchstart', 200, 500, true)
    touch('touchend', 200, 400, false)
    vi.spyOn(window, 'scrollY', 'get').mockReturnValue(100)
    await scrolled()
    expect(underlined()).toEqual(['calendar'])
  })

  it('打っていた所が見えている所の外にある時は留めない（今の表示中のまま）', async () => {
    renderAt('/month/2026-11', TEST_WIDTHS.S)
    fakeLayout({ calendar: [108, 540], routine: [564, 610], task: [1000, 1400], favorite: [1424, 1470] })
    await scrolled()
    act(() => holdShown('task'))
    await frame()
    expect(underlined()).toEqual(['calendar'])
    await scrolled()
    expect(underlined()).toEqual(['calendar'])
  })

  it('画面の端に指を置いている間（iPhone・iPad の端からのフリック）は、ページが動いても決め直さず、フリックは指を置いた時の表示中で決め、離した後に決め直す。端でない指は今までどおり', async () => {
    renderAt('/month/2026-11', TEST_WIDTHS.S)
    const shownAtFlick: string[] = []
    const uninstall = installEdgeFlick(window, { flick: () => shownAtFlick.push(useStackedLists.getState().shown) })
    restores.push(uninstall)
    fakeLayout({ calendar: [108, 540], routine: [564, 610], task: [634, 1400], favorite: [1424, 1470] })
    await scrolled()
    expect(underlined()).toEqual(['calendar'])
    // 左の端に指を置き、払う指でページが動いた（Task List の方が大きく見えるようになった）
    touch('touchstart', 3, 500, true)
    rects = { calendar: [-100, 332], routine: [356, 402], task: [426, 1200], favorite: [1224, 1270] }
    touch('touchmove', 40, 510, true)
    await scrolled()
    touch('touchmove', 100, 520, true)
    await scrolled()
    expect(underlined()).toEqual(['calendar'])
    touch('touchend', 150, 520, false)
    expect(shownAtFlick).toEqual(['calendar'])
    await frame()
    expect(underlined()).toEqual(['task'])
    // 端でない所の指は、置いている間も決め直す
    touch('touchstart', 200, 500, true)
    rects = { calendar: [108, 540], routine: [564, 610], task: [634, 1400], favorite: [1424, 1470] }
    await scrolled()
    expect(underlined()).toEqual(['calendar'])
    touch('touchend', 200, 400, false)
  })

  it('S の全面の MIM では留めない（表示中はカレンダーのまま）', async () => {
    renderAt('/mim', TEST_WIDTHS.S)
    act(() => holdShown('task'))
    await frame()
    expect(useStackedLists.getState().shown).toBe('calendar')
    expect(screen.queryByTestId('top-switcher')).toBeNull()
  })

  /** ページの縦の位置を仮に決める（jsdom はいつも 0） */
  function fakeScrollY(y: number) {
    const spy = vi.spyOn(window, 'scrollY', 'get').mockReturnValue(y)
    return (next: number) => spy.mockReturnValue(next)
  }
  /** window.scrollTo を控える（jsdom には無い） */
  function spyScrollTo() {
    const scrollTo = vi.fn()
    const saved = window.scrollTo
    window.scrollTo = scrollTo as typeof window.scrollTo
    restores.push(() => {
      window.scrollTo = saved
    })
    return scrollTo
  }

  it.each(['jump', 'typed'] as const)(
    '留めた後（%s）に画面に触れても、ページが動くまでは、区切りの大きさ（行を済みにした・続きを開いた）・画面の大きさが替わってもそのまま（短いリストへ移って、下に大きく開いたリストがあっても）。ページが動くと見えている高さで決め直す',
    async (how) => {
      const user = userEvent.setup()
      renderAt('/month/2026-11', TEST_WIDTHS.S)
      spyScrollTo()
      const moveTo = fakeScrollY(460)
      // Routine List（1件・401px）へ移った所。下の Task List（30件ほど）の方が大きく見えている（427px）
      fakeLayout({ calendar: [-340, 80], routine: [104, 505], task: [529, 2400], favorite: [2424, 2470] })
      if (how === 'jump') await user.click(screen.getByTestId('top-jump-routine'))
      else act(() => holdShown('routine'))
      await frame()
      expect(underlined()).toEqual(['routine'])
      // 行のチェックを指で押した（ページは動かない）。済みにした行が動いて、Routine List の大きさが替わった
      touch('touchstart', 200, 300, true)
      touch('touchend', 200, 300, false)
      rects = { calendar: [-340, 80], routine: [104, 470], task: [494, 2365], favorite: [2389, 2435] }
      act(() => resizeObserved(440, 2800, screen.getByTestId('top-page').querySelector('.top-stack')!))
      await frame()
      expect(underlined()).toEqual(['routine'])
      act(() => {
        window.dispatchEvent(new Event('resize'))
      })
      await frame()
      // 1px に満たない動き（丸め）はページが動いたとみなさない
      moveTo(460.5)
      await scrolled()
      expect(underlined()).toEqual(['routine'])
      expect(useStackedLists.getState().shown).toBe('routine')
      // ページが動いた（10px 下へ）: 見えている高さで決め直す（下の Task List）
      moveTo(470)
      rects = { calendar: [-350, 70], routine: [94, 460], task: [484, 2355], favorite: [2379, 2425] }
      await scrolled()
      expect(underlined()).toEqual(['task'])
    },
  )

  it('留めた後に画面に触れて、見出しの［▾］でリストを開け閉めした時は（ページが動かなくても）、見えている高さで決め直す。切り替えの列で畳んでいるリストへ移って開いた時は、押した物のまま', async () => {
    const user = userEvent.setup()
    renderAt('/month/2026-11', TEST_WIDTHS.S)
    spyScrollTo()
    fakeLayout({ calendar: [108, 460], routine: [484, 530], task: [554, 600], favorite: [624, 670] })
    await user.click(screen.getByTestId('top-jump-calendar'))
    await frame()
    expect(underlined()).toEqual(['calendar'])
    // 見出しの［▾］を押して Routine List を開く（Routine List の方が大きく見える）
    touch('touchstart', 200, 510, true)
    touch('touchend', 200, 510, false)
    rects = { calendar: [108, 460], routine: [484, 1400], task: [1424, 1470], favorite: [1494, 1540] }
    act(() => useStackedLists.getState().setCollapsed('routine', false))
    act(() => resizeObserved(440, 2000, screen.getByTestId('top-page').querySelector('.top-stack')!))
    await frame()
    expect(underlined()).toEqual(['routine'])
    // 切り替えの列で畳んでいる Task List へ移る（開くので大きさが替わるが、押した物のまま）
    await user.click(screen.getByTestId('top-jump-task'))
    rects = { calendar: [-1000, -568], routine: [-544, 292], task: [316, 1400], favorite: [1424, 1470] }
    act(() => resizeObserved(440, 2400, screen.getByTestId('top-page').querySelector('.top-stack')!))
    await frame()
    expect(underlined()).toEqual(['task'])
    expect(useStackedLists.getState().collapsed.task).toBe(false)
  })

  it('打っていた所に留めた後、画面の端に触れただけ・短すぎて払いにならなかった指（ページは動かない）では外さない（次の払いで、打っていた所を畳む）', async () => {
    renderAt('/month/2026-11', TEST_WIDTHS.S)
    const shownAtFlick: string[] = []
    const uninstall = installEdgeFlick(window, { flick: () => shownAtFlick.push(useStackedLists.getState().shown) })
    restores.push(uninstall)
    fakeLayout({ calendar: [108, 540], routine: [564, 610], task: [634, 1400], favorite: [1424, 1470] })
    await scrolled()
    act(() => holdShown('task'))
    await frame()
    expect(underlined()).toEqual(['task'])
    // 端に触れただけ
    touch('touchstart', 3, 500, true)
    touch('touchend', 3, 500, false)
    await frame()
    await frame()
    expect(underlined()).toEqual(['task'])
    // 短すぎる払い（40px）
    touch('touchstart', 3, 500, true)
    touch('touchmove', 20, 502, true)
    touch('touchmove', 40, 503, true)
    touch('touchend', 40, 503, false)
    await frame()
    await frame()
    expect(underlined()).toEqual(['task'])
    expect(shownAtFlick).toEqual([])
    // 次の払いは、打っていた所（Task List）で決める
    touch('touchstart', 3, 500, true)
    for (const x of [30, 60, 105]) touch('touchmove', x, 500, true)
    touch('touchend', 150, 500, false)
    expect(shownAtFlick).toEqual(['task'])
  })

  it('打っていた所に留めた後、払い始めの 24px が縦に寄っていても払いになった指は、打っていた所で決める（置いている間は決め直さない）', async () => {
    renderAt('/month/2026-11', TEST_WIDTHS.S)
    const shownAtFlick: string[] = []
    const uninstall = installEdgeFlick(window, { flick: () => shownAtFlick.push(useStackedLists.getState().shown) })
    restores.push(uninstall)
    fakeLayout({ calendar: [108, 540], routine: [564, 610], task: [634, 1400], favorite: [1424, 1470] })
    await scrolled()
    act(() => holdShown('task'))
    await frame()
    touch('touchstart', 3, 500, true)
    // 初めの 27px は水平から 68°（縦に動かし始めた形）
    touch('touchmove', 13, 525, true)
    await frame()
    touch('touchmove', 100, 535, true)
    await frame()
    touch('touchmove', 160, 540, true)
    // 全体は 14°（払い）
    touch('touchend', 160, 540, false)
    expect(shownAtFlick).toEqual(['task'])
  })

  it('払い始めが縦に寄っていて、置いている間に指でページが動いて大きく見える物が替わっても、払いは指を置いた時の表示中で決め、離した後に決め直す', async () => {
    renderAt('/month/2026-11', TEST_WIDTHS.S)
    const shownAtFlick: string[] = []
    const uninstall = installEdgeFlick(window, { flick: () => shownAtFlick.push(useStackedLists.getState().shown) })
    restores.push(uninstall)
    const moveTo = fakeScrollY(300)
    fakeLayout({ calendar: [-100, 332], routine: [356, 402], task: [426, 1200], favorite: [1224, 1270] })
    await scrolled()
    expect(underlined()).toEqual(['task'])
    touch('touchstart', 3, 500, true)
    touch('touchmove', 13, 525, true)
    // 払う指についてページが動き、カレンダーの方が大きく見えるようになった
    moveTo(92)
    rects = { calendar: [108, 540], routine: [564, 610], task: [634, 1400], favorite: [1424, 1470] }
    await scrolled()
    touch('touchmove', 100, 535, true)
    await frame()
    expect(underlined()).toEqual(['task'])
    touch('touchend', 160, 540, false)
    expect(shownAtFlick).toEqual(['task'])
    await frame()
    expect(underlined()).toEqual(['calendar'])
  })

  it('端で置いた指の離した出来事が来ず、その間にページが動いた時は、次に端に指を置いた時、置く前に決め直す（次の払いは、その時に見えている物で決める）', async () => {
    renderAt('/month/2026-11', TEST_WIDTHS.S)
    const shownAtFlick: string[] = []
    const uninstall = installEdgeFlick(window, { flick: () => shownAtFlick.push(useStackedLists.getState().shown) })
    restores.push(uninstall)
    const moveTo = fakeScrollY(0)
    fakeLayout({ calendar: [108, 540], routine: [564, 610], task: [634, 1400], favorite: [1424, 1470] })
    await scrolled()
    expect(underlined()).toEqual(['calendar'])
    // 離した出来事が来ない指
    touch('touchstart', 3, 500, true)
    moveTo(808)
    rects = { calendar: [-700, -268], routine: [-244, -198], task: [-174, 1200], favorite: [1224, 1270] }
    await scrolled()
    await frame()
    expect(underlined()).toEqual(['calendar'])
    // 次の指
    touch('touchstart', 3, 500, true)
    for (const x of [30, 60, 105]) touch('touchmove', x, 500, true)
    await frame()
    touch('touchend', 150, 500, false)
    expect(shownAtFlick).toEqual(['task'])
  })

  it('見えている所の下の端はレイアウトの表示領域の下の端で、iPhone・iPad で打っている間のキーボードの分（visualViewport の高さ）は引かない', async () => {
    renderAt('/month/2026-11', TEST_WIDTHS.S)
    const vv = Object.getOwnPropertyDescriptor(window, 'visualViewport')
    Object.defineProperty(window, 'visualViewport', {
      configurable: true,
      value: Object.assign(new EventTarget(), { height: 620, width: 440, offsetTop: 0, offsetLeft: 0, scale: 1 }),
    })
    restores.push(() => {
      if (vv) Object.defineProperty(window, 'visualViewport', vv)
      else Reflect.deleteProperty(window, 'visualViewport')
    })
    // 見出しの［▾］で開いた Routine List に打っていて、キーボード（336px）が出ている: 見えている所が 92〜620 ならカレンダー（345px）が
    // Routine List（159px）より大きいが、92〜956 では Routine List（495px）の方が大きい
    fakeLayout({ calendar: [-100, 437], routine: [461, 1066], task: [1090, 1136], favorite: [1160, 1206] })
    await scrolled()
    expect(underlined()).toEqual(['routine'])
  })

  /** ms 待ち、その後の描画も待つ */
  const wait = async (ms: number) => {
    await act(async () => {
      await new Promise((r) => setTimeout(r, ms))
    })
    await frame()
  }
  /** busy の間、少しずつ待つ（長くて 0.9秒ほど） */
  const waitWhile = async (busy: () => boolean) => {
    for (let i = 0; i < 20 && busy(); i++) await wait(30)
  }
  /**
   * M のウィークリーで、切り替えの列で畳んでいる Routine List へ移る。ページの位置は 800 で、見出しは合わせる所（切り替えの列のすぐ
   * 下。scroll-margin-top）より 40px 下（なめらかなスクロールの途中だが、続けて同じ位置が読める）
   */
  async function jumpShort() {
    const user = userEvent.setup()
    renderAt('/week/2026-11-08', TEST_WIDTHS.M)
    const scrollTo = spyScrollTo()
    const moveTo = fakeScrollY(800)
    fakeLayout({ calendar: [-800, 80], routine: [144, 1400], task: [1424, 1470], favorite: [1494, 1540] })
    const margin = Number.parseFloat(getComputedStyle(screen.getByTestId('list-routine')).scrollMarginTop) || 0
    /** 見出しを、合わせる所から dy 下に置く（負なら上） */
    const headAt = (dy: number) => {
      rects = { ...rects, routine: [margin + dy, 1400] }
    }
    headAt(40)
    await user.click(screen.getByTestId('top-jump-routine'))
    return { scrollTo, moveTo, headAt }
  }

  it('切り替えの列で移った後、なめらかなスクロールの途中で止まって見えた所で合わせ直した後に、次の描画で残りのスクロールが足されて見出しが行き過ぎたら、止まるのを待ってもう一度合わせ直す。合っている所で止まったら終え、その後は留めたままページが動いても（読み上げの操作・プログラムで送った）戻さない（CI 65）', async () => {
    const { scrollTo, moveTo, headAt } = await jumpShort()
    // 開く動き（180ms）と止まるのを待って、1回目の合わせ直し（すぐ 40px 下へ）
    await waitWhile(() => scrollTo.mock.calls.length === 0)
    expect(scrollTo.mock.calls).toEqual([[{ top: 840, behavior: 'auto' }]])
    // 次の描画で、ブラウザ（Chromium）が途中だったなめらかなスクロールの進んでいた分（15px）を足して、見出しが 15px 上へ行き過ぎた
    moveTo(855)
    headAt(-15)
    await scrolled()
    await waitWhile(() => scrollTo.mock.calls.length === 1)
    expect(scrollTo.mock.calls).toEqual([[{ top: 840, behavior: 'auto' }], [{ top: 840, behavior: 'auto' }]])
    // 次の描画では足されず、合わせ直した所で止まった: 合っているので動かさずに終える
    moveTo(840)
    headAt(0)
    await scrolled()
    await wait(150)
    expect(scrollTo).toHaveBeenCalledTimes(2)
    // 終えた後は、画面に触れずにページが動いて止まっても戻さない
    moveTo(1200)
    headAt(-360)
    await scrolled()
    await wait(150)
    expect(scrollTo).toHaveBeenCalledTimes(2)
  })

  it('切り替えの列で移った後、なめらかなスクロールが合わせる所で止まった時（合わせ直さなかった時）は、そこで終え、留めたまま（画面に触れずに）ページが動いて止まっても戻さない', async () => {
    const { scrollTo, moveTo, headAt } = await jumpShort()
    // なめらかなスクロールが進んで、見出しが合わせる所に来て止まった
    moveTo(840)
    headAt(0)
    await scrolled()
    await wait(400)
    expect(scrollTo).not.toHaveBeenCalled()
    // 読み上げの操作・プログラムでページを送った（指・マウス・ホイール・キーの出来事は来ない）
    moveTo(1200)
    headAt(-360)
    await scrolled()
    await wait(150)
    expect(scrollTo).not.toHaveBeenCalled()
    expect(underlined()).toEqual(['routine'])
  })

  it.each(['wheel', 'touchstart', 'pointerdown', 'keydown'])(
    '切り替えの列で移って合わせ直した後に画面に触れた（%s）時は、その後にページが止まった所が替わっても合わせ直さない（自分でスクロールするのと争わない）',
    async (type) => {
      const { scrollTo, moveTo, headAt } = await jumpShort()
      await waitWhile(() => scrollTo.mock.calls.length === 0)
      expect(scrollTo).toHaveBeenCalledTimes(1)
      act(() => {
        window.dispatchEvent(new Event(type))
      })
      moveTo(855)
      headAt(-15)
      await scrolled()
      await wait(150)
      expect(scrollTo).toHaveBeenCalledTimes(1)
    },
  )

  it('切り替えの列で移った後、1.5秒たっても止まらない時は、止まるのを待たずに一度合わせ直し、それにも次の描画で残りが足されて止まった所がずれていれば、もう一度合わせ直す。2秒（1.5秒 + 0.5秒）を過ぎたら確かめを終える（CI 65）', async () => {
    // 時間を先へ送れるようにする（performance.now に足す）。移った時は、なめらかなスクロールを始めた時
    const real = performance.now.bind(performance)
    let ahead = 0
    vi.spyOn(performance, 'now').mockImplementation(() => real() + ahead)
    let jumped = Number.NaN
    vi.mocked(Element.prototype.scrollIntoView).mockImplementation(function (this: Element) {
      if (this.getAttribute('data-testid') === 'list-routine') jumped = real()
    })
    const { scrollTo, moveTo, headAt } = await jumpShort()
    // ページは描画ごとに 1px ずつ動き続ける（止まって見えない）
    let y = 800
    for (let i = 0; i < 20; i++) {
      moveTo(++y)
      await frame()
    }
    expect(jumped).not.toBeNaN()
    expect(scrollTo).not.toHaveBeenCalled()
    // 移ってから 1.5秒を少し過ぎた所へ送る: 止まるのを待たずに合わせ直す（その時の位置から 40px 下へ）
    ahead = 1550 - (real() - jumped)
    moveTo(++y)
    await frame()
    const target = y + 40
    expect(scrollTo.mock.calls).toEqual([[{ top: target, behavior: 'auto' }]])
    // その後の描画で、途中だったなめらかなスクロールの残り（15px）が2つの描画に分けて足された: 動いている間は合わせ直さず、
    // 止まるのを待ってもう一度合わせ直す
    moveTo(target + 8)
    headAt(-8)
    await scrolled()
    moveTo(target + 15)
    headAt(-15)
    await scrolled()
    await waitWhile(() => scrollTo.mock.calls.length === 1)
    expect(scrollTo.mock.calls).toEqual([[{ top: target, behavior: 'auto' }], [{ top: target, behavior: 'auto' }]])
    // その後の描画がまだ来ないまま 2秒を過ぎた: 確かめを終え、その後に止まった所がずれても合わせ直さない
    ahead += 600
    await frame()
    await frame()
    moveTo(target + 30)
    headAt(-30)
    await scrolled()
    await wait(150)
    expect(scrollTo).toHaveBeenCalledTimes(2)
  })

  it('切り替えの列で移って合わせ直した後は、スクロールの出来事が来ないまま描画の番だけ進んでも止まったとみなさず（重い時は、次の本当の描画まで間があく）、その後の描画で残りが足されたら合わせ直す（CI 65）', async () => {
    const { scrollTo, moveTo, headAt } = await jumpShort()
    await waitWhile(() => scrollTo.mock.calls.length === 0)
    expect(scrollTo.mock.calls).toEqual([[{ top: 840, behavior: 'auto' }]])
    // 描画の番は進むが、本当の描画（スクロールの出来事）はまだ来ない。ページの位置も替わらない
    for (let i = 0; i < 6; i++) await frame()
    expect(scrollTo).toHaveBeenCalledTimes(1)
    // 次の本当の描画で、途中だったなめらかなスクロールの残り（15px）が足された
    moveTo(855)
    headAt(-15)
    await scrolled()
    await waitWhile(() => scrollTo.mock.calls.length === 1)
    expect(scrollTo.mock.calls).toEqual([[{ top: 840, behavior: 'auto' }], [{ top: 840, behavior: 'auto' }]])
  })

  it('切り替えの列で移って合わせ直した後、合わせ直した所のままスクロールの出来事だけが遅れて来て（合わせ直した分）、その次の描画で残りが足された時も、もう一度合わせ直す', async () => {
    const { scrollTo, moveTo, headAt } = await jumpShort()
    await waitWhile(() => scrollTo.mock.calls.length === 0)
    expect(scrollTo).toHaveBeenCalledTimes(1)
    // 描画の番が本当の描画と結び付かない時: 合わせ直した後、位置が替わらない描画の番が続いてから、合わせ直した分の出来事が来る
    for (let i = 0; i < 6; i++) await frame()
    await scrolled()
    // その次の描画で残り（15px）が足された
    moveTo(855)
    headAt(-15)
    await scrolled()
    await waitWhile(() => scrollTo.mock.calls.length === 1)
    expect(scrollTo.mock.calls).toEqual([[{ top: 840, behavior: 'auto' }], [{ top: 840, behavior: 'auto' }]])
  })

  it('切り替えの列で移って合わせ直した後、2回目の合わせ直しにも残りが足されてずれていれば3回目も合わせ直すが、合わせ直すのは全部で3回まで（その後に足された残りは戻さない。合わせ直すたびに残りを足すブラウザがあっても見出しが動き続けない）', async () => {
    const { scrollTo, moveTo, headAt } = await jumpShort()
    const to840 = [{ top: 840, behavior: 'auto' }]
    await waitWhile(() => scrollTo.mock.calls.length === 0)
    expect(scrollTo.mock.calls).toEqual([to840])
    // 1回目の合わせ直しの後に残り（15px）が足された: 2回目
    moveTo(855)
    headAt(-15)
    await scrolled()
    await waitWhile(() => scrollTo.mock.calls.length === 1)
    expect(scrollTo.mock.calls).toEqual([to840, to840])
    // 2回目の後にも残り（10px）が足された: 3回目
    moveTo(850)
    headAt(-10)
    await scrolled()
    await waitWhile(() => scrollTo.mock.calls.length === 2)
    expect(scrollTo.mock.calls).toEqual([to840, to840, to840])
    // 3回目の後にも残り（8px）が足された: もう合わせ直さない
    moveTo(848)
    headAt(-8)
    await scrolled()
    await wait(150)
    expect(scrollTo).toHaveBeenCalledTimes(3)
  })

  it('1.5秒たっても止まらずに止まるのを待たずに合わせ直した時も、その1回を数えて、合わせ直すのは全部で3回まで', async () => {
    // 時間を先へ送れるようにする（performance.now に足す）。移った時は、なめらかなスクロールを始めた時
    const real = performance.now.bind(performance)
    let ahead = 0
    vi.spyOn(performance, 'now').mockImplementation(() => real() + ahead)
    let jumped = Number.NaN
    vi.mocked(Element.prototype.scrollIntoView).mockImplementation(function (this: Element) {
      if (this.getAttribute('data-testid') === 'list-routine') jumped = real()
    })
    const { scrollTo, moveTo, headAt } = await jumpShort()
    // ページは描画ごとに 1px ずつ動き続ける（止まって見えない）
    let y = 800
    for (let i = 0; i < 20; i++) {
      moveTo(++y)
      await frame()
    }
    expect(jumped).not.toBeNaN()
    expect(scrollTo).not.toHaveBeenCalled()
    // 移ってから 1.5秒を少し過ぎた所へ送る: 止まるのを待たずに合わせ直す（1回目）
    ahead = 1550 - (real() - jumped)
    moveTo(++y)
    await frame()
    const target = y + 40
    const toTarget = [{ top: target, behavior: 'auto' }]
    expect(scrollTo.mock.calls).toEqual([toTarget])
    // 重い時に、この後の確かめが 2秒の終わりにかからないように時間を少し戻す（1.5秒で合わせ直すのは、まだ合わせ直していない
    // 時だけなので、もう一度は起きない）
    ahead -= 400
    // 残り（15px）が足された: 2回目
    moveTo(target + 15)
    headAt(-15)
    await scrolled()
    await waitWhile(() => scrollTo.mock.calls.length === 1)
    expect(scrollTo.mock.calls).toEqual([toTarget, toTarget])
    // 2回目の後にも残り（10px）: 3回目
    moveTo(target + 10)
    headAt(-10)
    await scrolled()
    await waitWhile(() => scrollTo.mock.calls.length === 2)
    expect(scrollTo.mock.calls).toEqual([toTarget, toTarget, toTarget])
    // 3回目の後にも残り（8px）: 1.5秒の1回も数えて3回なので、もう合わせ直さない
    moveTo(target + 8)
    headAt(-8)
    await scrolled()
    await wait(150)
    expect(scrollTo).toHaveBeenCalledTimes(3)
  })

  it('合わせ直す回数は、切り替えの列で移るたびに数え直す（前に移った時に合わせ直した分を持ち越さない）', async () => {
    const { scrollTo, moveTo, headAt } = await jumpShort()
    const to840 = [{ top: 840, behavior: 'auto' }]
    // Routine List へ移って、合わせ直しを2回した（2回目は足された残りの分）。その後は合っている所で止まった
    await waitWhile(() => scrollTo.mock.calls.length === 0)
    moveTo(855)
    headAt(-15)
    await scrolled()
    await waitWhile(() => scrollTo.mock.calls.length === 1)
    expect(scrollTo.mock.calls).toEqual([to840, to840])
    moveTo(840)
    headAt(0)
    await scrolled()
    await wait(150)
    expect(scrollTo).toHaveBeenCalledTimes(2)
    // 続けて Task List へ移る（見出しは合わせる所より 40px 下）: 1回目の合わせ直しの後に足された残りも、もう一度合わせ直す
    const margin = Number.parseFloat(getComputedStyle(screen.getByTestId('list-task')).scrollMarginTop) || 0
    rects = { ...rects, task: [margin + 40, 1500] }
    await userEvent.setup().click(screen.getByTestId('top-jump-task'))
    const to880 = [{ top: 880, behavior: 'auto' }]
    await waitWhile(() => scrollTo.mock.calls.length === 2)
    expect(scrollTo.mock.calls).toEqual([to840, to840, to880])
    moveTo(895)
    rects = { ...rects, task: [margin - 15, 1500] }
    await scrolled()
    await waitWhile(() => scrollTo.mock.calls.length === 3)
    expect(scrollTo.mock.calls).toEqual([to840, to840, to880, to880])
  })

  it('S・M のトップを離れた（外した）時は、window に付けた scroll の見張り（表示中を決め直す・飛んだ後の合わせ直しで描画が来たかを数える）を外す', () => {
    const add = vi.spyOn(window, 'addEventListener')
    const remove = vi.spyOn(window, 'removeEventListener')
    renderAt('/week/2026-11-08', TEST_WIDTHS.M)
    /** scroll の見張りと、capture か（付けた時と外した時で同じでないと外れない） */
    const scrollListeners = (calls: unknown[][]) =>
      calls
        .filter(([type]) => type === 'scroll')
        .map(([, listener, options]) => ({
          listener,
          capture: typeof options === 'boolean' ? options : Boolean((options as EventListenerOptions | undefined)?.capture),
        }))
    const added = scrollListeners(add.mock.calls)
    expect(added.length).toBeGreaterThanOrEqual(2)
    cleanup()
    const removed = scrollListeners(remove.mock.calls)
    for (const a of added) expect(removed).toContainEqual(a)
  })

  it('切り替えの列で移った直後（合わせ直す前）に打っている間のフリックでやめて留めた時は、後から合わせ直しのスクロールをしない', async () => {
    const user = userEvent.setup()
    renderAt('/month/2026-11', TEST_WIDTHS.S)
    const scrollTo = spyScrollTo()
    fakeLayout({ calendar: [-500, -68], routine: [-44, 2], task: [140, 1400], favorite: [1424, 1470] })
    await user.click(screen.getByTestId('top-jump-task'))
    await frame()
    act(() => holdShown('task'))
    // 合わせ直すのは、開く動き（180ms）と止まるのを待った後
    for (let i = 0; i < 30; i++) await frame()
    await act(async () => {
      await new Promise((r) => setTimeout(r, 300))
    })
    await frame()
    expect(scrollTo).not.toHaveBeenCalled()
    expect(underlined()).toEqual(['task'])
  })

  it('M で MIM を開いている時（カレンダーの区切りが MIM）も、表示中は見えている高さで決める（端からのフリック・［戻る］は MIM から1つ戻る。3.1）', async () => {
    renderAt('/mim', TEST_WIDTHS.M)
    expect(within(screen.getByTestId('calendar-area')).getByTestId('mim-placeholder')).toBeTruthy()
    fakeLayout({ calendar: [-400, 200], routine: [224, 1400], task: [1424, 1470], favorite: [1494, 1540] })
    await scrolled()
    expect(underlined()).toEqual(['routine'])
    expect(useStackedLists.getState().shown).toBe('routine')
    expect(useStackedLists.getState().layout).toEqual({ width: 'M', fullMim: false })
    rects = { calendar: [108, 900], routine: [924, 1400], task: [1424, 1470], favorite: [1494, 1540] }
    await scrolled()
    expect(underlined()).toEqual(['calendar'])
  })
})
