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
  id: 'task-1', title: '买菜', scope: 'life', status: 'active',
  isUrgent: false, isImportant: true,
  createdAt: '2026-12-03T02:00:00.000Z', updatedAt: '2026-12-03T02:00:00.000Z',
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

describe('backup V18 task scope', () => {
  it('exports version 18 with work/life scope', async () => {
    const backup = await service(stubTasks([task]).store).createBackup()
    expect(backup.version).toBe(18)
    const tasks = (backup as unknown as { data: { tasks: Task[] } }).data.tasks
    expect(tasks[0]).toMatchObject({ scope: 'life' })
  })

  it('defaults a V17 task to the work board', () => {
    const legacy = {
      format: 'knowledge-base-backup', version: 17,
      exportedAt: '2026-12-03T00:00:00.000Z', appVersion: '0.5.1',
      data: { ...baseCollections, tasks: [{ id: 'task-1', title: '旧任务', status: 'active', isUrgent: false, isImportant: true, createdAt: task.createdAt, updatedAt: task.updatedAt }] },
    }
    const parsed = service(stubTasks().store).parseAndValidate(JSON.stringify(legacy))
    expect(parsed.version).toBe(18)
    const tasks = (parsed as unknown as { data: { tasks: Task[] } }).data.tasks
    expect(tasks[0]!.scope).toBe('work')
  })

  it('rejects an unknown scope', () => {
    const broken = {
      format: 'knowledge-base-backup', version: 18,
      exportedAt: '2026-12-03T00:00:00.000Z', appVersion: '0.6.0',
      data: { ...baseCollections, tasks: [{ ...task, scope: 'hobby' }] },
    }
    expect(() => service(stubTasks().store).parseAndValidate(JSON.stringify(broken))).toThrow(/工作\/生活/)
  })
})
