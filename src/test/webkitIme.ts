// テスト用: iPhone・iPad の WebKit の日本語の変換（IME）を真似る（docs/SPEC.md の 22. の「段階3の2回目の答えの結合の版（c36306b）を
// 試した答え（入力のキャンセルの後に打てなくなる）」。jsdom・Chromium は、この食い違いを起こさない）。WebKit の決まり（WebCore の Editor）:
// - 変換中の字は、欄の中の字のかたまり（変換の印）として WebKit が持つ。ページが欄からフォーカスを外しても、欄を空にしても、欄を外しても
//   WebKit は変換を終えない
// - 欄から外れた後に、キーボードが変換中の字を決める。決めるのは、外れた欄にまだ変換中の字が残っている時だけ（その前にページが欄を
//   空にした・外した時は、キーボードには変換中の字が見えず、決めない）
// - 決める時は、初めに印の所を選び直す（Editor の selectComposition）。選び直すとフォーカスの無い欄へフォーカスが戻る（FrameSelection の
//   setFocusedElementIfNeeded）。そのフォーカスの出来事の中でページがほかへフォーカスを移すと、選んだ所が外れて、決めた字は書かず
//   compositionend も来ない（印は外れる）。移さなければ、決めた字を欄へ書き（入力の出来事）、フォーカスのある所へ compositionend を送る
//   （writeAfterFocusMoved: ページが移しても書く WebKit を真似る。その時の compositionend は、フォーカスのある所へ）
// - 印が消えた字（空にした・外した欄の字）を指したまま残ると、その後は打つたびに WebKit が印の所を選ぼうとして選べず、どの欄に打っても
//   字が入らない（compositionstart も入力の出来事も来ない。キーボードの変換の候補は出る）。変換の候補を押す（決める）と印が外れる（その
//   1回は字が入らない）
// 使い方: const ime = imitateWebkitIme(); ime.type(el, 'かいぎ')（打った字が入ったら true）; ime.confirm()（候補を押す）; ime.stuck();
// ime.refocused()（決める時にフォーカスを戻した回数）、ime.mark()（今の変換の印）
import { act, fireEvent } from '@testing-library/react'

type Field = HTMLInputElement | HTMLTextAreaElement

export interface WebkitIme {
  /** el（フォーカスのある欄）で変換中の字を text にする（1つ打つごと）。字が入ったら true、入らなかったら false */
  type: (el: Field, text: string) => boolean
  /** 変換の候補を押して決める。印が消えた字を指していた時は、印を外すだけ（字は入らない。false） */
  confirm: () => boolean
  /** 打っても字が入らない（印が消えた字を指したまま） */
  stuck: () => boolean
  /** キーボードが後から決めた時に、欄へフォーカスを戻した回数 */
  refocused: () => number
  /** 今の変換の印（欄と、変換を始めた時の字・今の字。変換していなければ null。見るだけ） */
  mark: () => { el: Field; base: string; text: string } | null
  /** 見張るのをやめる */
  dispose: () => void
}

export interface WebkitImeOptions {
  /** 欄から外れてから、キーボードが変換中の字を決めるまで（ms。iPhone では、ページとキーボードの間のやり取りの分だけ後になる） */
  lateMs?: number
  /** フォーカスを戻した出来事の中でページがほかへ移しても、決めた字を書く（compositionend はフォーカスのある所へ） */
  writeAfterFocusMoved?: boolean
}

/** WebKit の変換を真似る（上の決まり） */
export function imitateWebkitIme({ lateMs = 30, writeAfterFocusMoved = false }: WebkitImeOptions = {}): WebkitIme {
  /** 変換の印（欄と、変換を始めた時の字・今の字） */
  let mark: { el: Field; base: string; text: string } | null = null
  let lost = false
  let refocused = 0
  const timers = new Set<ReturnType<typeof setTimeout>>()
  /** 印の字が消えた（欄が外れた・ページが欄の字を替えた） */
  const gone = () => !!mark && (!mark.el.isConnected || mark.el.value !== mark.text)
  const write = (m: NonNullable<typeof mark>, endAt: Element) => {
    fireEvent.input(m.el, { target: { value: m.text } })
    fireEvent.compositionEnd(endAt, { data: m.text.slice(m.base.length) })
  }
  /** キーボードが後から決める（印の所を選び直し、フォーカスを戻してから書く） */
  const decideLate = (m: NonNullable<typeof mark>) => {
    mark = null
    if (document.activeElement !== m.el) {
      refocused++
      act(() => m.el.focus())
    }
    const active = document.activeElement
    if (active === m.el) write(m, m.el)
    else if (writeAfterFocusMoved) write(m, active instanceof Element && active !== document.body ? active : m.el)
  }
  const onFocusOut = (e: FocusEvent) => {
    const m = mark
    if (!m || e.target !== m.el) return
    const t = setTimeout(() => {
      timers.delete(t)
      if (mark !== m) return
      // キーボードに変換中の字が見えている時だけ決める
      if (gone()) lost = true
      else decideLate(m)
    }, lateMs)
    timers.add(t)
  }
  document.addEventListener('focusout', onFocusOut, true)
  return {
    type: (el, text) => {
      if (lost || gone()) {
        lost = true
        return false
      }
      if (mark && mark.el !== el) return false
      if (!mark) {
        mark = { el, base: el.value, text: el.value }
        fireEvent.compositionStart(el, { data: '' })
      }
      fireEvent.compositionUpdate(el, { data: text })
      const value = mark.base + text
      fireEvent.input(el, { target: { value } })
      mark.text = el.value
      return el.value === value
    },
    confirm: () => {
      if (lost || gone()) {
        lost = false
        mark = null
        return false
      }
      if (!mark) return false
      const m = mark
      mark = null
      write(m, m.el)
      return true
    },
    stuck: () => lost || gone(),
    refocused: () => refocused,
    mark: () => (mark ? { ...mark } : null),
    dispose: () => {
      document.removeEventListener('focusout', onFocusOut, true)
      for (const t of timers) clearTimeout(t)
      timers.clear()
    },
  }
}
