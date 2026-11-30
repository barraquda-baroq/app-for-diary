// すばやく足す（docs/SPEC.md の 12.1・6.13・D31・D42・AMB-ITEMS-21・D44・22. の段階2の終わりの確かめ）。ウィークリーの各日・各段の
// 「＋」、デイリーの各区切りの「＋ 予定を足す」の行が、その場でこの1行の入力欄に替わる（画面が出す・閉じる）。
// - 件名だけを打って Enter か［足す］（入力欄の右の端の✓）で足す。開始日と区分は押した場所（date・kind）、締め切り日・時刻は無し、
//   origin: 'calendar'・listed: false、order は今（足した予定はその日・その段の時刻の無い1日の予定のいちばん後に出る。7.5）。
//   細かい項目は後で詳細で
// - Enter・［足す］で足した後は開いたまま（空に戻り、フォーカスも入力欄に残る）。足した予定は入力欄のすぐ上に出るので目立たせない
// - 入力欄の外を押した時と、押さずにフォーカスが外れた時（iPhone のキーボードの上の✓（完了）・キーボードを閉じた）は、字があれば
//   足してから閉じ、「『件名』を足しました［元に戻す］」を出す（［元に戻す］はゴミ箱へ移して書きかけに戻す）。どちらの足し方も、
//   元に戻す・やり直すの並びに積む（ツールバーの元に戻すでも、ゴミ箱へ移して書きかけに戻す。やり直すとゴミ箱から戻し、戻した字が
//   書きかけのままなら消す。7.13）。作者が iPhone で、
//   キーボードの上の✓を押しても何も起きず（✓は入力欄からフォーカスを外すだけで、前の作りはそれを窓の切り替えと同じに扱い何も
//   しなかった）、外を押すと閉じて字が消えたように見えた（書きかけには控えていたが、次に開くまで見えない）ことへの直し
//   （22. の段階2の終わりの確かめ）。空の時は、どちらも足さずに閉じる。日本語の変換を決める前に外れた時も、見えている字で足す
//   （変換中かでは分けない。iPhone で変換を決めずに✓を押した時に、また何も起きないことが無いように）
// - 変換中（IME で字を組み立てている間。日本語の変換など）に［足す］を押した時は、押した時（pointerdown）に入力欄から一度フォーカスを
//   外して変換を決めてもらい（外れるとブラウザ・キーボードが変換中の字を決める）、［足す］で離した時（pointerup）に入力欄へ
//   フォーカスを戻し、変換の終わり（compositionend。来なければ COMMIT_WAIT_MS）の後に、決まった字を1回だけ足して空に戻す（開発。
//   22. の段階2の終わりの確かめ）。作者が iPhone で、変換を決める前に［足す］を押すと、足した後もキーボードの変換候補が残り続けた:
//   前の作りは［足す］でフォーカスを入力欄に残した（mousedown を止めた）ので、押しても変換が終わらず、変換中のまま入力欄を空にして
//   いた。iPhone のキーボード（変換中の字と候補）は、ページが字を書き換えても知らされず、入力欄の中身と食い違ったまま残る。
//   外すのは pointerdown（指の時は離すより前の別の出来事。同じ出来事の中で外してすぐ戻すと、iPhone は外れたことをキーボードへ
//   伝えない）。戻すのは離した出来事の中（iPhone はそうでないとキーボードが出ない。続く click の中でもう一度戻す）。
//   離した時に決めるのは、外したのでキーボードが閉じ始め、画面が縦に動いて、click が指の下に来た別の物へ行くことがあるため
//   （その click・mousedown は捨てる。指は押した［足す］に捕まえられているので、離した出来事は［足す］に来る）。マウスを［足す］の外で
//   離した時と、指を横へなぞって［足す］の横の幅の外で離した時は、足さずに入力欄へ戻す。押した指でスクロールした
//   （pointercancel）時は、キーボードを閉じた時と同じ（iPhone・iPad で画面の端の幅の中の［足す］を押した指は、端からのフリックの
//   指かもしれないので、指を離した後に決める。フリックなら下のとおり足さずに閉じる。■36）。押した出来事の無い click（読み上げの
//   操作など）は、その中で外して戻す（iPhone ではキーボードへ伝わらないことがある。できるだけの扱い）
// - 足さずに閉じるのは Esc と、キーボード（Tab）でフォーカスを外の物へ移した時（書きかけは残り、次に開くと出る。［足す］へは Tab で
//   移れ、その次の Tab で外へ出ると閉じる）と、iPhone・iPad の端からのフリックの時（下。この時だけ書きかけも捨てる）と、
//   外を押してそのままカードをドラッグした時（WeekDnd が quickAddDragStarted で伝える。
//   離した後に、ドラッグのお知らせと重ねて足さない。ドラッグを Esc でやめた時も足さない）。窓・アプリの切り替えで外れただけの時と、
//   ドラッグを始めて画面がフォーカスを外した時（押している間なので、押した方で決める）は、足さず閉じない
// - 外を押した指でなぞってスクロール・拡大した時（ブラウザが指を受け取った pointercancel）は、外を押したとは扱わない。フォーカスが
//   入力欄に残っていれば（指でなぞってもフォーカスは動かない）、足さず閉じない（キーボードを出したまま週を見て、続けて打てる）
// - 日本語の変換中の Enter（isComposing・Safari の keyCode 229）と、空白だけの件名では足さない（D42）
// - iPhone・iPad で変換の途中（下線の付いたかな）に外を押した時は、押した時（pointerdown）に入力欄から外してキーボードに変換を決めて
//   もらう（■15 の［足す］と同じ。押している間に決まる）。押し終わってもまだ変換の途中なら、入力欄を残したまま変換が終わってから
//   （終わりが来なければ 0.3秒で）足して閉じる（iPhone・iPad の WebKit は外した後に変換を決める。決める前に入力欄を外すと、その後は
//   どの欄に打っても字が入らなくなる。src/ui/compositionEnd.ts。22. の「段階3の2回目の答えの結合の版（c36306b）を試した答え（入力のキャンセルの後に打てなくなる）」）。押した指で
//   なぞってスクロールした時は、今までどおり閉じず、入力欄へ戻す
// - 外を押して閉じる時は、押し終わってから閉じる（開発）: 押した時（pointerdown）にすぐ閉じると、入力欄が元の行に戻って下の物が
//   上へずれ（ウィークリーの S は入力欄 40px が「＋」の行 28px に戻る）、指を離した時（click）に指の下にあるのが押した物と違う物に
//   なる（違う予定の詳細が開く・違う予定が完了になる）。押した所からドラッグを始めた時（ウィークリー）も、並びが掴んだカードの下で
//   動かないようにする。そこで click の時（離してから CLICK_WAIT_MS たっても click が来ない時も）に、足して閉じる。
//   押した物の操作（click）は、閉じる前の並びのままで決まる。押していない時（Esc・Tab）はすぐ閉じる。押し終わる前に画面が外した
//   時（なぞって前後の日へ移った）も、字があれば足す
// - 押さずに外れたフォーカスは、BLUR_SETTLE_MS 待ってから決める（窓・アプリの切り替えは、要素の blur の後に window の blur・
//   見えなくなる出来事が来ることがある。来たら決めるのをやめる。その間に押した時は、押した方で決める）
// - 書きかけは diary-studio:draft:quick:{日付}:{区分} に控え（閉じても残し、同じ日・同じ区分で開き直すと戻る）、足したら消す。
//   端からのフリックで閉じた時も消す（下）。［元に戻す］で戻した字は、同じ日・同じ区分の入力欄が空で開いていれば、そこにも出す
// - iPhone・iPad の端からのフリック（cancelQuickAddByFlick。src/features/top/typingCancel.ts が、履歴の consumePop（closeApp.ts の
//   consumeBackPress）から呼ぶ。画面の端から払った指は、アプリが window で受け取る: src/history/edgeFlick.ts。前の版が残した履歴への
//   iPhone の身振りも同じ）は、入力をやめるだけ: 字があっても足さずに閉じ（flick。作者「入力確定前の内容で払ったものは登録しない」。
//   22. の a228a81 を試した答え）、打った字も捨て（その日・その区分の書きかけを消す。同じ日・同じ区分で開き直すと空。聞かない。作者
//   「文字残しは必要ないです」。22. の「端からのフリックの3回目の直した版（788e842）を試した答え」）、入力欄からフォーカスを外す
//   （キーボードを閉じる。外れた時にブラウザが変換の途中の字を決めて書いても、書きかけには入れない）。変換の途中だった時は、先に
//   入力欄から外し、変換が終わってから閉じる（iPhone・iPad の WebKit は外した後に変換を決める。その前に入力欄を外すと、WebKit の
//   変換の印が消えた字を指したまま残り、その後はどの欄に打っても字が入らなくなった。src/ui/compositionEnd.ts。22. の「段階3の2回目の
//   答えの結合の版（c36306b）を試した答え（入力のキャンセルの後に打てなくなる）」。待っている間に WebKit がキーボードで変換を決めるために入力欄へフォーカスを戻しても、またすぐ外す:
//   キーボードを開き直さない）。モードは替えず、ページも
//   動かさない（そのフリックは使い切る。作者「カレンダーのクイック入力（年月週日の右の＋ではない方）も、入力画面をキャンセルする
//   だけでモード移行は必要ないです、画面の上下移動もなし」。22. の ■36。前の版は、閉じてからモードを回していた。入力欄が見える所の
//   上の外にある時に、閉じて「＋」の行に戻って縮んでも見えている物が動かないようにするのは、src/features/top/keepOnScreen.ts）。外を押して
//   押し終わりを待っていた分も足さない。変換を決める前に［足す］で押し終えた分（変換の終わりを待っている間）は、押した時に決めた
//   ので足す。iPhone・iPad で画面の端（左右の端の幅の中。初めは 44px。設定の「開発」で選ぶ。
//   edgeOfScreen で、端からのフリックと同じ幅で決める）を指で押した時は、外を押したとはまだ扱わず、離した時に決める（端からのフリックの
//   指: 動かさずに離せば外を押した時と同じく押し終わってから足して閉じ、払って離せば、ここでは閉じず足さない（フリックになれば上の
//   とおり閉じる）。12.1）。端を押している間に
//   入力欄から外れたフォーカス（キーボードの✓・ドラッグを掴んだ時に画面が外した）も、離した時に決める（払って離した時は、押さずに
//   外れた時と同じく少し待ってから決める）。端を押した指のまま長押しでカード・●を掴んだ（quickAddDragStarted）時は、外を押して
//   ドラッグした時と同じく、離した後に足さずに閉じる（書きかけは残る。端の幅を広げて、端の幅の中にもカード・●が来るため）。前の版が
//   残した履歴へ iPhone の身振りが始まって（アプリを閉じて開き直すまで。3.1）、入力欄と窓からフォーカスが外れた時も、窓の切り替えと
//   同じく足さず閉じない
// - ツールバーの元に戻す・やり直す（7.13）を押しても、開いている入力欄は閉じない（外を押したとは扱わない。フォーカスも入力欄に
//   残る。押した時に字を足してから戻すと、戻るのが今足した物になるため）。戻した・やり直したお知らせの［OK］（3.9・■26）も同じ
//   （閉じず、字も足さない。［OK］を押すのはお知らせを読み終えた時で、打っている字を決めた時ではないため）。どちらも KEEP_QUICK_ADD の
//   印の付いた物の上で押した時（src/ui/keepQuickAdd.ts）。元に戻す・やり直すでほかの週・日・モードへ移る時（今までどおり、足さずに
//   閉じて書きかけに残る）、iPhone・iPad で入力欄がまだ変換の途中なら、先に入力欄から外し、変換が終わってから移る（ボタンは入力欄から
//   外さないので、移ると変換の途中の入力欄が消え、その後はどの欄に打っても字が入らなくなった。moveAfterQuickAddComposition。
//   src/features/calendar/common/undoFeedback.ts が呼ぶ。待っている間に WebKit が戻したフォーカスはまたすぐ外す）
// - iPhone・iPad で入力欄が変換の途中のまま向きを変えて、並べ直すと入力欄が消える幅の区分に替わる時（L との行き来。S↔M の週。
//   src/ui/hooks.ts の useMediaQuery が、変換が終わってから並べ直す。src/ui/compositionEnd.ts の leaveAfterCompositionEnd）も、上と
//   同じく足さず閉じずに入力欄から外す（handleLeaveWhileComposing。画面が外したのを、押さずに外れた時（キーボードの✓）と取り違えて
//   足して閉じない。前はそうして、決めていない字が予定になり、並べ直しで消える時はその後どの欄にも打てなくなった）。S↔M の日は
//   並べ直しても入力欄を作り直さないので、外さずにすぐ並べ直す（フォーカスも変換もそのまま）。画面を替える前に外したのに残った時は
//   開いたまま（字もそのまま。フォーカスは戻さない: 入力欄を押すと続けて打て、外を押すと今までどおり足して閉じる）
// - iPhone・iPad でほかの欄（リストの入力欄など）から変換の途中に＋を押して開いた時は、WebKit がその欄へ変換を決めるために
//   フォーカスを戻しても閉じない（その欄が、変換が終わってからここへフォーカスを戻す。src/ui/compositionEnd.ts の
//   closeUnlessRefocused。前はキーボードでほかの物へ移した時と同じに閉じ、フォーカスとキーボードが前の欄に残った）
// - 開いた時・足した後に入力欄を見える所へ出す時は、画面の下のお知らせ（［OK］まで出す物など。3.9）と横に重なれば、その上まで
//   出す（revealQuickAddInput。4.9）
import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type FocusEvent,
  type KeyboardEvent,
  type MouseEvent as ReactMouseEvent,
  type PointerEvent as ReactPointerEvent,
} from 'react'
import { flushSync } from 'react-dom'
import { shortDateLabel } from '../../../../domain/dates'
import { toastText, undoText } from '../../../../domain/itemText'
import { ITEM_KIND_LABELS } from '../../../../domain/trash'
import type { ID, ItemKind } from '../../../../domain/types'
import { actions } from '../../../../store/actions'
import { getData } from '../../../../store/appStore'
import { quickDraftKey, readLocal, writeLocal } from '../../../../store/localDrafts'
import { swipeLog } from '../../../../history/swipeLog'
import { edgeOfScreen } from '../../../../history/edgeFlick'
import { attempt } from '../../../../store/uiStore'
import { itemChange, notifyUndoable, recordStep } from '../../../../store/undoStore'
import {
  afterCompositionEnd,
  closeUnlessRefocused,
  handleLeaveWhileComposing,
  isComposingIn,
  refocusedToConfirm,
} from '../../../../ui/compositionEnd'
import { currentPopSource } from '../../../../ui/device'
import { CheckIcon } from '../../../../ui/icons'
import { KEEP_QUICK_ADD } from '../../../../ui/keepQuickAdd'
import { scrollBehavior } from '../../../../ui/motion'
import { toastInset } from '../../../../ui/scrollWithin'
import { SWIPE_SLOP_PX } from '../swipe'
import { testIds } from '../testIds'
import { cls } from './itemLook'
import './parts.css'

