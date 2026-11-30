// 文字を打つ欄の変換（IME。日本語の変換など）が終わるのを待つ（docs/SPEC.md の 3.1・12.1・12.2・22. の「段階3の2回目の答えの結合の版
// （c36306b）を試した答え（入力のキャンセルの後に打てなくなる）」）。iPhone・iPad の WebKit は、ページが欄からフォーカスを外しても変換を終えず、
// 外れた後にキーボードが変換中の字を決めて欄へ書く（compositionend。決めるのは、外れた欄にまだ変換中の字が残っている時）。それより
// 先にページが欄を空にする・欄を外す・欄の字を書き替えると、WebKit の中の「変換中の字」は消えた字を指したまま残り、その後はどの欄に
// 打っても字が入らなくなる（キーボードは出て、変換の候補も出るのに。アプリを閉じて開き直すまで）。打ちかけを捨てる所（端からのフリックで
// 入力をやめる・■34 で畳む時に打ちかけを捨てる・変換の途中のすばやく足すを外を押して閉じる）と、変換の途中に欄から離れた・一覧から
// 選んだ時に欄を閉じる・字を書き替える所（行の中の直し・Task List の［依頼者］の欄・時刻の欄・依頼者の候補・詳細の画面のメモを文章に
// 戻す所）、小さな画面（登録・詳細・［詳しく］）を閉じる所（端からのフリック・［×］・背景・［登録］・［詳しく］の［削除］など。
// deferUntilCompositionEnd）・別の小さな画面に替える所（複製のお知らせの［開く］。replaceAfterCompositionEnd）、行のチェックなどで
// その行の欄が消える所（afterLeavingComposition）、ページを替える所（ヘッダーの設定・［MIM］など・向きを変えて幅の区分が替わり、
// 並べ直しで欄を作り直す所。leaveAfterCompositionEnd。すばやく足すは、足さず閉じずに自分で外す: handleLeaveWhileComposing）は、
// 先に欄からフォーカスを外し、変換が終わってから欄を空にする・閉じる・書き替える・替える（afterCompositionEnd）。欄が残る物（3つの
// リストの入力欄・件名・メモ・依頼者など）から変換の途中に離れた時は、WebKit が戻したフォーカスをまた外し、人が押したほかの欄へ
// 変換が終わってから戻す（holdFocusUntilCompositionEnd。戻されるほかの欄は、その間に閉じない: closeUnlessRefocused）。
// - 変換中かは、document の捕まえる段で compositionstart・compositionupdate から compositionend までを見る（isComposingIn。変換は
//   1つずつなので、変換中の欄は1つ。フォーカスが動いても変換中のまま。compositionend は、どこへ来ても変換を終える: WebKit は
//   フォーカスのある所へ送る。compositionend が来ない欄は、変換中のまま残る: 待つ長さの上限で終わったとみなす）
// - afterCompositionEnd: 変換中でなければすぐ（同じ出来事の中で）、変換中なら compositionend の後の 0ms（WebKit は決めた字を
//   compositionend の前後に書く。書いた後に空にする）に1回だけ呼ぶ。compositionend が来なければ COMPOSITION_END_WAIT_MS で呼ぶ
//   （iPhone は外れた後に変換の終わりを送らないことがある）。Chromium（Android・PC）は外した時にすぐ変換を決めるので、外した後に
//   呼べば待たない
// - WebKit はキーボードが変換を決める時に、初めに変換中の字を選び直すので、フォーカスの無い欄へフォーカスを戻す（Editor の
//   selectComposition・FrameSelection の setFocusedElementIfNeeded。決めた字はその後に書く）。待っている欄へ、待ち始めた後に人が
//   その欄を押さず・キーも打たずにフォーカスが来た時は、このフォーカス（refocusedToConfirm）: 変換はこれで終わるとみなし（その後の
//   0ms に呼ぶ）、受け取った所は人が戻ったとは扱わず、フォーカスをまた外す（キーボードを開き直さない。外すと WebKit は決めた字を
//   書かず、compositionend も送らない）。人が押したとみるのは mousedown（iPhone・iPad は、指で押して離した時だけ、離した後に送る。
//   欄へのフォーカスはその中で来る）とキーと、ラベル（<label>）の click だけ: 指を置いた時の pointerdown・touchstart は数えない（次の
//   払う指が欄の上から始まっても、払う指は mousedown を送らず、欄にフォーカスもしない）。ラベルを押すと、ブラウザは mousedown の時に
//   欄から外し（ラベルはフォーカスを取らない）、その click の後にラベルの欄へフォーカスする（メモの見出しの「メモ」の字・［詳しく］の
//   欄を包む見出しの「件名」「中身」の字。人がその欄へ戻った）

