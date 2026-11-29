// S・M の積んだ所の決まり（docs/SPEC.md の 3.1・3.5・■34）。画面に頼らない純粋な決まり（*Model.ts。src/features/calendar/purity.test.ts）
// - shownPane: 表示中（切り替えの列の下線）の区切り。見えている所（切り替えの列の下の端から、画面の下の端まで）に見えている高さが
//   いちばん大きい区切り（同じ高さならより上の物。畳んだリストは見出しの行だけの高さ。いちばん下の空きは区切りでないので数えない）。
//   測るのと、押した直後・打っている間のフリックでやめた後に留めるのは StackedTop（TopPage.tsx）
// - listToClose: 「開いているリスト」。端からのフリック（iPhone・iPad。左右どちらでも）・OS の［戻る］（Android・PC）で畳むリスト。
//   S・M だけで、S の全面の MIM でない時に、表示中が開いているリストの時だけそのリスト。L（iPad の横向きも）・カレンダーが表示中・
//   そのリストを畳んでいる時は null（今までどおりモードを回す・閉じるか聞く）
import type { ListKey, PaneKey, WidthClass } from '../calendar/common/types'

export type { PaneKey }

/** 畳むリスト（無ければ null） */
export function listToClose(s: {
  width: WidthClass
  fullMim: boolean
  shown: PaneKey
  collapsed: Readonly<Record<ListKey, boolean>>
}): ListKey | null {
  if (s.width === 'L' || s.fullMim) return null
  if (s.shown === 'calendar') return null
  return s.collapsed[s.shown] ? null : s.shown
}

/** 区切りの縦の位置（画面の上からの px。getBoundingClientRect の top・bottom） */
export interface PaneBox {
  key: PaneKey
  top: number
  bottom: number
}

/** 見えている所（view）に見えている、その物（box）の高さ（px。重ならなければ 0） */
export function seenHeight(view: { top: number; bottom: number }, box: { top: number; bottom: number }): number {
  return Math.max(0, Math.min(box.bottom, view.bottom) - Math.max(box.top, view.top))
}

/**
 * 表示中の区切り: 見えている所（view）に見えている高さがいちばん大きい区切り（panes は上から順。同じ高さならより上の物）。どれも
 * 見えていなければ、上の端が見えている所の上の端より上にある物のうちいちばん下の物（無ければカレンダー）
 */
export function shownPane(view: { top: number; bottom: number }, panes: readonly PaneBox[]): PaneKey {
  let best: PaneKey | null = null
  let most = 0
  for (const p of panes) {
    const seen = seenHeight(view, p)
    if (seen > most) {
      most = seen
      best = p.key
    }
  }
  if (best) return best
  let above: PaneKey = 'calendar'
  for (const p of panes) if (p.top <= view.top) above = p.key
  return above
}
