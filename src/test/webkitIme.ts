// テスト用: iPhone・iPad の WebKit の日本語の変換（IME）を真似る（docs/SPEC.md の 22. の「段階3の2回目の直し（c36306b）を試した答え
// （入力のキャンセルの後に打てなくなる）」。jsdom・Chromium は、この食い違いを起こさない）。WebKit の決まり（WebCore の Editor）:
// - 変換中の字は、欄の中の字のかたまり（変換の印）として WebKit が持つ。ページが欄からフォーカスを外しても、欄を空にしても、欄を外しても
//   WebKit は変換を終えない
// - 欄から外れた後に、キーボードが変換中の字を決める（compositionend と、決めた字の入力の出来事）。決めるのは、外れた欄にまだ変換中の字が
//   残っている時だけ（その前にページが欄を空にした・外した時は、キーボードには変換中の字が見えず、決めない）
// - 印が消えた字（空にした・外した欄の字）を指したまま残ると、その後は打つたびに WebKit が印の所を選ぼうとして選べず、どの欄に打っても
//   字が入らない（compositionstart も入力の出来事も来ない。キーボードの変換の候補は出る）。変換の候補を押す（決める）と印が外れる（その
//   1回は字が入らない）
// 使い方: const ime = imitateWebkitIme(); ime.type(el, 'かいぎ')（打った字が入ったら true）; ime.confirm()（候補を押す）; ime.stuck()
import { fireEvent } from '@testing-library/react'

type Field = HTMLInputElement | HTMLTextAreaElement

export interface WebkitIme {
  /** el（フォーカスのある欄）で変換中の字を text にする（1つ打つごと）。字が入ったら true、入らなかったら false */
  type: (el: Field, text: string) => boolean
  /** 変換の候補を押して決める。印が消えた字を指していた時は、印を外すだけ（字は入らない。false） */
  confirm: () => boolean
  /** 打っても字が入らない（印が消えた字を指したまま） */
  stuck: () => boolean
  /** 見張るのをやめる */
  dispose: () => void
}

/**
 * WebKit の変換を真似る。lateMs は、欄から外れてからキーボードが変換中の字を決めるまで（iPhone では、ページとキーボードの間の
 * やり取りの分だけ後になる）
 */
export function imitateWebkitIme({ lateMs = 30 }: { lateMs?: number } = {}): WebkitIme {
  /** 変換の印（欄と、変換を始めた時の字・今の字） */
  let mark: { el: Field; base: string; text: string } | null = null
  let lost = false
  const timers = new Set<ReturnType<typeof setTimeout>>()
  /** 印の字が消えた（欄が外れた・ページが欄の字を替えた） */
  const gone = () => !!mark && (!mark.el.isConnected || mark.el.value !== mark.text)
  const decide = (m: NonNullable<typeof mark>) => {
    mark = null
    fireEvent.input(m.el, { target: { value: m.text } })
    fireEvent.compositionEnd(m.el, { data: m.text.slice(m.base.length) })
  }
  const onFocusOut = (e: FocusEvent) => {
    const m = mark
    if (!m || e.target !== m.el) return
    const t = setTimeout(() => {
      timers.delete(t)
      if (mark !== m) return
      // キーボードに変換中の字が見えている時だけ決める
      if (gone()) lost = true
      else decide(m)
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
      decide(mark)
      return true
    },
    stuck: () => lost || gone(),
    dispose: () => {
      document.removeEventListener('focusout', onFocusOut, true)
      for (const t of timers) clearTimeout(t)
      timers.clear()
    },
  }
}