/** 離してから click を待つ長さ（ms。軽く押した時の click はすぐ来る。来ない時（長押し・なぞった・ドラッグした）はこれで閉じる） */
export const CLICK_WAIT_MS = 300

/**
 * 押さずにフォーカスが外れてから、足して閉じると決めるまで待つ長さ（ms）。窓・アプリの切り替え（window の blur・見えなくなる）が
 * 後から来た時は足さない。iPhone のキーボードが閉じる動きより短い
 */
export const BLUR_SETTLE_MS = 120

/**
 * 変換を決める前に［足す］を押して入力欄からフォーカスを外してから、変換の終わり（compositionend）を待つ長さ（ms）。来なければ、
 * これで見えている字を決まった字として足す（iPhone は外れた後に変換の終わりを送らないことがある。外れた時にキーボードは変換を
 * 終えている）。軽く押して離すまでより短い（たいていは押し終える前に待ち終わる）
 */
export const COMMIT_WAIT_MS = 150

/**
 * 閉じたきっかけ: Esc・入力欄の外を押し終えた・キーボード（Tab）でフォーカスを外の物へ移した・押さずにフォーカスが外れた
 * （iPhone のキーボードの上の✓など）・外を押してそのままドラッグした（離した後。足さない）・iPhone・iPad の端からのフリック
 * （足さず、打った字も捨てる。モードは替えない。■36）
 */
