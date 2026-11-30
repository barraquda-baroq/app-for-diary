// 変換の終わりを待つ（src/ui/compositionEnd.ts。docs/SPEC.md の 22. の「段階3の2回目の答えの結合の版（c36306b）を試した答え（入力の
// キャンセルの後に打てなくなる）」）: 変換は1つずつ、compositionend はどこへ来ても変換を終える、WebKit が変換を決める時に戻したフォーカスと
// 人が戻したフォーカスを見分ける（人が押したとみるのは mousedown とキーだけ）、終わりが来ない時は上限で終わったとみなす、小さな画面を
// 閉じる前に変換の終わりを待つ（deferUntilCompositionEnd）
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import * as compositionEnd from './compositionEnd'
import {
  afterCompositionEnd,
  afterLeavingComposition,
  closePending,
  COMPOSITION_END_WAIT_MS,
  deferUntilCompositionEnd,
  isComposingIn,
  replaceAfterCompositionEnd,
} from './compositionEnd'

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
    [
      'その欄を押して離した（mousedown。iPhone・iPad は離した後に送る）',
      () => a.dispatchEvent(new MouseEvent('mousedown', { bubbles: true })),
    ],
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

  it.each([
    ['pointerdown', () => a.dispatchEvent(new Event('pointerdown', { bubbles: true }))],
    ['touchstart', () => a.dispatchEvent(new Event('touchstart', { bubbles: true }))],
  ])(
    '待ち始めた後に指がその欄の上に置かれただけ（%s。払う・スクロールする指は mousedown を送らない）のフォーカスは、WebKit の（true）',
    (_, act) => {
      start(a)
      button.focus()
      const run = vi.fn()
      afterCompositionEnd(a, run)
      act()
      let during: boolean | undefined
      a.addEventListener('focus', () => (during = refocusedToConfirm?.(a)), { once: true })
      a.focus()
      expect(during).toBe(true)
      vi.advanceTimersByTime(0)
      expect(run).toHaveBeenCalledTimes(1)
    },
  )

  it('ほかの欄を押した後にこの欄へ来たフォーカスは、人が戻したのではない（WebKit の）', () => {
    start(a)
    button.focus()
    afterCompositionEnd(a, vi.fn())
    b.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }))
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

describe('deferUntilCompositionEnd（小さな画面を閉じる前）', () => {
  it('変換中の欄が無い時は何もしない（false。呼んだ側がすぐ閉じる）', () => {
    const run = vi.fn()
    expect(deferUntilCompositionEnd(run)).toBe(false)
    expect(run).not.toHaveBeenCalled()
  })

  it('外した時に変換が終わった（Chromium）時も false', () => {
    a.focus()
    start(a)
    a.addEventListener('blur', () => end(a), { once: true })
    const run = vi.fn()
    expect(deferUntilCompositionEnd(run)).toBe(false)
    expect(document.activeElement).not.toBe(a)
    expect(run).not.toHaveBeenCalled()
  })

  it('変換中（WebKit）: 先に欄から外し（true）、変換が終わった後の 0ms に1回だけ呼ぶ。待っている間に来た物も true にして呼ばない。WebKit が戻したフォーカスはまたすぐ外す', () => {
    a.focus()
    start(a)
    const run = vi.fn()
    const again = vi.fn()
    expect(deferUntilCompositionEnd(run)).toBe(true)
    expect(document.activeElement).not.toBe(a)
    expect(deferUntilCompositionEnd(again)).toBe(true)
    a.focus()
    expect(document.activeElement).not.toBe(a)
    vi.advanceTimersByTime(0)
    expect(run).toHaveBeenCalledTimes(1)
    expect(again).not.toHaveBeenCalled()
    // 済んだ後は、また待てる
    b.focus()
    start(b)
    const next = vi.fn()
    expect(deferUntilCompositionEnd(next)).toBe(true)
    vi.advanceTimersByTime(COMPOSITION_END_WAIT_MS)
    expect(next).toHaveBeenCalledTimes(1)
  })
})

describe('deferUntilCompositionEnd の待つ欄・closePending・replaceAfterCompositionEnd・afterLeavingComposition', () => {
  it('フォーカスの無い、小さな画面（aria-modal）の外の欄の印（外れた後に compositionend が来ないまま残った物）では待たない（false）', () => {
    start(a)
    const run = vi.fn()
    expect(deferUntilCompositionEnd(run)).toBe(false)
    expect(closePending()).toBe(false)
    // 小さな画面の中の欄は、フォーカスが無くても待つ（［×］の mousedown で外れた欄）
    const sheet = document.createElement('div')
    sheet.setAttribute('aria-modal', 'true')
    sheet.append(b)
    document.body.append(sheet)
    start(b)
    expect(deferUntilCompositionEnd(run)).toBe(true)
    expect(closePending()).toBe(true)
    end(b)
    vi.advanceTimersByTime(0)
    expect(run).toHaveBeenCalledTimes(1)
    expect(closePending()).toBe(false)
  })

  it('replaceAfterCompositionEnd は閉じるのを待つ1つだけの所を使わない: 閉じるのを待っている間でも別に待ち、先に待った物から呼ぶ。WebKit が戻したフォーカスはまたすぐ外す', () => {
    const sheet = document.createElement('div')
    sheet.setAttribute('aria-modal', 'true')
    sheet.append(a)
    document.body.append(sheet)
    a.focus()
    start(a)
    const order: string[] = []
    expect(deferUntilCompositionEnd(() => order.push('close'))).toBe(true)
    expect(replaceAfterCompositionEnd(() => order.push('replace'))).toBe(true)
    a.focus()
    expect(document.activeElement).not.toBe(a)
    vi.advanceTimersByTime(0)
    expect(order).toEqual(['close', 'replace'])
    // 変換中の欄が無い時は false（呼んだ側がすぐ替える）
    expect(replaceAfterCompositionEnd(() => order.push('now'))).toBe(false)
  })

  it('afterLeavingComposition は、その中（行）の欄が変換中の時だけ、先に外して待つ（true）。ほかの所の欄・変換中でない時は false', () => {
    const row = document.createElement('div')
    const inRow = document.createElement('input')
    row.append(inRow)
    document.body.append(row)
    const run = vi.fn()
    expect(afterLeavingComposition(row, run)).toBe(false)
    a.focus()
    start(a)
    expect(afterLeavingComposition(row, run)).toBe(false)
    expect(document.activeElement).toBe(a)
    inRow.focus()
    start(inRow)
    expect(afterLeavingComposition(row, run)).toBe(true)
    expect(document.activeElement).not.toBe(inRow)
    expect(run).not.toHaveBeenCalled()
    end(inRow)
    vi.advanceTimersByTime(0)
    expect(run).toHaveBeenCalledTimes(1)
  })
})
