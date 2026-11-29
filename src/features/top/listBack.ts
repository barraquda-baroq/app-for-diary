// S・M で開いているリストを、端からのフリック（iPhone・iPad。左右どちらでも）・OS の［戻る］（Android・PC）で畳む（docs/SPEC.md の
// 3.1・■34 の作者の答え）。履歴の決まり（src/history/popRules.ts の close-list）が、カレンダーの画面で listOpenNow が true の時に
// closeShownList を呼ぶ（src/App.tsx が履歴の handlers の listOpen・closeList に置く）。「進む」は何もしない。履歴に積まない。■25
// （もう一度［戻る］で閉じる）は構えない。
// - listOpenNow: 積んだ所の形・表示中（切り替えの列の下線。見えている所にいちばん大きく見えている区切り。押した直後・打っている間の
//   フリックでやめた後は留めた所。3.5）・畳んだ状態（useStackedLists。StackedTop が出す）を stackModel.ts の listToClose に渡す。
//   StackedTop を出していない時（L・ほかの画面）は形が無いので false。決めるのに画面（DOM・ルーター・matchMedia）は読まない。設定で
//   記録を取っている時だけ、決めた時の形・表示中の決め方（stackedFold.ts の lastShown）とページの位置・見えている所（visualViewport）を
//   list-decide に控える（src/history/swipeLog.ts。作者の報告（22.）で、表示中がどこと決まっていたかを後で調べるため。開発）
// - closeShownList: 表示中のリストの入力欄の打ちかけを捨て（common/listDraft.ts の discardListDraft。聞かない・足さない。変換の途中なら
//   決めずに捨てる。その場の直しは捨てない）、ページの位置を跳ばさずに畳む（stackedFold.ts の foldListInPlace。カレンダーへ
//   スクロールで戻さない・フォーカスはそのリストの中にあった時だけそのリストの見出しの畳む・開くボタンへ）
// - 見出しの［▾］で畳む・切り替えの列で別のリストへ移る・幅が L になる時は、打ちかけを今までどおり残す（ここを通らない）
// - リストのメニュー・小窓（行の「…」・日付のメニュー・小さな月のカレンダー・チップのメニュー・［指定］の小窓）が開いている時の「戻る」は、
//   ここへ来る前に履歴の consumePop（closeApp.ts の consumeBackPress・common/listPopups.ts）がそれだけを閉じて使い切る（畳まない・
//   打ちかけも残す。開発）。畳んで打ちかけを捨てるのは、何も開いていない時の次の「戻る」
import { swipeLog, swipeLogEnabled } from '../../history/swipeLog'
import { useStackedLists, type ListKey } from '../../store/uiStore'
import { discardListDraft } from '../lists/common/listDraft'
import { listToClose } from './stackModel'
import { foldListInPlace, lastShown } from './stackedFold'

/** 今、畳むリスト（無ければ null） */
function shownOpenList(): ListKey | null {
  const { layout, shown, collapsed } = useStackedLists.getState()
  return layout === null ? null : listToClose({ ...layout, shown, collapsed })
}

/** 今、畳むリストがあるか（L・ほかの画面では false） */
export function listOpenNow(): boolean {
  const list = shownOpenList()
  if (swipeLogEnabled()) logDecide(list)
  return list !== null
}

/**
 * 決めた時の形を控える（記録を取っている時だけ呼ぶ）: 幅・S の全面の MIM か・表示中・その所を畳んでいるか・決めた物、表示中の決め方
 * （by: jump = 切り替えの列で押した物に留めた・typed = 打っていた所に留めた・view = 見えている高さで決めた）とその区切りが見えている
 * 高さ（seen）・見えている所の高さ（band）、ページの縦の位置・見えている所の上の端と高さ（px に丸める）
 */
function logDecide(result: ListKey | null): void {
  const { layout, shown, collapsed } = useStackedLists.getState()
  const vv = window.visualViewport
  const note = lastShown()
  swipeLog('list-decide', {
    width: layout?.width ?? null,
    fullMim: layout?.fullMim ?? null,
    shown,
    collapsed: shown === 'calendar' ? null : collapsed[shown],
    result,
    by: note?.by ?? null,
    seen: note?.seen ?? null,
    band: note?.band ?? null,
    scrollY: Math.round(window.scrollY),
    vvTop: Math.round(vv?.offsetTop ?? 0),
    vvHeight: Math.round(vv?.height ?? window.innerHeight),
  })
}

/** 表示中のリストを畳む（上の決まり。畳むリストが無ければ何もしない） */
export function closeShownList(): void {
  const list = shownOpenList()
  if (list === null) return
  discardListDraft(list)
  foldListInPlace(list)
}