export type QuickAddCloseReason = 'escape' | 'press' | 'focus' | 'blur' | 'drag' | 'flick'

/** 閉じる時に、字があれば足すきっかけ（外を押した・キーボードを閉じた） */
const ADDS_ON_CLOSE: ReadonlySet<QuickAddCloseReason> = new Set(['press', 'blur'])

export interface QuickAddProps {
  /** 足す日（開始日。'YYYY-MM-DD'） */
  date: string
  /** 足す区分 */
  kind: ItemKind
  /** 閉じる時（Esc・入力欄の外を押し終えた時・フォーカスを外へ移した時・キーボードを閉じた時。1回だけ呼ぶ） */
  onClose: (reason: QuickAddCloseReason) => void
  className?: string
}

/** 開いているすばやく足すの、ドラッグを始めた時に呼ぶ物（開いているのは1か所だが、外す時の取り違えが無いように組で持つ） */
const dragListeners = new Set<() => void>()

/**
 * ドラッグを始めた（WeekDnd の onDragStart。7.11）。開いているすばやく足すは、その押した分を「外を押した」ではなく「ドラッグした」と
 * して、離した後に足さずに閉じる（書きかけは残る）
 */
export function quickAddDragStarted(): void {
  for (const fn of dragListeners) fn()
}

/** 開いているすばやく足すの、端からのフリックで入力をやめる物（やめた時 true。Esc などでもう閉じていた時は false） */
const flickListeners = new Set<() => boolean>()

/** すばやく足すが開いているか（src/features/top/typingCancel.ts が、画面の端に指を置いた時に見る） */
export function quickAddOpen(): boolean {
  return flickListeners.size > 0
}

/** 開いているすばやく足すの入力欄（の ref） */
const openInputs = new Set<{ readonly current: HTMLInputElement | null }>()

/** 開いているすばやく足すの、変換が終わってから画面を移す物（待つ時 true） */
const moveListeners = new Set<(run: () => void) => boolean>()

/**
 * 元に戻す・やり直すでほかの週・日・モードへ移る前（iPhone・iPad。src/features/calendar/common/undoFeedback.ts が呼ぶ。12.1）: 開いている
 * すばやく足すの入力欄がまだ変換の途中なら、入力欄から外し（キーボードを閉じる。外れても足さず閉じない）、変換が終わってから run を
 * 1回だけ呼ぶ（true。その間に WebKit が変換を決めるために戻したフォーカスはまたすぐ外す。移ると今までどおり、足さずに閉じて書きかけに
 * 残る）。変換の途中でなければ false（呼んだ側がすぐ移る）
 */
export function moveAfterQuickAddComposition(run: () => void): boolean {
  for (const fn of moveListeners) if (fn(run)) return true
  return false
}

/**
 * 開いているすばやく足すの入力欄（フォーカスのある物を先に。無ければ null）。src/features/top/typingCancel.ts が、端からのフリックで
 * 閉じて「＋」の行に戻る前に、見えている物を保つために測る（keepOnScreen.ts）
 */
export function quickAddField(): HTMLElement | null {
  let first: HTMLElement | null = null
  for (const ref of openInputs) {
    const el = ref.current
    if (!el) continue
    if (el === document.activeElement) return el
    first ??= el
  }
  return first
}

/**
 * iPhone・iPad の端からのフリック（docs/SPEC.md の 3.1・12.1・22. の ■36。src/features/top/typingCancel.ts が呼ぶ）: 開いている
 * すばやく足すを、字があっても足さずに閉じ、打った字も捨て（flick。その日・その区分の書きかけを消す）、入力欄から外す（キーボードを
 * 閉じる）。モードは替えない。身振りが取った指は離す出来事が来ないので、押し終わりを待たない。やめた物があれば true
 */
export function cancelQuickAddByFlick(): boolean {
  let cancelled = false
  for (const fn of [...flickListeners]) cancelled = fn() || cancelled
  return cancelled
}

/**
 * 開いているすばやく足すの、書きかけを入力欄に戻す・消す物（書きかけの控えの名前ごと。［元に戻す］で、空で開いている欄に字を出す。
 * やり直すで、戻した字のままの欄を空にする）
 */
const openFields = new Map<string, { fill: (text: string) => void; clear: (text: string) => void }>()

/**
 * 入力欄を見える所まで出す（打つ欄は全部見えていることが大事なので、ページも動かしてよい。scrollIntoView）。画面の下のお知らせ
 * （［OK］まで出す「元に戻しました：…」など。3.9）と横に重なる時は、その上の端から 8px 上まで出す（お知らせの分は、送る間だけ欄の
 * 下の scroll-margin に足して見込ませる。4.9）。開いた時・足した後と、開いたまま元に戻す・やり直した時（undoFeedback.ts）に使う
 */
export function revealQuickAddInput(el: HTMLElement): void {
  const inset = toastInset(el)
  const margin = el.style.scrollMarginBottom
  if (inset > 0) el.style.scrollMarginBottom = `${inset}px`
  el.scrollIntoView({ block: 'nearest', behavior: scrollBehavior() })
  if (inset > 0) el.style.scrollMarginBottom = margin
}

/** 変換を決める Enter・変換をやめる Esc か（React の出来事は変換中かを持たないので元の出来事を見る。Safari は keyCode 229） */
function composing(e: KeyboardEvent): boolean {
  return e.nativeEvent.isComposing || e.keyCode === 229
}

/**
 * 押してもフォーカスを入力欄に残す（［足す］。iPhone のキーボードを閉じない・入力欄の blur を起こさない。変換中は、この前の
 * pointerdown で入力欄から外している）。フォーカスを移すのは mousedown（指の時も、離した後に来る）なので、そこだけ止める
 * （pointerdown を止めると、指の時は mousedown が来なくなり、止められない）
 */
function keepFocus(e: ReactMouseEvent): void {
  e.preventDefault()
}

