// リストの行の操作（行のチェック・L の Task List の依頼者の名前）で、その行の欄（行の中の直し・依頼者の欄）が消える・替わる前（docs/SPEC.md
// の 3.6・22. の「段階3の2回目の答えの結合の版（c36306b）を試した答え（入力のキャンセルの後に打てなくなる）」）。iPhone・iPad の WebKit は、
// 欄から外れた後に変換を決める。その前に行（済みにして畳んである済みの所へ移る）・欄を外すと、その後はどの欄に打っても字が入らなくなる
// （src/ui/compositionEnd.ts）。Android・PC（Chromium は外した時に変換を決める）は今までどおりすぐ
import { afterLeavingComposition } from '../../../ui/compositionEnd'
import { currentPopSource } from '../../../ui/device'

/** iPhone・iPad でその行（row）の欄が変換の途中なら、先に欄から外し、変換が終わってから run を呼ぶ（そうでなければすぐ） */
export function afterRowComposition(row: Element | null, run: () => void): void {
  if (currentPopSource() === 'edge-flick' && afterLeavingComposition(row, run)) return
  run()
}
