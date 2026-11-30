// 登録・詳細の小さな画面（L は真ん中・M/S は下からのシート）の開け閉めと履歴（docs/SPEC.md の 3.1・3.8。D03・確かめ A3）。
// 開く時は行き先を変えずに、同じ行き先を履歴の state.sheet に積む（URL に予定の id を出さない。スマホの「戻る」で閉じられる）。
// ［×］・Esc・背景・登録・削除で閉じる時は履歴を1つ戻す（戻る物が無い時は state.sheet を外して置き換える）。OS の「戻る」（Android・PC）でも
// 同じく閉じる。iPhone・iPad の画面の端からのフリックでも左右どちらでも閉じる（登録の画面は書きかけでも聞かずに捨てる。■27。
// src/history/popRules.ts が決める。3.1）。iPhone・iPad では、積む・戻るはアプリの中の行き先の並びだけで、ブラウザの履歴は1つのまま
// （src/history/singleEntryHistory.ts）なので、開く時も待たずにすぐ開く。
// 中の小さな画面（削除の確かめ・複製・日付や時刻の一覧）は積まない（WP9）。小さな画面を出すのは common/SheetHost.tsx（カレンダーから
// 開いた登録・詳細）と src/features/lists/ListSheetHost.tsx（リストから開いた物: Task List の「タスク」の詳細・Routine List と
// Favorite List の［詳しく］のパネル・Favorite List の［予定にする］の登録。docs/SPEC.md の 3.1・3.6・12.2・12.3）。
// リストから開く物も、開け閉めと履歴はカレンダーから開く物と同じ（iPhone・iPad はアプリの中の行き先の並びに積むだけ。開発）
// iPhone・iPad で、中の欄が日本語の変換の途中に閉じる時（［×］・背景・［登録］・削除など）と、別の小さな画面に替える時（複製のお知らせの
// ［開く］）は、先に欄から外し、変換が終わってから閉じる・替える（WebKit は外した後に変換を決める。その前に欄を外すと、その後はどの欄に
// 打っても字が入らなくなる。src/ui/compositionEnd.ts。端からのフリックで閉じる時は src/history/singleEntryHistory.ts が同じく待つ）
import { useContext, useMemo } from 'react'
import { UNSAFE_DataRouterContext, useNavigate, type Location } from 'react-router-dom'
import type { ID } from '../../../domain/types'
import { deferUntilCompositionEnd, replaceAfterCompositionEnd } from '../../../ui/compositionEnd'
import { currentPopSource } from '../../../ui/device'
import type { RegisterInit, SheetLocationState, SheetState } from './types'

/**
 * このページの読み込みの印。小さな画面を開いた時に state に一緒に置き、読み込み直した後に残った state.sheet と
 * 見分ける（読み込み直した後の登録の画面は開き直さない、詳細は予定があれば開き直す。D03）
 */
export const PAGE_ID = `p${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`

/** 履歴の state（小さな画面の印と、それを開いたページの印。MIM の印などほかの物と並ぶ） */
export interface SheetHistoryState extends SheetLocationState {
  /** 小さな画面を開いた時のページの読み込みの印（PAGE_ID） */
  sheetPage?: string
}

/**
 * 履歴の state から、開いている小さな画面（無ければ null）。形の正しくない印（id・開始日の無い物、from が決まった字でない物、
 * 知らない kind）は印でない（null。カレンダーのまま）
 */
export function sheetOf(state: unknown): SheetState | null {
  if (!state || typeof state !== 'object') return null
  const sheet = (state as SheetHistoryState).sheet as (Partial<SheetState> & { from?: unknown }) | null | undefined
  if (!sheet || typeof sheet !== 'object') return null
  switch (sheet.kind) {
    case 'register':
      if (!sheet.init || typeof sheet.init.start !== 'string') return null
      return sheet.from === undefined || sheet.from === 'favorite' ? (sheet as SheetState) : null
    case 'detail':
      if (typeof sheet.id !== 'string') return null
      return sheet.from === undefined || sheet.from === 'task' ? (sheet as SheetState) : null
    case 'routine':
    case 'favorite':
      return typeof sheet.id === 'string' ? (sheet as SheetState) : null
    default:
      return null
  }
}

/**
 * リストから開いた小さな画面か（Task List の「タスク」の詳細・Routine List と Favorite List の［詳しく］・Favorite List の［予定にする］の
 * 登録。src/features/lists/ListSheetHost.tsx が出す。そうでない物はカレンダーから開いた物で common/SheetHost が出す）
 */
export function isListSheet(sheet: SheetState): boolean {
  return sheet.kind === 'routine' || sheet.kind === 'favorite' || sheet.from !== undefined
}

/** その小さな画面の印が、このページの読み込みの後に開いた物か（読み込み直す前の物でないか） */
export function openedOnThisPage(state: unknown): boolean {
  return Boolean(state && typeof state === 'object' && (state as SheetHistoryState).sheetPage === PAGE_ID)
}

/** 履歴の state から小さな画面の印を外した物（ほかの物は残す） */
function withoutSheet(state: unknown): Record<string, unknown> {
  if (!state || typeof state !== 'object') return {}
  const rest = { ...(state as Record<string, unknown>) }
  delete rest.sheet
  delete rest.sheetPage
  return rest
}

