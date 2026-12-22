import { describe, expect, it } from 'vitest'
import { alignDetailLineStamps } from '../packages/application/src/task-detail-lines'

const NOW = '2026-12-14T10:00:00.000Z'

describe('alignDetailLineStamps', () => {
  it('keeps the stamp of lines that did not change', () => {
    const stamps = alignDetailLineStamps('a\nb\nc', ['t1', 't2', 't3'], 'a\nb\nc', NOW)
    expect(stamps).toEqual(['t1', 't2', 't3'])
  })

  it('gives a changed line the save time and keeps the rest', () => {
    const stamps = alignDetailLineStamps('a\nb\nc', ['t1', 't2', 't3'], 'a\nB\nc', NOW)
    expect(stamps).toEqual(['t1', NOW, 't3'])
  })

  it('stamps inserted lines with now and keeps unchanged lines', () => {
    const stamps = alignDetailLineStamps('a\nb', ['t1', 't2'], 'a\nx\nb', NOW)
    expect(stamps).toEqual(['t1', NOW, 't2'])
  })

  it('drops stamps for removed lines', () => {
    const stamps = alignDetailLineStamps('a\nb\nc', ['t1', 't2', 't3'], 'a\nc', NOW)
    expect(stamps).toEqual(['t1', 't3'])
  })

  it('keeps stamps when equal lines move around', () => {
    const stamps = alignDetailLineStamps('a\nb', ['t1', 't2'], 'b\na', NOW)
    expect(stamps).toHaveLength(2)
    expect(stamps.filter(stamp => stamp !== NOW)).toHaveLength(1)
  })

  it('gives duplicate lines their stamps in order', () => {
    const stamps = alignDetailLineStamps('x\nx', ['t1', 't2'], 'x\nx', NOW)
    expect(stamps).toEqual(['t1', 't2'])
  })

  it('returns nothing for an empty detail', () => {
    expect(alignDetailLineStamps('a\nb', ['t1', 't2'], '', NOW)).toEqual([])
  })

  it('falls back to now when the old stamps are missing', () => {
    const stamps = alignDetailLineStamps('a', undefined, 'a', NOW)
    expect(stamps).toEqual([NOW])
  })
})