/** 変換の終わりを待つ長さの上限（ms。来なければ、これで呼ぶ。打ちかけを捨てた後に決まった字を入れない長さと同じ） */
export const COMPOSITION_END_WAIT_MS = 300

/** 変換中の欄（compositionstart・compositionupdate から compositionend まで） */
let composing: EventTarget | null = null

/** 人が押した・キーを打った回数と、最後のその出来事（押した所。キーなら key） */
let inputs = 0
let lastInput: { key: boolean; target: EventTarget | null } = { key: false, target: null }

/** 変換の終わりを待っている物（欄ごと。since は待ち始めた時の inputs、end は終わった時に呼ぶ） */
interface Wait {
  since: number
  end: () => void
}
const waits = new Map<EventTarget, Set<Wait>>()

/** 今のフォーカスの出来事が、WebKit が変換を決める時に戻したフォーカスなら、その欄 */
let confirmFocus: EventTarget | null = null

/** 待っている物を、どれも変換が終わったとして進める */
function endWaits(target?: EventTarget): void {
  for (const [el, set] of waits) {
    if (target && el !== target) continue
    for (const w of [...set]) w.end()
  }
}

/** 人がその欄に戻した（待ち始めた後に、その欄を押した・キーを打った） */
function byUser(el: EventTarget, since: number): boolean {
  if (inputs <= since) return false
  if (lastInput.key) return true
  const t = lastInput.target
  if (!(el instanceof Node) || !(t instanceof Node)) return false
  return el.contains(t) || (t instanceof HTMLLabelElement && t.control === el)
}

function watch(): void {
  if (typeof document === 'undefined') return
  const start = (e: Event) => {
    composing = e.target
  }
  const opts = { capture: true, passive: true } as const
  document.addEventListener('compositionstart', start, opts)
  document.addEventListener('compositionupdate', start, opts)
  document.addEventListener(
    'compositionend',
    () => {
      composing = null
      endWaits()
    },
    opts,
  )
  // 押して離した指（iPhone・iPad は離した後に送る。払った指・スクロールした指には来ない）・マウス
  document.addEventListener(
    'mousedown',
    (e) => {
      inputs++
      lastInput = { key: false, target: e.target }
    },
    opts,
  )
  // ラベルの click（押した後にブラウザがラベルの欄へフォーカスする。mousedown の時はラベルを押した物として、もう数えている）。欄を包む
  // ラベルの見出しの字（<label><span>件名</span><input></label> の span）を押した時も、そのラベルを押した物とする
  document.addEventListener(
    'click',
    (e) => {
      const label = e.target instanceof Element ? e.target.closest('label') : null
      if (!label) return
      inputs++
      lastInput = { key: false, target: label }
    },
    opts,
  )
  document.addEventListener(
    'keydown',
    (e) => {
      // 変換中のキー（Safari は keyCode 229）は、人がフォーカスを動かすキーではない
      if (e.isComposing || e.keyCode === 229) return
      inputs++
      lastInput = { key: true, target: e.target }
    },
    opts,
  )
  // focus（捕まえる段。欄の focus・focusin と React の onFocus より先に決める）
  document.addEventListener(
    'focus',
    (e) => {
      const el = e.target
      confirmFocus = null
      const set = el ? waits.get(el) : undefined
      if (!el || !set || set.size === 0) return
      const since = Math.min(...[...set].map((w) => w.since))
      if (byUser(el, since)) return
      confirmFocus = el
      if (composing === el) composing = null
      endWaits(el)
    },
    opts,
  )
}
watch()

