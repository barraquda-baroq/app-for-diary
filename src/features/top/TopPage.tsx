// トップ画面（docs/SPEC.md の 3.）。カレンダーの行き先（#/・#/year/2026・#/month/2026-11・#/week/2026-11-08・#/day/2026-11-10）と
// #/mim（MIM を開いている時）のどれでも、同じこの画面を出したまま中だけを替える（モードを替えても右の列のスクロール・畳んだ状態を
// 保つ。src/App.tsx の行き先の木）。
// - L（900px 以上。3.4）: 左にカレンダーの領域（残りの幅）、右に右の列（300px）。ページ全体はスクロールせず、それぞれの中だけで
//   スクロールする。MIM を開いた時は、カレンダーの領域が MIM に替わる（右の列はそのまま）。
// - S・M（3.5）: ヘッダーの下に切り替えの列（カレンダー｜Routine 2｜Task 3｜Favorite 12。数はまだ済んでいない数。押すとその先頭へ
//   スクロールする）、その下にカレンダー → Routine List → Task List → Favorite List を縦に積む。3つのリストはアプリを開くたびに畳んで
//   始まる。MIM は、M ではカレンダーの区切りが MIM に替わり、S ではカレンダーとリストと切り替えの列の代わりに全面で開く。
// 3つのリストは src/features/lists の枠（common/ListSection: 見出し・数・畳む・開く）に各リストの中身（*ListBody）を置く。まだ済んで
// いない数は lists/counts.ts の useListCounts で1回だけ数えて、見出しと切り替えの列に渡す（畳んでいるリストも数える）。
// S・M では、切り替えの列で選ばれている物（表示中。見えている所にいちばん大きく見えている区切り。3.5）と積んだ所の形（幅・S の全面の
// MIM か）を useStackedLists の shown・layout に出し（■34 の「開いているリスト」を決める。src/features/top/listBack.ts）、その場で畳む
// 関数と、打っている間のフリックでやめた時に表示中を打っていた所へ留める関数（stackedFold.ts）を届ける。
// ドラッグの入れ物（features/dnd の TopDnd）は L と S・M の両方を包む（幅が替わっても同じ物が残る）。
// カレンダーの領域は src/features/calendar/common/CalendarView（行き先・操作の列・モードの画面）、小さな画面は、カレンダーから開いた
// 登録・詳細が SheetHost（MIM を開いている間は置かない）、リストから開いた物（「タスク」の詳細・ルーチンとやりたいことの［詳しく］・
// ［予定にする］の登録）が ListSheetHost（どの幅でも・MIM を開いている時も）。裏から戻って6時間たった時に今日へ移す決まり（6.4）も
// ここで見張る。iPhone・iPad で打っている間の端からのフリック（入力をやめるだけ。■36）に、カレンダー・MIM の画面かを届ける
// （typingCancel.ts）。MIM（段階4）はまだ無い
import { useEffect, useId, useRef, useState, type ComponentType } from 'react'
import { useLocation } from 'react-router-dom'
import { edgePressing, onEdgePressEnd } from '../../history/edgeFlick'
import { calendarModeOf, isMimPath } from '../../routes'
import { useCalendarUi, usePrefs, useStackedLists, type ListKey, type PaneKey } from '../../store/uiStore'
import { useDocumentTitle, useWidthClass, type WidthClass } from '../../ui/hooks'
import { AppHeader } from '../../ui/Layout'
import { scrollBehavior } from '../../ui/motion'
import { CalendarView } from '../calendar/common/CalendarView'
import { SheetHost } from '../calendar/common/SheetHost'
import { useReturnToToday } from '../calendar/common/useReturnToToday'
import { TopDnd } from '../dnd'
import { ListSection, releaseFocusBeforeFold } from '../lists/common/ListSection'
import { useListCounts } from '../lists/counts'
import { FavoriteListBody } from '../lists/favorite/FavoriteListBody'
import { FOLD_MS, LIST_INFO, LIST_ORDER } from '../lists/listInfo'
import { ListSheetHost } from '../lists/ListSheetHost'
import { RoutineAllToggle } from '../lists/routine/RoutineAllToggle'
import { RoutineListBody } from '../lists/routine/RoutineListBody'
import { TaskListBody } from '../lists/task/TaskListBody'
import type { ListBodyProps, ListCounts } from '../lists/types'
import { MimPlaceholder } from './MimPlaceholder'
import { seenHeight, shownPane, type PaneBox } from './stackModel'
import { foldScrollTop, foldSpacerHeight, noteShown, provideShownHold, provideStackedFold, type ShownBy } from './stackedFold'
import { useTypingFlick } from './typingCancel'
import './top.css'

