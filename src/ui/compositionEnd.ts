// 文字を打つ欄の変換（IME。日本語の変換など）が終わるのを待つ（docs/SPEC.md の 3.1・12.1・22. の「段階3の2回目の直し（c36306b）を
// 試した答え（入力のキャンセルの後に打てなくなる）」）。iPhone・iPad の WebKit は、ページが欄からフォーカスを外しても変換を終えず、
// 外れた後にキーボードが変換中の字を決めて欄へ書く（compositionend。決めるのは、外れた欄にまだ変換中の字が残っている時）。それより
// 先にページが欄を空にする・欄を外すと、WebKit の中の「変換中の字」は消えた字を指したまま残り、その後はどの欄に打っても字が入らなく
// なる（キーボードは出て、変換の候補も出るのに。アプリを閉じて開き直すまで）。打ちかけを捨てる所（端からのフリックで入力をやめる・
// ■34 で畳む時に打ちかけを捨てる）は、先に欄からフォーカスを外し、変換が終わってから欄を空にする・閉じる（afterCompositionEnd）。
// - 変換中かは、document の捕まえる段で compositionstart・compositionupdate から compositionend までを欄ごとに見る（isComposingIn。
//   フォーカスが動いても変換中のまま。compositionend が来ない欄は、変換中のまま残る: 待つ長さの上限で決める）
// - afterCompositionEnd: 変換中でなければすぐ（同じ出来事の中で）、変換中なら compositionend の後の 0ms（WebKit は決めた字を
//   compositionend の前後に書く。書いた後に空にする）に1回だけ呼ぶ。compositionend が来なければ COMPOSITION_END_WAIT_MS で呼ぶ
//   （iPhone は外れた後に変換の終わりを送らないことがある）。Chromium（Android・PC）は外した時にすぐ変換を決めるので、外した後に
//   呼べば待たない

/** 変換の終わりを待つ長さの上限（ms。来なければ、これで呼ぶ。打ちかけを捨てた後に決まった字を入れない長さと同じ） */
export const COMPOSITION_END_WAIT_MS = 300

/** 変換中の欄（compositionstart・compositionupdate から compositionend まで） */
const composing = new WeakSet<EventTarget>()

function watch(): void {
  if (typeof document === 'undefined') return
  const start = (e: Event) => {
    if (e.target) composing.add(e.target)
  }
  document.addEventListener('compositionstart', start, true)
  document.addEventListener('compositionupdate', start, true)
  document.addEventListener(
    'compositionend',
    (e) => {
      if (e.target) composing.delete(e.target)
    },
    true,
  )
}
watch()

/** el で変換している途中か（compositionstart の後、compositionend がまだ来ていない） */
export function isComposingIn(el: Element | null | undefined): boolean {
  return !!el && composing.has(el)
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
  if (!el || !composing.has(el)) {
    run()
    return () => {}
  }
  let tick: ReturnType<typeof setTimeout> | undefined
  const stop = () => {
    el.removeEventListener('compositionend', onEnd)
    clearTimeout(limit)
    clearTimeout(tick)
  }
  const finish = () => {
    stop()
    run()
  }
  const onEnd = () => {
    el.removeEventListener('compositionend', onEnd)
    clearTimeout(tick)
    tick = setTimeout(finish, 0)
  }
  const limit = setTimeout(finish, maxMs)
  el.addEventListener('compositionend', onEnd)
  return stop
}
