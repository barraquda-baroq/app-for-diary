// 変換の終わりを待つ（src/ui/compositionEnd.ts。docs/SPEC.md の 22. の「段階3の2回目の直し（c36306b）を試した答え（入力のキャンセルの
// 後に打てなくなる）」）: 変換は1つずつ、compositionend はどこへ来ても変換を終える、WebKit が変換を決める時に戻したフォーカスと人が
// 戻したフォーカスを見分ける、終わりが来ない時は上限で終わったとみなす
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import * as compositionEnd from './compositionEnd'
import { afterCompositionEnd, COMPOSITION_END_WAIT_MS, isComposingIn } from './compositionEnd'

const { refocusedToConfirm } = compositionEnd as typeof compositionEnd & {
  refocusedToConfirm?: (el: Element | null | undefined) => boolean
}

let a: HTMLInputElement
let b: HTMLInputElement
let button: HTMLButtonElement
beforeEach(() => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
  document.body.innerHTML = '<input id="a"><input id="b"><button id="btn">畳む</button>'
  a = document.getElementById('a') as HTMLInputElement
  b = document.getElementById('b') as HTMLInputElement
  button = document.getElementById('btn') as HTMLButtonElement
  // 前のテストの変換を終える
  document.dispatchEvent(new CompositionEvent('compositionend', { bubbles: true }))
})
afterEach(() => {
  vi.useRealTimers()
  document.body.innerHTML = ''
})

const start = (el: Element) => el.dispatchEvent(new CompositionEvent('compositionstart', { bubbles: true }))
const end = (el: Element) => el.dispatchEvent(new CompositionEvent('compositionend', { bubbles: true }))

describe('変換中か', () => {
  it('変換は1つずつ: ほかの欄で変換を始めると、前の欄は変換中でない。compositionend はどこへ来ても変換を終える（WebKit はフォーカスのある所へ送る）', () => {
    start(a)
    expect(isComposingIn(a)).toBe(true)
    start(b)
    expect(isComposingIn(a)).toBe(false)
    expect(isComposingIn(b)).toBe(true)
    end(button)
    expect(isComposingIn(b)).toBe(false)
  })
})

describe('afterCompositionEnd', () => {
  it('compositionend がほかの所（フォーカスのある畳むボタン）へ来ても、その後の 0ms に1回だけ呼ぶ', () => {
    start(a)
    const run = vi.fn()
    afterCompositionEnd(a, run)
    end(button)
    expect(run).not.toHaveBeenCalled()
    vi.advanceTimersByTime(0)
    expect(run).toHaveBeenCalledTimes(1)
    vi.advanceTimersByTime(COMPOSITION_END_WAIT_MS)
    expect(run).toHaveBeenCalledTimes(1)
  })

  it('終わりが来ないまま上限で呼んだ時は、その欄はもう変換中でない（後で同じ欄をやめる時に待たない）', () => {
    start(a)
    const run = vi.fn()
    afterCompositionEnd(a, run)
    vi.advanceTimersByTime(COMPOSITION_END_WAIT_MS)
    expect(run).toHaveBeenCalledTimes(1)
    expect(isComposingIn(a)).toBe(false)
    const again = vi.fn()
    afterCompositionEnd(a, again)
    expect(again).toHaveBeenCalledTimes(1)
  })

  it('待っている間に、人が押さず・キーも打たずに欄へフォーカスが来た（WebKit がキーボードで変換を決める時に戻す）: そのフォーカスの中で refocusedToConfirm が true、その後の 0ms に呼び、欄はもう変換中でない', () => {
    a.focus()
    start(a)
    // 払った指はやめる前に押している（待ち始めた後ではない）
    a.dispatchEvent(new Event('pointerdown', { bubbles: true }))
    button.focus()
    const run = vi.fn()
    afterCompositionEnd(a, run)
    let during: boolean | undefined
    a.addEventListener('focus', () => (during = refocusedToConfirm?.(a)), { once: true })
    a.focus()
    expect(during).toBe(true)
    expect(isComposingIn(a)).toBe(false)
    vi.advanceTimersByTime(0)
    expect(run).toHaveBeenCalledTimes(1)
  })

  it.each([
    ['その欄を押した（pointerdown）', () => a.dispatchEvent(new Event('pointerdown', { bubbles: true }))],
    ['その欄を指で押した（touchstart）', () => a.dispatchEvent(new Event('touchstart', { bubbles: true }))],
    ['その欄をマウスで押した（mousedown）', () => a.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }))],
    ['キーを打った（Tab）', () => button.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', bubbles: true }))],
  ])('待ち始めた後に人が%s後のフォーカスは、WebKit のではない（false。待ち続ける）', (_, act) => {
    start(a)
    button.focus()
    const run = vi.fn()
    afterCompositionEnd(a, run)
    act()
    let during: boolean | undefined
    a.addEventListener('focus', () => (during = refocusedToConfirm?.(a)), { once: true })
    a.focus()
    expect(during).toBe(false)
    expect(isComposingIn(a)).toBe(true)
    vi.advanceTimersByTime(0)
    expect(run).not.toHaveBeenCalled()
    vi.advanceTimersByTime(COMPOSITION_END_WAIT_MS)
    expect(run).toHaveBeenCalledTimes(1)
  })

  it('ほかの欄を押した後にこの欄へ来たフォーカスは、人が戻したのではない（WebKit の）', () => {
    start(a)
    button.focus()
    afterCompositionEnd(a, vi.fn())
    b.dispatchEvent(new Event('pointerdown', { bubbles: true }))
    let during: boolean | undefined
    a.addEventListener('focus', () => (during = refocusedToConfirm?.(a)), { once: true })
    a.focus()
    expect(during).toBe(true)
  })

  it('待っていない欄へのフォーカスは、いつも false', () => {
    start(a)
    let during: boolean | undefined
    a.addEventListener('focus', () => (during = refocusedToConfirm?.(a)), { once: true })
    a.focus()
    expect(during).toBe(false)
  })
})