/** 人が押した・キーを打った回数（今まで。後で noOtherPressSince と比べる） */
export function personInputs(): number {
  return inputs
}

/**
 * since（personInputs() の値）の後に、人がほかの物を押していないか（何も押さず・キーも打っていない、または最後に押したのが el か
 * そのラベル・最後がキー）
 */
export function noOtherPressSince(el: Element, since: number): boolean {
  return inputs <= since || byUser(el, since)
}

/** el で変換している途中か（compositionstart の後、compositionend がまだ来ていない） */
export function isComposingIn(el: Element | null | undefined): boolean {
  return !!el && composing === el
}

/**
 * 今のフォーカスの出来事（el の focus・focusin の中で呼ぶ）が、変換の終わりを待っている el へ WebKit が変換を決めるために戻した
 * フォーカスか（人が戻したのではない。受け取った所は、フォーカスをまた外す）
 */
export function refocusedToConfirm(el: Element | null | undefined): boolean {
  return !!el && confirmFocus === el && document.activeElement === el
}

/**
 * フォーカスが next（外れる欄の blur の relatedTarget）へ移るのが、変換の終わりを待っている欄へ WebKit が変換を決めるために戻す
 * フォーカスか（待ち始めた後に、人がその欄を押さず・キーも打っていない。focus の前の blur の中で見る）
 */
function refocusingToConfirm(next: EventTarget | null): next is Element {
  const set = next ? waits.get(next) : undefined
  if (!(next instanceof Element) || !set || set.size === 0 || composing !== next) return false
  return !byUser(next, Math.min(...[...set].map((w) => w.since)))
}

/**
 * 欄 el から外れる時（el の onBlur の中で呼ぶ。iPhone・iPad）: 行き先 next が、変換の途中に離れた欄へ WebKit が変換を決めるために
 * 戻すフォーカスなら（人が押したのではない）、el を閉じずに待ち、変換が終わった後に el へフォーカスが戻っていなければ（前の欄が
 * 戻さなかった）、その時に close を呼ぶ（true。呼んだ側はここでは閉じない。前の欄が holdFocusUntilCompositionEnd で待っていれば、
 * 変換が終わってから el へ戻す）。違えば false（呼んだ側が今までどおりすぐ閉じる）
 */
export function closeUnlessRefocused(next: EventTarget | null, el: Element | null | undefined, close: () => void): boolean {
  if (!el || !refocusingToConfirm(next)) return false
  afterCompositionEnd(next, () => {
    if (el.isConnected && document.activeElement !== el) close()
  })
  return true
}

/**
 * 変換の途中に欄 el から離れた時（el の onBlur の中で呼ぶ。iPhone・iPad。el は残り、ページは el の字を書き替えない物: 3つのリストの
 * 入力欄・件名・メモ・依頼者など）: 変換が終わるまで、WebKit が変換を決めるために el へ戻したフォーカスはまたすぐ外し（キーボードを
 * 開き直さない。人が押したほかの欄で打つ字が el へ入らない）、そのフォーカスで外れた所（人が押したほかの欄・画面がフォーカスを移した
 * 見出しなど）があれば、変換が終わってから、離れた後に人がほかの物を押していない時だけそこへ戻す（押すと一覧を開く欄は開き直す。
 * 時刻の欄と同じ）。待っている間に人が el を押して戻った時は、待つのをやめる（続けて打てる）。end は変換が終わったとみなした時に呼ぶ
 * （WebKit が戻したフォーカスを外すと compositionend は来ないので、欄の「変換の途中」はここで終える）。el が変換中でなければ何も
 * しない。返す関数で待つのをやめる（end も呼ばない）
 */