const PANES: readonly PaneKey[] = ['calendar', ...LIST_ORDER]

/** 各リストの中身と、開いている間だけ見出しの右に出す物（Routine List の［すべて開く／畳む］） */
const LIST_PARTS: Record<ListKey, { Body: ComponentType<ListBodyProps>; HeaderExtra?: ComponentType }> = {
  routine: { Body: RoutineListBody, HeaderExtra: RoutineAllToggle },
  task: { Body: TaskListBody },
  favorite: { Body: FavoriteListBody },
}

export function TopPage() {
  const width = useWidthClass()
  const { pathname } = useLocation()
  const lastMode = usePrefs((s) => s.lastMode)
  const mimOpen = isMimPath(pathname)
  const counts = useListCounts()
  useDocumentTitle(mimOpen ? 'MIM' : undefined)
  useReturnToToday()
  useTypingFlick()
  // トップ #/ は前回のモードに置き換わる
  useEndOffMode(mimOpen ? null : (calendarModeOf(pathname) ?? lastMode))
  return (
    <>
      <AppHeader />
      <TopDnd>
        {width === 'L' ? (
          <WideTop mimOpen={mimOpen} counts={counts} />
        ) : (
          <StackedTop width={width} mimOpen={mimOpen} counts={counts} />
        )}
      </TopDnd>
      {mimOpen ? null : <SheetHost />}
      <ListSheetHost />
    </>
  )
}

/**
 * マンスリーを離れたら休みを付ける状態を終わる（ほかのモード・MIM・設定などの別の画面。「戻る」で離れた時も。D30）。
 * mode はいま出しているカレンダーのモード（MIM の時は null）
 */
function useEndOffMode(mode: string | null): void {
  useEffect(() => {
    if (mode !== 'month') useCalendarUi.getState().setOffMode(false)
  }, [mode])
  useEffect(() => () => useCalendarUi.getState().setOffMode(false), [])
}

/** 1つのリスト（枠と中身） */
function ListPane({
  list,
  width,
  count,
  id,
  headingId,
  keepAcrossM,
}: {
  list: ListKey
  width: WidthClass
  count: number
  id?: string
  headingId?: string
  /** S↔M で中の欄を作り直さない（S・M で MIM を開いていない時。src/ui/hooks.ts の remountedByWidth） */
  keepAcrossM?: boolean
}) {
  const { Body, HeaderExtra } = LIST_PARTS[list]
  return (
    <ListSection
      list={list}
      stacked={width !== 'L'}
      count={count}
      id={id}
      headingId={headingId}
      headerExtra={HeaderExtra ? <HeaderExtra /> : null}
      keepAcrossM={keepAcrossM}
    >
      <Body width={width} />
    </ListSection>
  )
}

/** L の並べ方（docs/SPEC.md の 3.4） */
function WideTop({ mimOpen, counts }: { mimOpen: boolean; counts: ListCounts }) {
  return (
    <main className="top top-wide" data-testid="top-page" data-width="L">
      <section className="top-calendar" aria-label={mimOpen ? 'MIM' : 'カレンダー'} data-testid="calendar-area">
        {mimOpen ? <MimPlaceholder /> : <CalendarView width="L" />}
      </section>
      <aside className="top-side" aria-label="リスト" data-testid="side-column">
        {LIST_ORDER.map((key) => (
          <ListPane key={key} list={key} width="L" count={counts[key]} />
        ))}
      </aside>
    </main>
  )
}