/** 閉じるために履歴を戻している所（同じ所でもう一度押しても2つ戻らないように。key と時刻） */
let popping: { key: string; at: number } | null = null
/** 戻るのを止められた（書きかけの確かめで［戻る］を選んだ）時に、もう一度閉じられるようになるまで */
const POP_GUARD_MS = 1000

export interface ItemSheets {
  /**
   * 登録の画面を開く（12.2。初めの値: 開始日・区分・時刻・件名・メモ）。from 'favorite' は Favorite List の［予定にする］
   * （並びに積まない・書きかけの確かめは入れて開いた値から変えた時だけ。開発）
   */
  openRegister: (init: RegisterInit, opts?: { from?: 'favorite' }) => void
  /** 予定の詳細の画面を開く（12.3。カレンダーから。題は「予定」） */
  openDetail: (id: ID) => void
  /** Task List の［詳しく］: 予定の詳細の画面を「タスク」の題で開く（L は右の列の上のパネル。12.3・3.6） */
  openTaskDetail: (id: ID) => void
  /** Routine List の［詳しく］のパネルを開く（14.2） */
  openRoutineDetail: (id: ID) => void
  /** Favorite List の［詳しく］のパネルを開く（15.4。開発） */
  openFavoriteDetail: (id: ID) => void
  /** 開いている小さな画面を閉じる（［×］・Esc・背景・登録・削除の後。履歴を1つ戻す） */
  closeSheet: () => void
}

/**
 * 押した時の今の行き先を読む物（描いた時の行き先ではなく、ルーターが今いる所）。開く・閉じるは、開いた部品が消えた後に
 * 呼ばれることがある（複製のお知らせの［開く］を、元の詳細を閉じてから押す・削除の確かめの間に「戻る」で閉じた後に［削除］を押す）。
 * 描いた時の行き先で決めると、閉じた後のカレンダーの履歴を小さな画面で置き換えたり、もう1つ前の画面まで戻ったりする。
 * データのルーター（src/App.tsx の createHashRouter・テストの createMemoryRouter）の中だけで使う（useBlocker と同じ）
 */
export function useCurrentLocation(): () => Location {
  const data = useContext(UNSAFE_DataRouterContext)
  if (!data) throw new Error('useCurrentLocation はデータのルーターの中で使います')
  const { router } = data
  return useMemo(() => () => router.state.location, [router])
}

/** 小さな画面を開いた state を積む（もう開いている時は、その画面を替える: 置き換える）。行き先は今いる所のまま */
function open(navigate: ReturnType<typeof useNavigate>, location: Location, sheet: SheetState): void {
  const state: SheetHistoryState = { ...withoutSheet(location.state), sheet, sheetPage: PAGE_ID }
  void navigate(location.pathname, { state, replace: sheetOf(location.state) !== null })
}

/**
 * 登録・詳細の小さな画面を開く・閉じる（どの部品からも呼べる）。返す物は描き直しても同じ物（行き先が変わっても作り直さないので、
 * React.memo のカード・行に渡しても描き直さない）。開く・閉じるは押した時の今の行き先から決める
 */
export function useItemSheets(): ItemSheets {
  const navigate = useNavigate()
  const current = useCurrentLocation()
  return useMemo(() => {
    const closeNow = () => {
      const location = current()
      if (!sheetOf(location.state)) return
      if (popping && popping.key === location.key && Date.now() - popping.at < POP_GUARD_MS) return
      if (location.key !== 'default') {
        popping = { key: location.key, at: Date.now() }
        void navigate(-1)
      } else {
        // 戻る物が無い（この行き先を小さな画面の印付きで開いた）時は、印を外して置き換える
        void navigate(location.pathname, { replace: true, state: withoutSheet(location.state) })
      }
    }
    const openSheet = (sheet: SheetState) => {
      const location = current()
      // iPhone・iPad で、開いている小さな画面を替える（中の欄を外す）時に欄が変換の途中: 先に欄から外し、変換が終わってから替える
      // （複製のお知らせの［開く］は指で押しても欄から外れない。待っている間に閉じた・移った時は何もしない）
      if (sheetOf(location.state) !== null && currentPopSource() === 'edge-flick') {
        const key = location.key
        if (replaceAfterCompositionEnd(() => current().key === key && open(navigate, current(), sheet))) return
      }
      open(navigate, location, sheet)
    }
    return {
      openRegister: (init, opts) =>
        openSheet(opts?.from ? { kind: 'register', init, from: opts.from } : { kind: 'register', init }),
      openDetail: (id) => openSheet({ kind: 'detail', id }),
      openTaskDetail: (id) => openSheet({ kind: 'detail', id, from: 'task' }),
      openRoutineDetail: (id) => openSheet({ kind: 'routine', id }),
      openFavoriteDetail: (id) => openSheet({ kind: 'favorite', id }),
      closeSheet: () => {
        // iPhone・iPad で変換の途中: 先に欄から外し、変換が終わってから閉じる（待っている間に閉じた・移った時は何もしない）
        if (currentPopSource() === 'edge-flick') {
          const key = current().key
          if (deferUntilCompositionEnd(() => current().key === key && closeNow())) return
        }
        closeNow()
      },
    }
  }, [navigate, current])
}
