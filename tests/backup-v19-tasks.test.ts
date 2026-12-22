import { describe, expect, it } from 'vitest'
import { BackupApplicationService } from '../packages/application/src/backup'
import type { BackupRepository, Task, TaskBackupStore } from '@knowledge-base/contracts'

function stubRepository(): BackupRepository {
  return {
    async exportData() {
      return {
        items: [], reviews: [], methods: [], methodEvidence: [], methodVersions: [], methodApplications: [],
        itemStatusEvents: [], itemLinks: [], methodTombstones: [], explorationTracks: [],
        dailyNotes: [], dailyNoteEntries: [], moodEntries: [], mealEntries: [], dailySummaries: [],
        dailyDietRecommendations: [], homeAiCards: [], homeAiCardCaches: [], sleepEntries: [], tasks: [],
      } as unknown as ReturnType<BackupRepository['exportData']> extends Promise<infer T> ? T : never
    },
    async replaceData() { return undefined },
  }
}

const task: Task = {
  id: 'task-1', title: '详情行时间', scope: 'work', status: 'active',
  isUrgent: false, isImportant: true, detail: '第一行\n第二行',
  detailLineStamps: ['2026-12-14T10:00:00.000Z', '2026-12-14T10:05:00.000Z'],
  createdAt: '2026-12-14T02:00:00.000Z', updatedAt: '2026-12-14T02:00:00.000Z',
}

function stubTasks(seed: Task[] = []) {
  const tasks = [...seed]
  const store: TaskBackupStore = {
    async exportBackup() { return tasks },
    async replaceBackup(values) { tasks.splice(0, tasks.length, ...values) },
  }
  return { store, tasks }
}

const service = (store: TaskBackupStore) =>
  new BackupApplicationService(stubRepository(), undefined, undefined, undefined, undefined, undefined, undefined, undefined, undefined, undefined, store)

const baseCollections = {
  items: [], reviews: [], methods: [], methodEvidence: [], methodVersions: [], methodApplications: [],
  itemStatusEvents: [], itemLinks: [], methodTombstones: [], explorationTracks: [],
  dailyNotes: [], dailyNoteEntries: [], moodEntries: [], mealEntries: [], dailySummaries: [],
  dailyDietRecommendations: [], homeAiCards: [], homeAiCardCaches: [], sleepEntries: [],
}

describe('backup V19 detail line stamps', () => {
  it('exports version 19 with line stamps', async () => {
    const backup = await service(stubTasks([task]).store).createBackup()
    expect(backup.version).toBe(19)
    const tasks = (backup as unknown as { data: { tasks: Task[] } }).data.tasks
    expect(tasks[0]?.detailLineStamps).toEqual(task.detailLineStamps)
  })

  it('upgrades a V18 task without stamps to V19', () => {
    const legacy = {
      format: 'knowledge-base-backup', version: 18,
      exportedAt: '2026-12-14T00:00:00.000Z', appVersion: '0.6.1',
      data: {
        ...baseCollections,
        tasks: [{ id: 'task-1', title: '旧任务', scope: 'work', status: 'active', isUrgent: false, isImportant: true, createdAt: task.createdAt, updatedAt: task.updatedAt }],
      },
    }
    const parsed = service(stubTasks().store).parseAndValidate(JSON.stringify(legacy))
    expect(parsed.version).toBe(19)
    const tasks = (parsed as unknown as { data: { tasks: Task[] } }).data.tasks
    expect(tasks[0]?.detailLineStamps).toBeUndefined()
  })

  it('rejects a stamp that is not a date', () => {
    const invalid = {
      format: 'knowledge-base-backup', version: 19,
      exportedAt: '2026-12-14T00:00:00.000Z', appVersion: '0.7.0',
      data: {
        ...baseCollections,
        tasks: [{ id: 'task-1', title: '坏时间', status: 'active', isUrgent: false, isImportant: true, createdAt: task.createdAt, updatedAt: task.updatedAt, detailLineStamps: ['not-a-date'] }],
      },
    }
    expect(() => service(stubTasks().store).parseAndValidate(JSON.stringify(invalid))).toThrow()
  })
})