/**
 * S・M でその場で畳む時（■34。stackedFold.ts）: 畳んで縮む分（リストの中身の高さ）で位置 y を保てなくなるなら、いちばん下の空き
 * （space）を足りない分だけ足す
 */
function keepScrollOnFold(space: HTMLElement | null, pane: HTMLElement, y: number): void {
  const body = pane.querySelector<HTMLElement>('.fold')
  if (!space || !body) return
  const height = foldSpacerHeight({
    scrollY: y,
    scrollHeight: document.documentElement.scrollHeight,
    innerHeight: window.innerHeight,
    spacer: space.offsetHeight,
    lost: body.getBoundingClientRect().height,
  })
  if (height !== null) space.style.height = `${height}px`
}

/** 切り替えの列で飛んだ後、スクロールが止まったとみなす、続けて位置が同じでスクロールの出来事も来ない描画の数 */
const SCROLL_STILL_FRAMES = 3
/** 切り替えの列で飛んだ後、止まるのを待ついちばん長い時間（ms。過ぎたら、まだ合わせ直していなければ止まっていなくても合わせ直す） */
const JUMP_SETTLE_MAX_MS = 1500
/** JUMP_SETTLE_MAX_MS の後も、合わせ直した後の確かめを続けるいちばん長い時間（ms） */
const JUMP_SETTLE_AFTER_MS = 500
/**
 * 切り替えの列で飛んだ後、合わせ直してページを動かすいちばん多い回数（1回目と、残りが足された時の確かめの2回。Chromium では
 * 多くて2回だった）。合わせ直すたびにその後でまた残りを足すブラウザがあっても、見出しが 2秒の間ずっと動き続けないようにする
 */
const JUMP_ALIGN_MAX = 3