/**
 * 足した予定を元に戻す・やり直すの並びに積む（7.13）。戻す（お知らせの［元に戻す］・ツールバーの元に戻す）とゴミ箱へ移し（30日は
 * 戻せる。18.5 の Claude が足した物を戻す時と同じ）、打った字を書きかけに戻す（その日・その区分に新しい書きかけが無い時だけ。次に
 * 開くと出る。同じ日・同じ区分の入力欄が空で開いていれば、そこにも出す）。やり直すとゴミ箱から戻し、戻した字が書きかけのままなら
 * 消す（入力欄に出したままなら空にする。同じ予定を二度足さないように）
 */
function recordAdd(id: ID, key: string, text: string) {
  return recordStep(undoText.added(text), [itemChange(id, null, getData().items[id])], {
    afterUndo: () => {
      if (readLocal(key)) return
      writeLocal(key, text)
      openFields.get(key)?.fill(text)
    },
    afterRedo: () => {
      if (readLocal(key) !== text) return
      writeLocal(key, null)
      openFields.get(key)?.clear(text)
    },
  })
}

export function QuickAdd({ date, kind, onClose, className }: QuickAddProps) {
  const key = quickDraftKey(date, kind)
  // 書きかけ（日付か区分が替わったら、その日・その区分の書きかけを読み直す）
  const [draft, setDraft] = useState(() => ({ key, text: readLocal(key) ?? '' }))
  if (draft.key !== key) setDraft({ key, text: readLocal(key) ?? '' })
  const text = draft.key === key ? draft.text : ''
  /** 足した数（足した予定が描かれた後に、入力欄を見える所に残すため） */
  const [added, setAdded] = useState(0)
  const box = useRef<HTMLDivElement>(null)
  const input = useRef<HTMLInputElement>(null)
  /** 今の値（window の出来事・後片付けから読む） */
  const latest = useRef({ date, kind, key, text, onClose })
  latest.current = { date, kind, key, text, onClose }
  /** もう閉じると決めた（外を押した時は pointerdown と、続くフォーカスの移りの両方が来るので、1回だけ伝える） */
  const closing = useRef(false)
  /** 押し終わるのを待ってから閉じる時の、閉じたきっかけ */
  const pending = useRef<QuickAddCloseReason | null>(null)
  /**
   * 押している（どこでも。pointerdown から、click・pointercancel・離して CLICK_WAIT_MS たつまで。指の時は、離した後に
   * フォーカスの移り（入力欄の blur）と click が来るので、離した所では終わらない）。timer は離した後の待ち
   */
  const press = useRef<{ timer?: number } | null>(null)
  /** 押さずに外れたフォーカスを決めるまでの待ち */
  const settleTimer = useRef<number | undefined>(undefined)
  /** 窓・アプリを離れた（window の blur・ページが見えなくなった。窓・ページ・入力欄へ戻ると外す） */
  const away = useRef(false)
  /** 今押している分でドラッグを始めた（quickAddDragStarted。離した後は足さずに閉じる） */
  const dragged = useRef(false)
  /** 変換中（compositionstart から compositionend まで。日本語に限らず IME の。入力欄にフォーカスが来た時は、変換していない所から） */
  const composingText = useRef(false)
  /**
   * 変換中に［足す］を押して入力欄から外した分（足すか決まるまで）。text は押した時に見えていた字、timer は変換の終わり
   * （compositionend か COMMIT_WAIT_MS）を待っている間だけある。add は［足す］で押し終えた（足すと決めた）。待ち終えて、押し終えて
   * いれば足す
   */
  const commit = useRef<{ text: string; timer?: number; add: boolean } | null>(null)
  /**
   * 変換中に［足す］を押した分（pointerdown から、離した後の click か CLICK_WAIT_MS まで。id は押した指・マウス、up は離した）。
   * この間の mousedown・click は、どこに来ても押した物の操作にしない
   */
  const addPress = useRef<{ id: number; up: boolean; edge: boolean } | null>(null)
  const addButton = useRef<HTMLButtonElement>(null)
  /**
   * 変換中に画面の端の幅の中の［足す］を指で押し、離さずにブラウザが指を取った（端からのフリックの指かもしれない）: 外れたフォーカスを
   * 決めるのは、指を離した後（touchend・touchcancel）。フリックになれば、その前に cancelQuickAddByFlick で足さずに閉じる
   */
  const edgeHeld = useRef(false)
  /** 端からのフリックでやめた（この後に来る入力の字は書きかけに入れない） */
  const discarded = useRef(false)
  /**
   * 閉じると決めた後、変換が終わってから閉じるのを待っている間（端からのフリックでやめた・iPhone・iPad で変換の途中に外を押した。
   * reason は閉じ方、stop で待つのをやめる）。move は、元に戻す・やり直すで画面が移るのを変換の終わりまで待っている間（閉じるのは
   * 移った画面。足さない）
   */
  const closeWait = useRef<{ reason: QuickAddCloseReason | 'move'; stop: () => void } | null>(null)
  /** iPhone・iPad で変換の途中に外を押した時に、押した時に入力欄から外した（押した指でなぞった時は、入力欄へ戻す） */
  const blurredForPress = useRef(false)
  /**
   * iPhone・iPad で画面の端を指で押した分（端からのフリックの指。id は押した指、x・y は押した所）。外を押したとはまだ扱わず、離した時に
   * 決める。この間に入力欄から外れたフォーカスも離した時に決め、この指でドラッグを始めたら外を押してドラッグした分にする（前の版が
   * 残した履歴へ iPhone の身振りが始まって、離す出来事も取り消しも来なかった指は、次に押すまで残る）
   */
  const edge = useRef<{ id: number; x: number; y: number } | null>(null)

  /** 字があれば足して、［元に戻す］付きで知らせる（閉じる時）。足せなかった（決まりに合わない件名）時は false */
  const addOnClose = (): boolean => {
    const { date, kind, key, text } = latest.current
    if (!text.trim()) return true
    const id = attempt(() => actions.addItem({ origin: 'calendar', title: text, kind, start: date }))
    if (!id) return false
    writeLocal(key, null)
    latest.current = { ...latest.current, text: '' }
    setDraft({ key, text: '' })
    notifyUndoable(toastText.added(text.trim()), recordAdd(id, key, text))
    return true
  }

  /**
   * 足して、開いたまま次を打てるようにする（入力欄の今の字で。変換中に［足す］を押した時は、変換を決めた後に、押した時に見えていた字
   * pressed を添えて呼ぶ）。足したら true（空・決まりに合わない件名の時は false）
   */
  const addNow = (pressed?: string): boolean => {
    // 変換を決めた字は入力欄の中が確か（変換の終わりの後に入力の出来事が来るブラウザもある）。外した時に変換中の字を捨てるブラウザ
    // では空になるので、押した時に見えていた字を足す（見えていた字で足す。打った字を黙って消さない）
    let shown = input.current?.value ?? latest.current.text
    if (!shown.trim() && pressed?.trim()) shown = pressed
    if (shown !== latest.current.text) {
      latest.current = { ...latest.current, text: shown }
      setDraft({ key: latest.current.key, text: shown })
      writeLocal(latest.current.key, shown.trim() ? shown : null)
    }
    const { date, kind, key, text } = latest.current
    if (!text.trim()) return false
    const id = attempt(() => actions.addItem({ origin: 'calendar', title: text, kind, start: date }))
    if (!id) return false
    setDraft({ key, text: '' })
    latest.current = { ...latest.current, text: '' }
    setAdded((n) => n + 1)
    writeLocal(key, null)
    recordAdd(id, key, text)
    return true
  }

  /** 変換中に押した［足す］の分を足す（変換を待ち終え、［足す］で押し終えた後。1回だけ） */
  const addCommitted = () => {
    const c = commit.current
    if (!c) return
    window.clearTimeout(c.timer)
    commit.current = null
    composingText.current = false
    addNow(c.text)
  }

  /** 変換中に押した［足す］の分を、足さずにやめる */
  const dropCommit = () => {
    const c = commit.current
    if (!c) return
    window.clearTimeout(c.timer)
    commit.current = null
  }

  /** 閉じる時（Esc・閉じる・画面が外した）: ［足す］で押し終えた分（変換の終わりを待っている間）は足す。押し終えていない分はやめる */
  const flushCommit = () => {
    if (commit.current?.add) addCommitted()
    else dropCommit()
  }

  /** 変換の終わりを待ち終えた（compositionend・COMMIT_WAIT_MS）。変換は終わったとみなし、［足す］で押し終えていれば足す */
  const commitEnded = () => {
    const c = commit.current
    if (!c || c.timer === undefined) return
    window.clearTimeout(c.timer)
    c.timer = undefined
    composingText.current = false
    if (c.add) addCommitted()
  }

  /** 変換中の入力欄からフォーカスを外して、変換を決めてもらう（決まったら commitEnded。Chromium は外した時にすぐ決める） */
  const startCommit = (el: HTMLInputElement) => {
    commit.current = { text: el.value, add: false, timer: window.setTimeout(commitEnded, COMMIT_WAIT_MS) }
    el.blur()
  }

  /**
   * 変換中に押した［足す］を、［足す］で押し終えた: 入力欄へフォーカスを戻し（押し終えた出来事の中で。iPhone はそうでないと
   * キーボードが出ない）、変換を待ち終えていれば足す（まだなら、待ち終えた時に足す）
   */
  const finishAddPress = () => {
    input.current?.focus({ preventScroll: true })
    const c = commit.current
    if (!c) return
    c.add = true
    if (c.timer === undefined) addCommitted()
  }

  /** 変換中に押した［足す］の外で離した（マウスでずらした・指で横へなぞった）: 足さずに入力欄へ戻す（変換は決まったまま） */
  const cancelAddPress = () => {
    dropCommit()
    composingText.current = false
    input.current?.focus({ preventScroll: true })
  }

  /** 打った字を捨てる（その日・その区分の書きかけを消す。端からのフリックで閉じる時） */
  const discard = () => {
    const { key } = latest.current
    writeLocal(key, null)
    latest.current = { ...latest.current, text: '' }
    setDraft({ key, text: '' })
  }

  /**
   * 画面へ閉じたと伝える（外を押した・キーボードを閉じた時は、字があれば足してから。外を押してドラッグした時は足さない。端からの
   * フリックの時は、足さずに打った字を捨てる）
   */
  const finish = (pressed: QuickAddCloseReason) => {
    pending.current = null
    blurredForPress.current = false
    if (closeWait.current) return
    // 端からのフリックでやめる・iPhone・iPad で外を押して閉じる時に、まだ変換の途中（WebKit は外した後に決める）: 先に入力欄から外し、
    // 変換が終わってから閉じる（描き直しもその場で済ませる: 縮んだ分で見えている物を戻す src/features/top/keepOnScreen.ts が、その後に
    // 測る）
    const el = input.current
    if ((pressed === 'flick' || (pressed === 'press' && currentPopSource() === 'edge-flick')) && el && isComposingIn(el)) {
      if (document.activeElement === el) el.blur()
      if (isComposingIn(el)) {
        const wait = {
          reason: pressed,
          stop: afterCompositionEnd(el, () => {
            closeWait.current = null
            flushSync(() => finishNow(wait.reason))
          }),
        }
        closeWait.current = wait
        return
      }
    }
    finishNow(pressed)
  }

  /** 閉じる（finish の続き） */
  const finishNow = (pressed: QuickAddCloseReason) => {
    // ［足す］で押し終えた後、変換の終わりを待っている間に閉じる: 押した分を先に足す
    flushCommit()
    const reason = pressed === 'press' && dragged.current ? 'drag' : pressed
    if (ADDS_ON_CLOSE.has(reason) && !addOnClose() && reason === 'blur') {
      // キーボードを閉じただけの時は、足せなければ開いたまま（お知らせを見て打ち直せるように）
      closing.current = false
      return
    }
    if (reason === 'flick') discard()
    swipeLog('quick-close', { reason })
    latest.current.onClose(reason)
  }

  /** 閉じる（1回だけ）。押している間は、押し終わる（click・pointercancel・離して CLICK_WAIT_MS）まで待つ */
  const close = (reason: QuickAddCloseReason) => {
    if (closing.current) return
    closing.current = true
    window.clearTimeout(settleTimer.current)
    if (press.current) {
      pending.current = reason
      return
    }
    finish(reason)
  }

  /** Esc: 足さずにすぐ閉じる（押し終わりを待っている時も、待つのをやめる） */
  const escape = () => {
    if (closing.current && !pending.current) return
    pending.current = null
    closing.current = true
    window.clearTimeout(settleTimer.current)
    // 先に押し終えた［足す］の分（変換の終わりを待っている間）は足す
    flushCommit()
    swipeLog('quick-close', { reason: 'escape' })
    latest.current.onClose('escape')
  }

  // 開いたらすぐ打てるように（押した出来事の中で描くので、iPhone でもキーボードが開く）。見える所まで出す。打つ欄は全部見えている
  // ことが大事なので、ここはページも動かしてよい（scrollIntoView。S・M の週・日の下の端は画面の下に少し出ている。ドラッグの後・
  // 目立たせる時はページを動かさない src/ui/scrollWithin.ts を使う）。画面の下のお知らせと重なれば、その上まで（revealQuickAddInput）
  useLayoutEffect(() => {
    input.current?.focus({ preventScroll: true })
    if (input.current) revealQuickAddInput(input.current)
  }, [])

  // 押した・離した・窓を離れたを、window の捕まえる段階で見る（押した物の pointerdown・mousedown（フォーカスの移り）・click より
  // 先に分かる）。入力欄の外を押したら、押し終わってから足して閉じる（押した所の操作はそのまま。ほかの日の「＋」なら、そこの
  // 入力欄が開く）
  useEffect(() => {
    const endPress = () => {
      const p = press.current
      if (!p) return
      window.clearTimeout(p.timer)
      press.current = null
      const a = addPress.current
      addPress.current = null
      if (pending.current) finish(pending.current)
      else if (a && !a.up) {
        // 変換中に押した［足す］を、離さずに終えた（ブラウザが指を受け取った: 押した指でスクロールした）: 外れたままなので
        // （フォーカスを戻せる出来事が無い）、キーボードを閉じた時と同じに決める。画面の端の幅の中で押した指は、端からのフリックかも
        // しれないので、指を離してから決める（フリックなら足さずに閉じる。■36）
        dropCommit()
        window.clearTimeout(settleTimer.current)
        if (a.edge) edgeHeld.current = true
        else settleTimer.current = window.setTimeout(settle, BLUR_SETTLE_MS)
      }
    }
    // 端の幅の中の［足す］を押した指を離した（払って離した・ブラウザが取った）: 外れたフォーカスを、押さずに外れた時と同じく少し待って
    // から決める（端からのフリックなら、もう閉じている）
    const onTouchEnd = (e: TouchEvent) => {
      if (!edgeHeld.current || (e.touches?.length ?? 0) !== 0) return
      edgeHeld.current = false
      window.clearTimeout(settleTimer.current)
      settleTimer.current = window.setTimeout(settle, BLUR_SETTLE_MS)
    }
    // 画面の端を押した指を、閉じずに終えた（払って離した・ブラウザが取った）: 押している間に入力欄・［足す］から外れたフォーカスは、
    // 押さずに外れた時と同じく、少し待ってから決める（キーボードの✓。入力欄に残っていれば何もしない）
    const edgeEnded = () => {
      const active = document.activeElement
      if (closing.current || (active && box.current?.contains(active))) return
      window.clearTimeout(settleTimer.current)
      settleTimer.current = window.setTimeout(settle, BLUR_SETTLE_MS)
    }
    // ブラウザが指を受け取った（なぞってスクロール・拡大した）: 外を押したとは扱わない。フォーカスが入力欄に残っていれば（指で
    // なぞってもフォーカスは動かない）、閉じるのをやめて開いたまま（足さない）。外れていれば（ドラッグした・マウスで押した物へ
    // フォーカスが移った）、押し終わった時と同じ
    const cancelPress = (e: PointerEvent) => {
      // 画面の端を押した指をブラウザが受け取った（縦のスクロール）: 外を押したとは扱わない（押している間に外れたフォーカスは、ここで
      // 決める）
      if (edge.current?.id === e.pointerId) {
        edge.current = null
        edgeEnded()
      }
      const p = press.current
      if (!p) return
      const active = document.activeElement
      const inBox = !!active && !!box.current?.contains(active)
      if (pending.current && !dragged.current && (inBox || blurredForPress.current)) {
        window.clearTimeout(p.timer)
        press.current = null
        pending.current = null
        closing.current = false
        // 変換の途中に押した時に外した: 入力欄へ戻す（打った字はそのまま）
        if (blurredForPress.current && !inBox) input.current?.focus({ preventScroll: true })
        blurredForPress.current = false
        return
      }
      endPress()
    }
    const onDown = (e: PointerEvent) => {
      // 前に端の幅の中の［足す］を押した指の、離した出来事が来なかった（この押しで決める）
      edgeHeld.current = false
      // 前に変換中に押した［足す］の指を、離した出来事も取り消しも来ないまま別の指で押した（iPhone の身振りが指を取った）: 押した指で
      // スクロールした時と同じに決める（外れたまま。この押しの mousedown・click は止めない。外を押したなら、押し終わってから足して閉じる）
      const stale = addPress.current
      if (stale && !stale.up && stale.id !== e.pointerId) {
        addPress.current = null
        dropCommit()
        composingText.current = false
      }
      // 元に戻す・やり直すのボタン（KEEP_QUICK_ADD）の上では閉じない
      const keep = e.target instanceof Element && e.target.closest(`[${KEEP_QUICK_ADD}]`) !== null
      const outside = !!box.current && e.target instanceof Node && !box.current.contains(e.target) && !keep
      // iPhone・iPad で画面の端を指で押した（端からのフリックの指）: 外を押したとはまだ扱わない（離した時に決める。前に外を押して
      // 押し終わりを待っている分は、そのまま待つ）
      if (outside && e.pointerType === 'touch' && currentPopSource() === 'edge-flick' && edgeOfScreen(e.clientX) !== null) {
        edge.current = { id: e.pointerId, x: e.clientX, y: e.clientY }
        swipeLog('quick-edge', { x: Math.round(e.clientX) })
        return
      }
      edge.current = null
      if (press.current) window.clearTimeout(press.current.timer)
      else dragged.current = false
      // 前に変換中に押した［足す］の click は来なかった（待つのをやめる。次に押した物の click は捨てない）
      if (addPress.current?.up) addPress.current = null
      press.current = {}
      if (!outside) return
      close('press')
      // iPhone・iPad で変換の途中に外を押した: 押した時に入力欄から外して、押している間にキーボードに変換を決めてもらう（■15 の［足す］と
      // 同じ。閉じるのは押し終わってから）
      const el = input.current
      if (!closeWait.current && currentPopSource() === 'edge-flick' && el && document.activeElement === el && isComposingIn(el)) {
        blurredForPress.current = true
        el.blur()
      }
    }
    const onUp = (e: PointerEvent) => {
      const g = edge.current
      if (g && g.id === e.pointerId) {
        edge.current = null
        // 画面の端を押して払った: ここでは閉じず足さない（フリックになれば cancelQuickAddByFlick で閉じる。押している間に外れた
        // フォーカスは、ここで決める）
        if (Math.hypot(e.clientX - g.x, e.clientY - g.y) > SWIPE_SLOP_PX) {
          edgeEnded()
          return
        }
        // 動かさずに離した（端を押しただけ）: 外を押した時と同じく、押し終わってから足して閉じる
        if (!press.current) {
          dragged.current = false
          press.current = {}
        }
        close('press')
      }
      const a = addPress.current
      if (a && !a.up && e.pointerId === a.id) {
        // 変換中に押した［足す］を離した。指は押した［足す］に捕まえられているので、離した出来事は［足す］に来る（外したので
        // キーボードが閉じ始め、画面が縦に動いても）。横へなぞって［足す］の横の幅の外で離した時と、マウスを［足す］の外で離した
        // 時は、足さない
        a.up = true
        const btn = addButton.current
        const r = btn?.getBoundingClientRect()
        const onButton =
          e.pointerType === 'mouse'
            ? e.target instanceof Node && !!btn?.contains(e.target)
            : !r || (e.clientX >= r.left - SWIPE_SLOP_PX && e.clientX <= r.right + SWIPE_SLOP_PX)
        if (onButton) finishAddPress()
        else cancelAddPress()
      }
      const p = press.current
      if (!p) return
      window.clearTimeout(p.timer)
      p.timer = window.setTimeout(endPress, CLICK_WAIT_MS)
    }
    // 変換中に押した［足す］の分の mousedown・click（指の時は離した後に来る。画面が動いて、指の下に別の物が来ていても）: フォーカスを
    // 動かさず、押した物の操作にしない（［足す］は離した時に決めている）
    const onMouseDown = (e: MouseEvent) => {
      if (!addPress.current) return
      e.preventDefault()
      if (!(e.target instanceof Node && addButton.current?.contains(e.target))) e.stopPropagation()
    }
    const onClick = (e: MouseEvent) => {
      const a = addPress.current
      if (a) {
        e.preventDefault()
        e.stopPropagation()
        // 離した出来事が来なかった: ここで押し終えたとする
        if (!a.up) {
          a.up = true
          finishAddPress()
        } else if (!closing.current && document.activeElement === input.current) {
          // 離した時に戻したフォーカスを、もう一度入力欄へ（iPhone で、離した時にキーボードが出なかった時のため。フォーカスの
          // ある所へ戻すと、キーボードを出し直す）
          input.current?.focus({ preventScroll: true })
        }
      }
      endPress()
    }
    // 窓・アプリを離れた: 押さずに外れたフォーカスを決めるのをやめる（iPhone はアプリを離れている間タイマーが止まり、戻った後に
    // 鳴るので、離れた時に捨てておく）。戻ったら外す（戻った後のキーボードの✓は、ふつうに足して閉じる）
    const leave = () => {
      away.current = true
      window.clearTimeout(settleTimer.current)
    }
    // window そのものの blur・focus だけ（要素の blur・focus は泡立たないので、捕まえる段階でなければ来ないが、念のため）
    const onWindowBlur = (e: Event) => {
      if (e.target === e.currentTarget) leave()
    }
    const onWindowFocus = (e: Event) => {
      if (e.target === e.currentTarget) away.current = false
    }
    const onVisibility = () => {
      if (document.visibilityState === 'visible') away.current = false
      else leave()
    }
    window.addEventListener('pointerdown', onDown, true)
    window.addEventListener('pointerup', onUp, true)
    window.addEventListener('pointercancel', cancelPress, true)
    window.addEventListener('touchend', onTouchEnd, true)
    window.addEventListener('touchcancel', onTouchEnd, true)
    window.addEventListener('mousedown', onMouseDown, true)
    window.addEventListener('click', onClick, true)
    window.addEventListener('blur', onWindowBlur)
    window.addEventListener('focus', onWindowFocus)
    window.addEventListener('pagehide', leave)
    document.addEventListener('visibilitychange', onVisibility)
    const onDrag = () => {
      // 画面の端を押した指のまま長押しでカード・●を掴んだ（端の幅の中にもカード・●がある）: 外を押してそのままドラッグした時と同じ
      // （押し終わってから足さずに閉じる。書きかけは残る。掴んだ時に画面が外したフォーカスでも足さない）
      if (edge.current) {
        edge.current = null
        if (!press.current) press.current = {}
        dragged.current = true
        close('press')
        return
      }
      if (press.current) dragged.current = true
    }
    dragListeners.add(onDrag)
    // 端からのフリック: 押し終わりを待たずに、字があっても足さずに閉じ、打った字も捨て、入力欄から外す（作者「入力確定前の内容で
    // 払ったものは登録しない」「文字残しは必要ないです」「入力画面をキャンセルするだけでモード移行は必要ないです」。外を押して押し
    // 終わりを待っていた分も足さない。［足す］で押し終えた分は finish が足す）。Esc で閉じた後なら何もしない（false。Esc で残した
    // 書きかけも捨てない）
    const onFlick = () => {
      if (press.current) window.clearTimeout(press.current.timer)
      press.current = null
      addPress.current = null
      edge.current = null
      edgeHeld.current = false
      // 外を押して閉じると決めて、変換の終わりを待っている間: 足さずに閉じるに替える（打った字も捨てる）
      const w = closeWait.current
      if (w) {
        w.reason = 'flick'
        discarded.current = true
        return true
      }
      if (closing.current && !pending.current) return false
      closing.current = true
      window.clearTimeout(settleTimer.current)
      discarded.current = true
      // キーボードを閉じる（閉じると決めた後なので、続く blur では何もしない。外れた時にブラウザが変換の途中の字を決めて書いても
      // （WebKit）、書きかけには入れない（change）。ページは動かさない）。閉じる前に外す: 変換の途中なら、入力欄が残っている間に
      // 変換を決めてもらう
      const active = document.activeElement
      if (active instanceof HTMLElement && box.current?.contains(active)) active.blur()
      // まだ変換中なら、変換が終わってから閉じる（finish）
      finish('flick')
      return true
    }
    flickListeners.add(onFlick)
    // 元に戻す・やり直すで画面が移る・向きを変えて入力欄が消える幅の区分に替わる前に、まだ変換の途中: 入力欄から外し（足さず閉じない。
    // キーボードの✓とは取り違えない）、変換が終わってから移る・並べ直す（移った画面で、今までどおり足さずに閉じて書きかけに残る。
    // 替えた後も残った時は、足さず閉じずに開いたまま: 外を押せば今までどおり足して閉じる。フォーカスは戻さない。待っている間に
    // 端から払った時は、払った時と同じく書きかけも捨てて閉じる）
    const onMove = (run: () => void): boolean => {
      const el = input.current
      if (!el || closeWait.current || !isComposingIn(el)) return false
      closing.current = true
      window.clearTimeout(settleTimer.current)
      if (document.activeElement === el) el.blur()
      if (!isComposingIn(el)) {
        closing.current = false
        return false
      }
      const wait = {
        reason: 'move' as QuickAddCloseReason | 'move',
        stop: afterCompositionEnd(el, () => {
          closeWait.current = null
          // 変換は終わった（WebKit が戻したフォーカスを外したので、compositionend は来ない）
          composingText.current = false
          if (wait.reason === 'flick') finishNow('flick')
          else closing.current = false
          run()
        }),
      }
      closeWait.current = wait
      return true
    }
    moveListeners.add(onMove)
    const offLeave = handleLeaveWhileComposing(onMove)
    openInputs.add(input)
    return () => {
      dragListeners.delete(onDrag)
      flickListeners.delete(onFlick)
      moveListeners.delete(onMove)
      offLeave()
      openInputs.delete(input)
      window.removeEventListener('pointerdown', onDown, true)
      window.removeEventListener('pointerup', onUp, true)
      window.removeEventListener('pointercancel', cancelPress, true)
      window.removeEventListener('touchend', onTouchEnd, true)
      window.removeEventListener('touchcancel', onTouchEnd, true)
      window.removeEventListener('mousedown', onMouseDown, true)
      window.removeEventListener('click', onClick, true)
      window.removeEventListener('blur', onWindowBlur)
      window.removeEventListener('focus', onWindowFocus)
      window.removeEventListener('pagehide', leave)
      document.removeEventListener('visibilitychange', onVisibility)
      if (press.current) window.clearTimeout(press.current.timer)
      press.current = null
      window.clearTimeout(settleTimer.current)
      addPress.current = null
      // 閉じると決めて、変換が終わるのを待っている間に画面が外した（ほかの日の「＋」を押した・週が替わった。閉じたとは伝えない）:
      // 端からのフリックでやめた分は今までどおり打った字を捨て、外を押して閉じる分は字があれば足す（ドラッグした時は足さない）
      const w = closeWait.current
      if (w) {
        w.stop()
        closeWait.current = null
        if (w.reason === 'flick') writeLocal(latest.current.key, null)
        else if (w.reason !== 'move' && !dragged.current) addOnClose()
      }
      // ［足す］で押し終えた後、変換の終わりを待っている間に画面が外した: 押した分は足す
      flushCommit()
      // 閉じた（画面が外した）・日が替わった時は、待つのをやめる。外を押して閉じると決めた後に、押し終わる前に画面が外した
      // （なぞって前後の日へ移った）時は、閉じたとは伝えないが、字があれば足す（ドラッグしている間に週が替わった時は足さない）
      if (pending.current) {
        pending.current = null
        if (!dragged.current) addOnClose()
      }
    }
    // 中で使う関数は ref だけを読む（初めに描いた時の物でよい）
  }, [])

  // ［元に戻す］で戻した字を、この入力欄が空なら出す（空でなければ、打っている字を残す）
  // やり直すで、戻した字のままの入力欄を空にする（打ち直していれば残す）
  useEffect(() => {
    const field = {
      fill: (restored: string) => {
        if (latest.current.text.trim() || latest.current.key !== key) return
        latest.current = { ...latest.current, text: restored }
        setDraft({ key, text: restored })
      },
      clear: (restored: string) => {
        if (latest.current.text !== restored || latest.current.key !== key) return
        latest.current = { ...latest.current, text: '' }
        setDraft({ key, text: '' })
      },
    }
    openFields.set(key, field)
    return () => {
      if (openFields.get(key) === field) openFields.delete(key)
    }
  }, [key])

  // 足した予定の分だけ入力欄が下へ動くので、描いた後に見える所に残す（画面の下のお知らせの上に）
  useLayoutEffect(() => {
    if (added && input.current) revealQuickAddInput(input.current)
  }, [added])

  const change = (next: string) => {
    // 端からのフリックでやめた後（閉じる前に、外れた欄へブラウザが変換の途中の字を決めて書いた）: 書きかけに戻さない
    if (discarded.current) return
    setDraft({ key, text: next })
    latest.current = { ...latest.current, text: next }
    // 空白だけの書きかけは控えない
    writeLocal(key, next.trim() ? next : null)
  }

  /**
   * Enter・［足す］の click（Tab で移った［足す］の Enter・Space も）: 足して、開いたまま次を打てるようにする。変換中に押した［足す］
   * （押した出来事の有る分）は、ここへは来ない（離した時に決める）
   */
  const add = () => {
    const el = input.current
    // 変換中に click だけが来た（読み上げ・スイッチの操作など、押した出来事の無い操作）: ここで外して変換を決めてもらう。同じ出来事の
    // 中で戻すので、iPhone ではキーボードへ伝わらないことがある（できるだけの扱い）
    if (!commit.current && composingText.current && el && latest.current.text.trim()) startCommit(el)
    // 変換の終わりを待っている（変換中の［足す］で押し終えた後の Enter は、その分と重ねない）
    if (commit.current) {
      finishAddPress()
      return
    }
    // 足した時だけ入力欄へ（空・決まりに合わない件名の時は、押した所（Tab で移った［足す］）にフォーカスを残す。何もしない）
    if (addNow()) el?.focus({ preventScroll: true })
  }

  /**
   * ［足す］を押した（pointerdown）: 変換中なら、入力欄から一度フォーカスを外して変換を決めてもらう（変換中のまま入力欄を空にすると、
   * iPhone のキーボードに変換候補が残り続ける。22. の段階2の終わりの確かめ）。足すのは離した時（window の pointerup）。画面のなぞりの
   * 見張り（カレンダーの中の pointerdown）はこの前に入力欄のフォーカスを見ている（React はいちばん外で聞く）ので、外してもなぞったとは
   * みなされない
   */
  const onAddPointerDown = (e: ReactPointerEvent) => {
    const el = input.current
    if (e.button !== 0 || !composingText.current || commit.current || !el || !latest.current.text.trim()) return
    // iPhone・iPad で画面の端の幅の中を指で押した（端からのフリックの指かもしれない。離さずにブラウザが取ったら、離してから決める）
    const edgePress = e.pointerType === 'touch' && currentPopSource() === 'edge-flick' && edgeOfScreen(e.clientX) !== null
    addPress.current = { id: e.pointerId, up: false, edge: edgePress }
    startCommit(el)
  }

  const onKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (composing(e) || e.key !== 'Enter') return
    e.preventDefault()
    add()
  }

  // Esc は入力欄と［足す］のどちらにフォーカスがあっても閉じる。下の小さな画面・休みを付ける状態へは渡さない
  const onBoxKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.key !== 'Escape' || composing(e)) return
    e.preventDefault()
    e.stopPropagation()
    escape()
  }

  /**
   * 押さずに外れたフォーカスを、BLUR_SETTLE_MS 待ってから決める（窓・アプリの切り替え・押した・入力欄へ戻った時は何もしない）。
   * 日本語の変換中かでは分けない（外れると、ブラウザが変換中の字をそのまま決める。見えている字を足す）
   */
  const settle = () => {
    settleTimer.current = undefined
    // 画面の端を押している間は、離した時に決める（edgeEnded・onTouchEnd）
    if (closing.current || press.current || edge.current || edgeHeld.current || away.current) return
    const active = document.activeElement
    if (active && box.current?.contains(active)) return
    if (document.visibilityState !== 'visible' || !document.hasFocus()) return
    close('blur')
  }

  // フォーカスが入力欄・［足す］の外へ出た
  const onBlur = (e: FocusEvent<HTMLDivElement>) => {
    const next = e.relatedTarget
    if (next instanceof Node && box.current?.contains(next)) return
    // 変換中の［足す］で変換を決めるために外した（押し終えた時に戻す）。押し終えて戻した後に外れた時は、ふつうに決める
    if (closing.current || (commit.current && !commit.current.add)) return
    // キーボード（Tab など）でほかの物へ移した: 足さずに閉じる（書きかけは残る。押している間の移りは、押し終わってから閉じる）。
    // iPhone・iPad で、変換の途中に離れたほかの欄へ WebKit が変換を決めるためにフォーカスを戻した時は、閉じずに待つ（その欄が変換の
    // 終わった後にここへ戻す。戻らなければ、その時に閉じる）
    if (next instanceof Node) {
      if (currentPopSource() === 'edge-flick' && closeUnlessRefocused(next, input.current, () => close('focus'))) return
      close('focus')
      return
    }
    // 行き先の無い blur: 押している間は押した方で決める（外を押したなら押し終わってから足して閉じる。ドラッグを始めた時に画面が
    // 外したフォーカスもここ）。窓・アプリの切り替えでは何もしない
    if (press.current) return
    if (document.visibilityState !== 'visible' || !document.hasFocus()) {
      away.current = true
      return
    }
    if (away.current) return
    // 画面の端を押している間（端からのフリックの指）は、離した時に決める（払って離した時は edgeEnded。端の幅の中のカード・●を掴んだ
    // 時に画面が外したフォーカスもここ: 掴んだ後は、外を押してドラッグした時と同じ）
    if (edge.current) return
    // 押さずに外れた（iPhone のキーボードの上の✓・キーボードを閉じた）: 少し待ってから、字があれば足して閉じる
    window.clearTimeout(settleTimer.current)
    settleTimer.current = window.setTimeout(settle, BLUR_SETTLE_MS)
  }

  const blank = !text.trim()

  return (
    <div ref={box} className={cls('cp-quick', className)} data-kind={kind} onKeyDown={onBoxKeyDown} onBlur={onBlur}>
      <div className="cp-quick-field">
        <input
          ref={input}
          className="input cp-quick-input"
          type="text"
          value={text}
          onChange={(e) => change(e.target.value)}
          onKeyDown={onKeyDown}
          onCompositionStart={() => {
            composingText.current = true
          }}
          onCompositionUpdate={() => {
            composingText.current = true
          }}
          onCompositionEnd={() => {
            composingText.current = false
            const c = commit.current
            if (!c || c.timer === undefined) return
            if (!c.add) {
              commitEnded()
              return
            }
            // ［足す］で押し終えた後に変換が終わった: ブラウザが決まった字を入力欄へ書いてから足す（WebKit は compositionend の後に
            // 書く。ここで空にすると、後から書かれた字が空にした欄に残る）
            window.clearTimeout(c.timer)
            c.timer = window.setTimeout(commitEnded, 0)
          }}
          onFocus={() => {
            // 閉じるのを待っている間に、WebKit がキーボードで変換を決めるために戻したフォーカス: またすぐ外す（キーボードを開き直さない）
            if (closeWait.current && refocusedToConfirm(input.current)) {
              input.current?.blur()
              return
            }
            // 入力欄へ戻った（押し終わりを待っている間は、そのまま閉じる）。フォーカスが来た所は変換していない（外れた後に変換の
            // 終わりが来ないブラウザで、変換中の印を残さない）
            away.current = false
            composingText.current = false
            window.clearTimeout(settleTimer.current)
            // 閉じると決めて、変換が終わるのを待っている間は、そのまま閉じる
            if (!pending.current && !closeWait.current) closing.current = false
          }}
          placeholder="件名"
          aria-label={`${shortDateLabel(date)}の${ITEM_KIND_LABELS[kind]}の予定を足す`}
          enterKeyHint="enter"
          autoComplete="off"
          data-testid={testIds.quickAddInput}
        />
        <button
          ref={addButton}
          type="button"
          className="icon-btn cp-quick-add"
          aria-label="足す"
          aria-disabled={blank || undefined}
          onPointerDown={onAddPointerDown}
          onMouseDown={keepFocus}
          onClick={add}
          data-testid={testIds.quickAddButton}
        >
          <CheckIcon />
        </button>
      </div>
    </div>
  )
}