export function holdFocusUntilCompositionEnd(el: HTMLElement, end?: () => void): () => void {
  if (!isComposingIn(el)) return () => {}
  const since = inputs
  let back: HTMLElement | null = null
  const onFocus = (e: FocusEvent) => {
    if (refocusedToConfirm(el)) {
      const from = e.relatedTarget
      el.blur()
      if (from instanceof HTMLElement && from !== el) back = from
      return
    }
    // 人が欄を押して戻った
    stop()
  }
  el.addEventListener('focus', onFocus)
  const stopWait = afterCompositionEnd(el, () => {
    el.removeEventListener('focus', onFocus)
    end?.()
    const to = back
    back = null
    const now = document.activeElement
    if (
      !to ||
      !el.isConnected ||
      !to.isConnected ||
      (to as HTMLInputElement).disabled ||
      (now !== null && now !== document.body) ||
      !noOtherPressSince(to, since)
    )
      return
    to.focus({ preventScroll: true })
    // 押すと一覧を開く欄（時刻・依頼者）は、外れた時に閉じた一覧を開き直す
    if (to.getAttribute('role') === 'combobox') to.click()
  })
  function stop() {
    el.removeEventListener('focus', onFocus)
    stopWait()
  }
  return stop
}

/**
 * el の変換が終わってから run を1回だけ呼ぶ（上の決まり。変換中でなければすぐ呼ぶ）。返す関数で待つのをやめる（run は呼ばない。
 * 待っていなかった時は何もしない）
 */
export function afterCompositionEnd(
  el: Element | null | undefined,
  run: () => void,
  maxMs = COMPOSITION_END_WAIT_MS,
): () => void {
  if (!el || composing !== el) {
    run()
    return () => {}
  }
  let tick: ReturnType<typeof setTimeout> | undefined
  const wait: Wait = {
    since: inputs,
    end: () => {
      if (tick === undefined) tick = setTimeout(finish, 0)
    },
  }
  const set = waits.get(el) ?? new Set<Wait>()
  set.add(wait)
  waits.set(el, set)
  const stop = () => {
    set.delete(wait)
    if (set.size === 0 && waits.get(el) === set) waits.delete(el)
    clearTimeout(limit)
    clearTimeout(tick)
  }
  const finish = () => {
    stop()
    run()
  }
  const limit = setTimeout(() => {
    // 終わりが来なかった: もう終わったとみなす
    if (composing === el) composing = null
    finish()
  }, maxMs)
  return stop
}

/** 変換が終わるのを待って閉じようとしている所（1つだけ。その間に来た閉じる物は、これと同じ物として受け取る） */
let deferred: Element | null = null

/**
 * 変換中の欄（ページにある物で、of に合う物）から外す（キーボードを閉じる）。外した後もまだ変換中（WebKit）ならその欄。変換中の欄が
 * 無い・合わない・外した時に変換が終わった（Chromium）時は null
 */
function leaveComposing(of: (el: HTMLElement) => boolean): HTMLElement | null {
  const el = composing
  if (!(el instanceof HTMLElement) || !el.isConnected || !of(el)) return null
  if (document.activeElement === el) el.blur()
  return isComposingIn(el) ? el : null
}

/**
 * 小さな画面（src/ui/Modal。aria-modal）の中の欄か、今フォーカスのある欄（閉じる・替えると消える欄。外した後に compositionend が
 * 来ないまま残った、ほかの所の欄の印では待たない）
 */
const inSheetOrFocused = (el: HTMLElement) => document.activeElement === el || el.closest('[aria-modal="true"]') !== null

/** el の変換が終わってから run を1回だけ呼ぶ。その間に WebKit が変換を決めるために戻したフォーカスは、またすぐ外す */
function afterBlurred(el: HTMLElement, run: () => void): void {
  const refocus = () => {
    if (refocusedToConfirm(el)) el.blur()
  }
  el.addEventListener('focus', refocus)
  afterCompositionEnd(el, () => {
    el.removeEventListener('focus', refocus)
    run()
  })
}

/**
 * 小さな画面を閉じる前（iPhone・iPad の端からのフリックで1つ戻る・［×］・背景・［登録］・［詳しく］の［削除］など）: 小さな画面の中か
 * フォーカスのある欄が変換中なら、先に欄から外し（キーボードを閉じる）、変換が終わってから run を1回だけ呼ぶ（true。その間に WebKit が
 * 変換を決めるために戻したフォーカスは、またすぐ外す。もう待っている時に来た物も true にして呼ばない: 閉じるのは待っている物が
 * 済ませる）。変換中の欄が無い・外した時に変換が終わった（Chromium）時は何もしない（false。呼んだ側がすぐ run する）
 */