/** S・M の並べ方（docs/SPEC.md の 3.5） */
function StackedTop({ width, mimOpen, counts }: { width: 'S' | 'M'; mimOpen: boolean; counts: ListCounts }) {
  const baseId = useId()
  const paneId = (k: PaneKey) => `${baseId}-pane-${k}`
  const headingId = (k: PaneKey) => `${baseId}-head-${k}`
  // S の MIM は全面（切り替えの列とリストを隠す）
  const fullMim = width === 'S' && mimOpen
  const switcher = useRef<HTMLElement>(null)
  const stack = useRef<HTMLDivElement>(null)
  const [current, setCurrent] = useState<PaneKey>('calendar')
  // 表示中に留めた区切り（切り替えで移った物・打っている間のフリックでやめた時に打っていた所）と留めた訳。次に画面に触れるまでは、
  // ページが動いても（なめらかなスクロール・キーボードの送り）見えている高さではなくこれを表示中とする（NS のホームのスマホと同じ）
  const pinned = useRef<PaneKey | null>(null)
  const pinnedBy = useRef<Exclude<ShownBy, 'view'>>('jump')
  // 留めた後に画面に触れた時の、留めた区切り・訳と、その時のページの縦の位置。ページが動く（1px 以上）か、見出しの［▾］でリストを
  // 開け閉めするまでは、区切りの大きさ・画面の大きさが替わっても（行を済みにした・続きを開いた）これを表示中とする
  const touched = useRef<{ pane: PaneKey; by: Exclude<ShownBy, 'view'>; y: number } | null>(null)
  const timer = useRef(0)
  /** 切り替えの列で飛んだ後、止まるのを待って合わせ直す描画の番号 */
  const settleFrame = useRef(0)
  /** ページのスクロールの出来事の数（飛んだ後に合わせ直した時、その後の描画が来たかを見る） */
  const scrolls = useRef(0)
  const spacer = useRef<HTMLDivElement>(null)
  /** スクロールの位置から表示中を決め直す（下の見張りが入れる） */
  const update = useRef<() => void>(() => {})

  /**
   * 見えている所: 切り替えの列の下の端から、レイアウトの表示領域の下の端（innerHeight と documentElement.clientHeight の大きい方。
   * iPhone・iPad で打っている間のキーボードの分は引かない）まで
   */
  const viewBand = () => ({
    top: switcher.current?.getBoundingClientRect().bottom ?? 0,
    bottom: Math.max(window.innerHeight, document.documentElement.clientHeight),
  })
  /** 区切りの今の縦の位置（上から順） */
  const paneBoxes = (): PaneBox[] =>
    PANES.flatMap((k) => {
      const r = document.getElementById(paneId(k))?.getBoundingClientRect()
      return r ? [{ key: k, top: r.top, bottom: r.bottom }] : []
    })
  /** 表示中を決めた時の形を控える（記録の list-decide） */
  const note = (by: ShownBy, k: PaneKey, band: { top: number; bottom: number }, boxes: PaneBox[]) => {
    const box = boxes.find((b) => b.key === k)
    noteShown({ by, seen: Math.round(box ? seenHeight(band, box) : 0), band: Math.round(band.bottom - band.top) })
  }

  // どれを表示中かは、見えている所に見えている高さがいちばん大きい区切りで決める（stackModel.ts の shownPane。スクロールした時・
  // 区切りの大きさが替わった時（見出しの［▾］で開け閉めした・行が増えた・月の行の数が替わった）・端に置いた指を離した時（置いている
  // 間に決め直しを見送った時だけ）に決め直す。留めた区切りがある時は、上の pinned・touched のとおりそれを表示中とする）
  useEffect(() => {
    if (fullMim) return
    let raf = 0
    /** 端に指を置いている間に、決め直しを見送ったか */
    let missed = false
    const decideNow = () => {
      // 画面の端に指を置いている間（iPhone・iPad の端からのフリック）は決め直さない（払う指でページが少し動いても、指を置いた時の
      // 表示中で畳むか決める。離した後に決め直す）
      if (edgePressing()) {
        missed = true
        return
      }
      missed = false
      const band = viewBand()
      const boxes = paneBoxes()
      if (touched.current && Math.abs(window.scrollY - touched.current.y) >= 1) touched.current = null
      const held = pinned.current ? { pane: pinned.current, by: pinnedBy.current } : touched.current
      const k = held?.pane ?? shownPane(band, boxes)
      setCurrent(k)
      note(held?.by ?? 'view', k, band, boxes)
    }
    const decide = () => {
      cancelAnimationFrame(raf)
      raf = requestAnimationFrame(decideNow)
    }
    update.current = decide
    // 画面に触れた（指・マウス・ホイール・キー）: 留めた物は、ページが動くまでの留めにする
    const release = () => {
      if (!pinned.current) return
      touched.current = { pane: pinned.current, by: pinnedBy.current, y: window.scrollY }
      pinned.current = null
    }
    decide()
    // 端に置いた指が終わった時は、置いている間に見送った時だけ、すぐ（次の描画を待たずに）決め直す（離した出来事が来ないまま次の指が
    // 置かれた時も、その指の前に。ページが動かなかった指・払いにならなかった指では決め直さないので、留めた物もそのまま）
    const offPress = onEdgePressEnd(() => {
      if (!missed) return
      cancelAnimationFrame(raf)
      decideNow()
    })
    const sizes = typeof ResizeObserver === 'undefined' || !stack.current ? null : new ResizeObserver(decide)
    if (stack.current) sizes?.observe(stack.current)
    window.addEventListener('scroll', decide, { passive: true })
    window.addEventListener('resize', decide)
    window.addEventListener('wheel', release, { passive: true })
    window.addEventListener('touchstart', release, { passive: true })
    window.addEventListener('pointerdown', release, { passive: true })
    window.addEventListener('keydown', release)
    return () => {
      cancelAnimationFrame(raf)
      update.current = () => {}
      noteShown(null)
      offPress()
      sizes?.disconnect()
      window.removeEventListener('scroll', decide)
      window.removeEventListener('resize', decide)
      window.removeEventListener('wheel', release)
      window.removeEventListener('touchstart', release)
      window.removeEventListener('pointerdown', release)
      window.removeEventListener('keydown', release)
    }
    // 区切りの id（paneId）は useId から作るので変わらない。S の MIM の全面を開け閉めした時だけ付け直す
  }, [fullMim])

  useEffect(
    () => () => {
      window.clearTimeout(timer.current)
      cancelAnimationFrame(settleFrame.current)
    },
    [],
  )
  useEffect(() => {
    const count = () => {
      scrolls.current += 1
    }
    window.addEventListener('scroll', count, { passive: true })
    return () => window.removeEventListener('scroll', count)
  }, [])

  // 見出しの［▾］でリストを開け閉めした時は、触れた後の留めを外す（大きさが替わったので見えている高さで決め直す。切り替えの列で
  // 畳んでいるリストへ移って開く時は、触れる前の留めなので外さない）
  useEffect(
    () =>
      useStackedLists.subscribe((s, prev) => {
        if (LIST_ORDER.some((k) => s.collapsed[k] !== prev.collapsed[k])) touched.current = null
      }),
    [],
  )

  // 表示中と積んだ所の形を出す（■34 の「開いているリスト」。L・ほかの画面へ移ると、表示中はカレンダー・形は無しに戻す）
  useEffect(() => {
    useStackedLists.getState().setShown(fullMim ? 'calendar' : current)
  }, [current, fullMim])
  useEffect(() => {
    useStackedLists.getState().setLayout({ width, fullMim })
  }, [width, fullMim])
  useEffect(
    () => () => {
      const lists = useStackedLists.getState()
      lists.setShown('calendar')
      lists.setLayout(null)
    },
    [],
  )

  // iPhone・iPad で打っている間のフリックでやめた時（■36。typingCancel.ts）は、打っていた所を表示中に留める（ページは動かさない。
  // 切り替えで移った時と同じく、次に画面に触れてページが動くまで。打っていた所が見えている所の外なら留めない）。続けてもう一度払うと、
  // そのリストを畳む（キーボードの高さで見え方が替わっても）
  useEffect(
    () =>
      provideShownHold((k) => {
        if (fullMim) return
        const band = viewBand()
        const boxes = paneBoxes()
        const box = boxes.find((b) => b.key === k)
        if (!box || seenHeight(band, box) <= 0) return
        pinned.current = k
        pinnedBy.current = 'typed'
        touched.current = null
        window.clearTimeout(timer.current)
        cancelAnimationFrame(settleFrame.current)
        setCurrent(k)
        note('typed', k, band, boxes)
      }),
    [fullMim],
  )

  // その場で畳む（■34。stackedFold.ts の foldListInPlace）
  useEffect(
    () =>
      provideStackedFold((k) => {
        if (fullMim) return
        const lists = useStackedLists.getState()
        if (lists.collapsed[k]) return
        const pane = document.getElementById(paneId(k))
        if (!pane) return
        // フォーカスがこのリストの中にあれば、見出しの畳む・開くボタンへ（カレンダーの見出しへは移さない）
        releaseFocusBeforeFold(pane)
        // 見出しが切り替えの列の下に隠れていれば、切り替えの列のすぐ下（飛んだ時と同じ所）まで戻すだけ（カレンダーへは戻さない）
        const margin = Number.parseFloat(getComputedStyle(pane).scrollMarginTop) || 0
        const top = foldScrollTop(pane.getBoundingClientRect().top, margin, window.scrollY)
        if (top !== null) window.scrollTo({ top, behavior: 'auto' })
        // ページの終わりが近い時は、畳んで縮む分だけいちばん下の空きを先に足す（ブラウザに位置を上へ止め直させない）
        keepScrollOnFold(spacer.current, pane, top ?? window.scrollY)
        pinned.current = null
        touched.current = null
        window.clearTimeout(timer.current)
        cancelAnimationFrame(settleFrame.current)
        lists.setCollapsed(k, true)
        // 畳む動き（180ms）でページが縮んでから、表示中を決め直す
        update.current()
        timer.current = window.setTimeout(() => update.current(), FOLD_MS + 40)
      }),
    [fullMim],
  )

  const jumpTo = (k: PaneKey) => {
    pinned.current = k
    pinnedBy.current = 'jump'
    touched.current = null
    setCurrent(k)
    // 畳んでいるリストを押した時は、そのリストを開いてから先頭へスクロールする（docs/SPEC.md の 3.5。→22 の I8）
    const lists = useStackedLists.getState()
    const opening = k !== 'calendar' && lists.collapsed[k]
    if (opening) lists.setCollapsed(k, false)
    const scroll = (behavior: ScrollBehavior) => {
      fitSpacer(k)
      document.getElementById(paneId(k))?.scrollIntoView({ block: 'start', behavior })
    }
    requestAnimationFrame(() => {
      scroll(scrollBehavior())
      // 読み上げ・キーボードでも移った先から続けられるように、区切りの見出しへフォーカスを移す
      document.getElementById(headingId(k))?.focus({ preventScroll: true })
      settleAfterJump(k)
    })
    window.clearTimeout(timer.current)
    cancelAnimationFrame(settleFrame.current)
  }

  /**
   * 飛んだ後、なめらかなスクロールと開く動き（180ms）が終わってから（ページの位置が替わらず、スクロールの出来事も来ない描画が
   * SCROLL_STILL_FRAMES 続いた）、区切りの見出しが切り替えの列のすぐ下（scroll-margin-top）に無ければ、なめらかにせずすぐそこへ
   * 合わせ直す。なめらかなスクロールの途中で位置を替えると、ブラウザによってはその後も残りのスクロールを足して行き過ぎるので、止まる
   * まで待つ。ただ、重い時は、なめらかなスクロールが別のスレッドで進んでいる間も、ページから読む位置が古いまま続いて止まって見える
   * ことがあり、そこで合わせ直すと、Chromium は次の描画で進んでいた分を足して行き過ぎる（CI 65）。そこで、合わせ直して動かした時は
   * そこで終えず、その後の描画（スクロールの出来事）が来てまた止まるのを待って、合わせ直した所のままなら終え、ずれていればもう一度
   * 合わせ直す（合わせ直すとなめらかなスクロールは止まるので、ふつうは2回目で合う。動かすのは JUMP_ALIGN_MAX 回まで）。
   * 合わせ直さなかった時（合っていた時）と、合わせ直した所で止まったのを確かめた後は、留めたままでも位置を替えない（読み上げの
   * 操作・プログラムで送ったのを戻さない）。ただ、合わせ直してすぐの数回の描画の間に、画面に触れずに（指・マウス・ホイール・キー
   * 無しで）ページが動いた時は、残りが足されたのと見分けられないので、残りとみなして戻す。確かめは JUMP_SETTLE_MAX_MS +
   * JUMP_SETTLE_AFTER_MS で終える。自分でスクロールし始めた時（固定を外した時）・打っていた所に留めた時・畳んだ時・もう一度
   * 飛んだ時・画面を離れた時はやめる
   */
  const settleAfterJump = (k: PaneKey) => {
    const started = performance.now()
    let lastY = Number.NaN
    let lastScrolls = -1
    let still = 0
    /** 合わせ直して動かした時のページの位置と、その時までのスクロールの出来事の数（まだ動かしていない時は NaN・-1） */
    let movedY = Number.NaN
    let movedScrolls = -1
    /** 合わせ直して動かした回数 */
    let moves = 0
    const step = () => {
      if (pinned.current !== k) return
      const y = window.scrollY
      const n = scrolls.current
      // 位置が同じでもスクロールの出来事が来たら数え直す（描画の番が本当の描画と結び付かない時は、合わせ直した分の出来事が、止まって
      // 見えた後に遅れて来るので、その後も SCROLL_STILL_FRAMES の間は残りが足されないかを見る）
      still = y === lastY && n === lastScrolls ? still + 1 : 0
      lastY = y
      lastScrolls = n
      const waited = performance.now() - started
      // 動かした後は、その後の描画（スクロールの出来事）が来てから止まった所を見る
      const rested = waited >= FOLD_MS + 40 && still >= SCROLL_STILL_FRAMES && n !== movedScrolls
      const late = Number.isNaN(movedY) && waited >= JUMP_SETTLE_MAX_MS
      if (rested || late) {
        // 合わせ直した所のまま（残りは足されていない。その後に区切りの大きさが替わってずれても追わない）・合っている: 終える
        if (y === movedY || !alignTo(k)) return
        moves += 1
        if (moves >= JUMP_ALIGN_MAX) return
        movedY = window.scrollY
        movedScrolls = n
      }
      if (waited < JUMP_SETTLE_MAX_MS + JUMP_SETTLE_AFTER_MS) settleFrame.current = requestAnimationFrame(step)
    }
    settleFrame.current = requestAnimationFrame(step)
  }

  /**
   * 区切りの見出しを、切り替えの列のすぐ下へすぐ合わせる（いちばん下の空きも合わせ直す。合っていれば動かさない）。動かしたかを返す
   */
  const alignTo = (k: PaneKey): boolean => {
    const pane = document.getElementById(paneId(k))
    if (!pane) return false
    fitSpacer(k)
    const margin = Number.parseFloat(getComputedStyle(pane).scrollMarginTop) || 0
    const off = pane.getBoundingClientRect().top - margin
    if (Math.abs(off) <= 1) return false
    window.scrollTo({ top: Math.max(0, window.scrollY + off), behavior: 'auto' })
    return true
  }

  /**
   * 下の区切りが短くて（畳んだリストが続くなど）、押した区切りの見出しが切り替えの列の下まで上がれない時は、いちばん下に
   * 足りない分だけ空きを足す（押した区切りの先頭へ必ずスクロールできるように。カレンダーへ飛んだ時などは 0 に戻る）
   */
  const fitSpacer = (k: PaneKey) => {
    const pane = document.getElementById(paneId(k))
    const space = spacer.current
    if (!pane || !space) return
    const margin = Number.parseFloat(getComputedStyle(pane).scrollMarginTop) || 0
    const target = pane.getBoundingClientRect().top + window.scrollY - margin
    const maxScroll = document.documentElement.scrollHeight - window.innerHeight - space.offsetHeight
    space.style.height = `${Math.max(0, Math.ceil(target - maxScroll))}px`
  }

  return (
    <main className={`top top-stacked${fullMim ? ' is-full-mim' : ''}`} data-testid="top-page" data-width={width}>
      {!fullMim ? (
        <nav ref={switcher} className="top-switcher" aria-label="カレンダーとリストへ移動" data-testid="top-switcher">
          {PANES.map((k) => (
            <button
              key={k}
              type="button"
              className="top-switcher-btn"
              aria-current={current === k ? 'true' : undefined}
              aria-controls={paneId(k)}
              onClick={() => jumpTo(k)}
              data-testid={`top-jump-${k}`}
            >
              {k === 'calendar' ? (
                <span className="top-switcher-name is-ja">カレンダー</span>
              ) : (
                <>
                  <span className="top-switcher-name">{LIST_INFO[k].short}</span>
                  <span className="top-switcher-count">
                    <span aria-hidden="true">{counts[k]}</span>
                    <span className="visually-hidden">（まだ済んでいない {counts[k]}件）</span>
                  </span>
                </>
              )}
            </button>
          ))}
        </nav>
      ) : null}
      <div ref={stack} className="top-stack">
        <section
          id={paneId('calendar')}
          className="top-pane top-calendar"
          aria-label={mimOpen ? 'MIM' : 'カレンダー'}
          data-testid="calendar-area"
        >
          {mimOpen ? (
            <MimPlaceholder headingId={headingId('calendar')} />
          ) : (
            <CalendarView width={width} headingId={headingId('calendar')} />
          )}
        </section>
        {!fullMim
          ? LIST_ORDER.map((key) => (
              <ListPane
                key={key}
                list={key}
                width={width}
                count={counts[key]}
                id={paneId(key)}
                headingId={headingId(key)}
                // S↔M でもリストは作り直さない（MIM を開いている時は、S で MIM を全面にしてリストを隠す）
                keepAcrossM={!mimOpen}
              />
            ))
          : null}
      </div>
      <div ref={spacer} className="top-stack-spacer" aria-hidden="true" data-testid="top-stack-spacer" />
    </main>
  )
}
