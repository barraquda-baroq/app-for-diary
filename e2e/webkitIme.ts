// E2E 用: iPhone・iPad の WebKit の日本語の変換（IME）を、Chromium のページの中で真似る（docs/SPEC.md の 22. の「段階3の2回目の答えの
// 結合の版（c36306b）を試した答え（入力のキャンセルの後に打てなくなる）」。単体テストの src/test/webkitIme.ts と同じ決まり）。Chromium の
// 本物の変換は、欄から外した時にその場で決まるので、この食い違いは起きない。そこで変換は合成した出来事（compositionstart・
// compositionupdate・入力の出来事・compositionend）で送り、WebKit と同じく:
// - ページが欄からフォーカスを外しても変換を終えず、外れてから少し後（LATE_MS）にキーボードが決める（外れた欄にまだ変換中の字が
//   残っている時だけ）。決める時は印の所を選び直すので、フォーカスの無い欄へフォーカスが戻る。そのフォーカスの出来事の中でページが
//   ほかへ移した（または欄にフォーカスできない: 小さな画面の後ろで inert）時は、決めた字は書かず compositionend も来ない（印は外れる）
// - その前にページが欄を空にした・外した時は、変換の印が消えた字を指したまま残り、その後はどの欄に打っても字が入らない（stuck。
//   変換の候補を押すと印が外れる）
// 使い方: await installWebkitIme(page)（ページを開く前。{ lateMs } で決めるまでの長さ、{ write: true } で決める時に決めた字を欄へ
// 書き直す: WebKit の insertTextForConfirmedComposition と同じ。ページがその間に欄を空にしていたら、字が戻る）、
// await imeType(page, 'かいぎ')（フォーカスのある欄。字が入ったか）、await imeConfirm(page)（候補を押す）、await imeStuck(page)、
// await imeRefocused(page)（決める時にフォーカスを戻した回数）
import type { Page } from '@playwright/test'

/** 欄から外れてから、キーボードが変換中の字を決めるまで（ms。初めの値） */
const LATE_MS = 40

export interface WebkitImeOptions {
  /** 欄から外れてから、キーボードが変換中の字を決めるまで（ms） */
  lateMs?: number
  /** 決める時に、決めた字を欄へ書き直す（初めは書き直さず、入力の出来事だけ送る） */
  write?: boolean
}

declare global {
  interface Window {
    __wkIme?: {
      type: (text: string) => boolean
      confirm: () => boolean
      stuck: () => boolean
      refocused: () => number
    }
  }
}

export async function installWebkitIme(page: Page, { lateMs = LATE_MS, write = false }: WebkitImeOptions = {}): Promise<void> {
  await page.addInitScript(
    ({ lateMs, write }: { lateMs: number; write: boolean }) => {
      type Field = HTMLInputElement | HTMLTextAreaElement
      let mark: { el: Field; base: string; text: string } | null = null
      let lost = false
      let refocused = 0
      const setValue = (el: Field, v: string) => {
        const proto = el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype
        Object.getOwnPropertyDescriptor(proto, 'value')?.set?.call(el, v)
      }
      const gone = () => !!mark && (!mark.el.isConnected || mark.el.value !== mark.text)
      const decide = (m: NonNullable<typeof mark>) => {
        mark = null
        if (write) setValue(m.el, m.text)
        m.el.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertFromComposition', data: m.text }))
        m.el.dispatchEvent(new CompositionEvent('compositionend', { bubbles: true, data: m.text.slice(m.base.length) }))
      }
      /** キーボードが後から決める（印の所を選び直し、フォーカスを戻してから書く） */
      const decideLate = (m: NonNullable<typeof mark>) => {
        if (document.activeElement !== m.el) {
          refocused++
          m.el.focus({ preventScroll: true })
        }
        if (document.activeElement === m.el) decide(m)
        else mark = null
      }
      document.addEventListener(
        'focusout',
        (e) => {
          const m = mark
          if (!m || e.target !== m.el) return
          setTimeout(() => {
            if (mark !== m) return
            if (gone()) lost = true
            else decideLate(m)
          }, lateMs)
        },
        true,
      )
      window.__wkIme = {
        type: (text) => {
          const el = document.activeElement
          if (!(el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement)) return false
          if (lost || gone()) {
            lost = true
            return false
          }
          if (mark && mark.el !== el) return false
          if (!mark) {
            mark = { el, base: el.value, text: el.value }
            el.dispatchEvent(new CompositionEvent('compositionstart', { bubbles: true, data: '' }))
          }
          el.dispatchEvent(new CompositionEvent('compositionupdate', { bubbles: true, data: text }))
          const value = mark.base + text
          setValue(el, value)
          el.dispatchEvent(
            new InputEvent('input', { bubbles: true, inputType: 'insertCompositionText', data: text, isComposing: true }),
          )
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
        refocused: () => refocused,
      }
    },
    { lateMs, write },
  )
}

/** フォーカスのある欄で、text を1字ずつ変換の途中まで打つ。字が入ったか */
export function imeType(page: Page, text: string): Promise<boolean> {
  return page.evaluate((t) => {
    let ok = true
    for (let i = 1; i <= t.length; i++) ok = window.__wkIme!.type(t.slice(0, i)) && ok
    return ok
  }, text)
}

/** 変換の候補を押して決める */
export function imeConfirm(page: Page): Promise<boolean> {
  return page.evaluate(() => window.__wkIme!.confirm())
}

/** 打っても字が入らない（変換の印が消えた字を指したまま） */
export function imeStuck(page: Page): Promise<boolean> {
  return page.evaluate(() => window.__wkIme!.stuck())
}

/** キーボードが後から決めた時に、欄へフォーカスを戻した回数 */
export function imeRefocused(page: Page): Promise<number> {
  return page.evaluate(() => window.__wkIme!.refocused())
}
