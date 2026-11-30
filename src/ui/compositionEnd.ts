// 文字を打つ欄の変換（IME。日本語の変換など）が終わるのを待つ（docs/SPEC.md の 3.1・12.1・22. の「段階3の2回目の直し（c36306b）を
// 試した答え（入力のキャンセルの後に打てなくなる）」）。iPhone・iPad の WebKit は、ページが欄からフォーカスを外しても変換を終えず、
// 外れた後にキーボードが変換中の字を決めて欄へ書く（compositionend。決めるのは、外れた欄にまだ変換中の字が残っている時）。それより
// 先にページが欄を空にする・欄を外すと、WebKit の中の「変換中の字」は消えた字を指したまま残り、その後はどの欄に打っても字が入らなく
// なる（キーボードは出て、変換の候補も出るのに。アプリを閉じて開き直すまで）。打ちかけを捨てる所（端からのフリックで入力をやめる・
// ■34 で畳む時に打ちかけを捨てる・変換の途中のすばやく足すを外を押して閉じる）は、先に欄からフォーカスを外し、変換が終わってから
// 欄を空にする・閉じる（afterCompositionEnd）。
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
//   書かず、compositionend も送らない）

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
  const press = (e: Event) => {
    inputs++
    lastInput = { key: false, target: e.target }
  }
  for (const type of ['pointerdown', 'touchstart', 'mousedown']) document.addEventListener(type, press, opts)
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