export function deferUntilCompositionEnd(run: () => void): boolean {
  if (deferred) return true
  const el = leaveComposing(inSheetOrFocused)
  if (!el) return false
  deferred = el
  afterBlurred(el, () => {
    deferred = null
    run()
  })
  return true
}

/** deferUntilCompositionEnd で閉じるのを待っている間か（その間の［やめる］・［登録］などは何もしない） */
export function closePending(): boolean {
  return deferred !== null
}

/**
 * 開いている小さな画面を別の小さな画面に替える前（複製のお知らせの［開く］。iPhone・iPad）: deferUntilCompositionEnd と同じく待つが、
 * 閉じるのを待つ1つだけの所は使わない（待っている閉じる物があっても、替える物は別に待つ。先に押した方が先に済み、後の物は呼んだ側が
 * 今いる所で見分ける）。待つ時 true
 */
export function replaceAfterCompositionEnd(run: () => void): boolean {
  const el = leaveComposing(inSheetOrFocused)
  if (!el) return false
  afterBlurred(el, run)
  return true
}

/**
 * リストの行の操作（行のチェック・L の依頼者の名前）でその行の欄が消える・替わる前（iPhone・iPad）: within（行）の中の欄が変換中なら
 * 先に欄から外し、変換が終わってから run を1回だけ呼ぶ（true）。その間に WebKit が戻したフォーカスは、欄の物（行の中の直し・
 * ［依頼者］の欄。外れた後の待ちを持つ）が外す
 */
export function afterLeavingComposition(within: Element | null | undefined, run: () => void): boolean {
  const el = leaveComposing((e) => !!within && within.contains(e))
  if (!el) return false
  afterCompositionEnd(el, run)
  return true
}

/**
 * 画面を替える前に、変換の途中の自分の欄を自分で外して、変換が終わってから run を呼ぶ物（すばやく足す。外したのをキーボードの✓と
 * 取り違えて足さないように、足さず閉じずに外す。待つ時 true）
 */
const leaveHandlers = new Set<(run: () => void) => boolean>()

/** leaveAfterCompositionEnd で、変換の途中の欄から外して待つのを自分でする物を置く（返す関数で外す） */
export function handleLeaveWhileComposing(fn: (run: () => void) => boolean): () => void {
  leaveHandlers.add(fn)
  return () => {
    leaveHandlers.delete(fn)
  }
}

/**
 * ページを替える前（ヘッダーの設定の歯車・同期の表示・［MIM］など。トップの画面の欄が消える。向きを変えて幅の区分が替わる。
 * iPhone・iPad）: ページのどこかの欄（of に合う物。幅の区分では、替えると作り直す・消す欄だけ）がまだ変換中なら（押した時に欄から
 * 外れても、WebKit はまだ決めていない）、先に欄から外し、変換が終わってから run を1回だけ呼ぶ（true。その間に WebKit が変換を
 * 決めるために戻したフォーカスは、またすぐ外す。自分で外す物（handleLeaveWhileComposing）の欄なら、それに任せる）。変換中の欄が
 * 無い・合わない・外した時に変換が終わった（Chromium）時は何もしない（false。呼んだ側がすぐ run する）
 */
export function leaveAfterCompositionEnd(run: () => void, of: (el: HTMLElement) => boolean = () => true): boolean {
  const now = composing
  if (!(now instanceof HTMLElement) || !now.isConnected || !of(now)) return false
  for (const fn of leaveHandlers) if (fn(run)) return true
  const el = leaveComposing(of)
  if (!el) return false
  afterBlurred(el, run)
  return true
}

/**
 * 変換の終わりを待っている物があるか（afterCompositionEnd で待っている間。終わり・待つ長さの上限で呼ぶ時と、待つのをやめた時に
 * 無くなる。待ち始めた物が後で呼ばれるかを見る: 待っている物が1つも無ければ、もう呼ばれない）
 */
export function waitingForCompositionEnd(): boolean {
  return waits.size > 0
}
