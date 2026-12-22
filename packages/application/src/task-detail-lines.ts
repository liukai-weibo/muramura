/** 任务详情按行拆开：空内容视为 0 行。 */
export function splitDetailLines(detail: string): string[] {
  return detail.length > 0 ? detail.split(/\r?\n/) : []
}

/**
 * 计算新详情每行的时间戳：
 * - 文本与旧行相同、且相对顺序保持（LCS 匹配）→ 继承旧时间；
 * - 新增行、被改写的行 → 保存时刻；
 * - 旧行里多出来的（被删除）→ 丢弃。
 */
export function alignDetailLineStamps(
  previousDetail: string,
  previousStamps: string[] | undefined,
  nextDetail: string,
  now: string,
): string[] {
  const previousLines = splitDetailLines(previousDetail)
  const nextLines = splitDetailLines(nextDetail)
  if (nextLines.length === 0) return []
  const stamps = previousStamps ?? []
  const matched = matchUnchangedLines(previousLines, nextLines)
  return nextLines.map((_, index) => {
    const previousIndex = matched.get(index)
    if (previousIndex === undefined) return now
    const stamp = stamps[previousIndex]
    return typeof stamp === 'string' && stamp.length > 0 ? stamp : now
  })
}

/**
 * 最长公共子序列匹配：返回「新行下标 → 旧行下标」。
 * 同样的行出现多次时按顺序一一对应，保证每行拿到自己的时间。
 */
function matchUnchangedLines(previous: string[], next: string[]): Map<number, number> {
  const matched = new Map<number, number>()
  // 行数过多时退化为逐位匹配，避免 O(n*m) 内存爆炸。
  if (previous.length * next.length > 4_000_000) {
    const limit = Math.min(previous.length, next.length)
    for (let index = 0; index < limit; index += 1) {
      if (previous[index] === next[index]) matched.set(index, index)
    }
    return matched
  }
  const rows = previous.length
  const cols = next.length
  const table = new Uint16Array((rows + 1) * (cols + 1))
  const at = (row: number, col: number) => row * (cols + 1) + col
  const read = (row: number, col: number): number => table[at(row, col)] ?? 0
  for (let row = 1; row <= rows; row += 1) {
    for (let col = 1; col <= cols; col += 1) {
      table[at(row, col)] = previous[row - 1] === next[col - 1]
        ? read(row - 1, col - 1) + 1
        : Math.max(read(row - 1, col), read(row, col - 1))
    }
  }
  let row = rows
  let col = cols
  while (row > 0 && col > 0) {
    if (previous[row - 1] === next[col - 1]) {
      matched.set(col - 1, row - 1)
      row -= 1
      col -= 1
    } else if (read(row - 1, col) >= read(row, col - 1)) {
      row -= 1
    } else {
      col -= 1
    }
  }
  return matched
}
