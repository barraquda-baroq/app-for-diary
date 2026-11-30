// テスト用: 時刻の欄の乱数の手順のテスト（src/test/timeFieldsFuzz.ts）が数える「決めた」回数。テストの vi.mock が、空でない patch の
// editTimes（登録・詳細の画面の onTimes 1回）をここへ控える（ほかを読み込まない小さな部品にして、vi.mock の中から読めるようにする）
export const commitLog: Array<Record<string, unknown>> = []
/** 本物の editTimes（ほかの端末で値を替える手順に使う。控えない） */
export const realEditTimes: { fn: ((cur: never, patch: never) => unknown) | null } = { fn: null }
