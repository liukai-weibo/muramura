import {
  itemStatuses,
  homeAiCardSizes,
  homeAiCardThemes,
  homeAiCardRefreshModes,
  addDays,
  isValidSleepBed,
  isValidSleepWake,
  sleepDayOf,
  type SleepEntry,
  type BackupData,
  type BackupDataV3,
  type BackupDataV4,
  type BackupDataV5,
  type BackupDataV6,
  type BackupDataV7,
  type BackupDataV8,
  type BackupDataV9,
  type BackupDataV10,
  type BackupDataV11,
  type BackupDataV12,
  type BackupDataV13,
  type BackupDataV14,
  type BackupDataV15,
  type BackupDataV16,
  type BackupDataV17,
  type BackupDataV18,
  type BackupDataV19,
  type BackupDocument,
  type BackupRepository,
  type ItemStatusEvent,
  type MethodTombstone,
  type MethodVersion,
  type AiConversationBackupStore,
  type AiPreferenceBackupStore,
  type DailyNoteBackupStore,
  type MealEntryBackupStore,
  type MoodEntryBackupStore,
  type DailySummaryBackupStore,
  type DailyDietRecommendationBackupStore,
  type HomeAiCardBackupStore,
  type SleepBackupStore,
  type TaskBackupStore,
} from '@knowledge-base/contracts'
import { BusinessError, createId } from '@knowledge-base/domain'

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function invalidBackup(message: string): BusinessError {
  return new BusinessError('INVALID_BACKUP', message)
}

/** Schema 34 的 V11 备份里还带 slotIndex；Schema 35 之后没有了。存在时校验值域，缺省即新格式。 */
function hasValidLegacySlotIndex(entry: object): boolean {
  const value = (entry as { slotIndex?: unknown }).slotIndex
  if (value === undefined) return true
  return typeof value === 'number' && Number.isInteger(value) && value >= 0 && value <= 11
}

function requireUniqueIds(entries: Array<{ id: string }>, label: string): void {
  const ids = new Set<string>()
  for (const entry of entries) {
    if (!entry.id || ids.has(entry.id)) throw invalidBackup(`${label}存在空 ID 或重复 ID`)
    ids.add(entry.id)
  }
}

function isTimestamp(value: unknown): value is string {
  return typeof value === 'string' && value.length > 0 && !Number.isNaN(Date.parse(value))
}

function requireV3Timestamp(value: unknown, label: string): void {
  if (!isTimestamp(value)) throw invalidBackup(`V3 ${label}存在无效时间`)
}

/**
 * V12 的睡眠是「D-1 晚入睡 + D 早起床」的跨天记录；V13 改成「D 起床 + D 入睡」。
 * 恢复旧备份时按时间戳拆成两行：起床留在 D，入睡归到它所在的本地日期。
 */
function convertV12SleepEntries(entries: SleepEntry[]): SleepEntry[] {
  const byDate = new Map<string, SleepEntry>()
  const ensure = (date: string, createdAt: string, updatedAt: string): SleepEntry => {
    const existing = byDate.get(date)
    if (existing) return existing
    const created: SleepEntry = { id: createId(), sleepDate: date, createdAt, updatedAt }
    byDate.set(date, created)
    return created
  }
  for (const entry of entries) {
    if (entry.wakeAt) {
      const target = ensure(entry.sleepDate, entry.createdAt, entry.updatedAt)
      target.wakeAt = entry.wakeAt
      if (entry.note) target.note = entry.note
    }
    if (entry.bedAt) {
      const bedDate = sleepDayOf(entry.bedAt) ?? entry.sleepDate
      const target = ensure(bedDate, entry.createdAt, entry.updatedAt)
      target.bedAt = entry.bedAt
    }
  }
  return [...byDate.values()].sort((left, right) => left.sleepDate.localeCompare(right.sleepDate))
}

/** V3 在 Repository 开始事务前完成整份文档校验，避免部分写入。 */
function validateV3Data(data: BackupDataV3): void {
  const collections: Array<[string, unknown[]]> = [
    ['items', data.items], ['reviews', data.reviews], ['methods', data.methods],
    ['methodEvidence', data.methodEvidence], ['methodVersions', data.methodVersions],
    ['methodApplications', data.methodApplications], ['itemStatusEvents', data.itemStatusEvents],
    ['itemLinks', data.itemLinks], ['methodTombstones', data.methodTombstones], ['explorationTracks', data.explorationTracks],
  ]
  for (const [name, entries] of collections) {
    if (!Array.isArray(entries)) throw invalidBackup(`V3 备份缺少 ${name} 数据表`)
    for (const entry of entries) {
      if (!isRecord(entry)) throw invalidBackup(`V3 ${name}中存在无效记录`)
      if (name !== 'methodTombstones' && (typeof entry.id !== 'string' || !entry.id.trim())) throw invalidBackup(`V3 ${name}中存在无效 ID`)
    }
  }
  for (const item of data.items) {
    requireV3Timestamp(item.createdAt, '事项'); requireV3Timestamp(item.updatedAt, '事项')
    if (item.deletedAt !== undefined) requireV3Timestamp(item.deletedAt, '事项')
    if (item.explorationTrackId !== undefined && (typeof item.explorationTrackId !== 'string' || !item.explorationTrackId.trim())) throw invalidBackup('V3 事项存在无效主线引用')
  }
  for (const review of data.reviews) { requireV3Timestamp(review.createdAt, '复盘'); requireV3Timestamp(review.updatedAt, '复盘') }
  for (const method of data.methods) { requireV3Timestamp(method.createdAt, '方法'); requireV3Timestamp(method.updatedAt, '方法'); if (method.deletedAt !== undefined) requireV3Timestamp(method.deletedAt, '方法') }
  for (const entry of data.methodEvidence) requireV3Timestamp(entry.createdAt, '方法证据')
  for (const entry of data.methodVersions) requireV3Timestamp(entry.createdAt, '方法版本')
  for (const entry of data.methodApplications) requireV3Timestamp(entry.createdAt, '方法应用')
  for (const entry of data.itemStatusEvents) requireV3Timestamp(entry.createdAt, '状态事件')
  for (const entry of data.itemLinks) requireV3Timestamp(entry.createdAt, '想法来源关系')
  for (const entry of data.methodTombstones) requireV3Timestamp(entry.permanentlyDeletedAt, '方法墓碑')

  const trackIds = new Set<string>()
  const normalizedNames = new Set<string>()
  for (const track of data.explorationTracks) {
    if (!track.id.trim() || trackIds.has(track.id)) throw invalidBackup('V3 主线存在空 ID 或重复 ID')
    trackIds.add(track.id)
    if (typeof track.name !== 'string' || typeof track.normalizedName !== 'string') throw invalidBackup('V3 主线存在无效名称')
    const name = track.name.normalize('NFKC').trim()
    if (!name || [...name].length > 80 || name !== track.name || name.toLowerCase() !== track.normalizedName || normalizedNames.has(track.normalizedName)) throw invalidBackup('V3 主线名称或规范名无效')
    normalizedNames.add(track.normalizedName)
    requireV3Timestamp(track.createdAt, '主线'); requireV3Timestamp(track.updatedAt, '主线')
    if (track.deletedAt !== undefined) requireV3Timestamp(track.deletedAt, '主线')
  }
  if (data.items.some(item => item.explorationTrackId !== undefined && !trackIds.has(item.explorationTrackId))) throw invalidBackup('V3 事项引用了不存在的主线')
}

/**
 * 将 JSON 解析、旧版本补齐和整份引用校验作为确定性规则执行。
 * `newId` 显式注入后可在测试中固定旧备份补齐结果。
 */
export function parseAndValidateBackup(input: string, newId: () => string = createId): BackupDocument {
  let value: unknown
  try { value = JSON.parse(input) }
  catch { throw invalidBackup('备份文件不是有效的 JSON') }
  if (!isRecord(value) || value.format !== 'knowledge-base-backup') throw invalidBackup('这不是本系统的备份文件')
  if (value.version !== 1 && value.version !== 2 && value.version !== 3 && value.version !== 4 && value.version !== 5 && value.version !== 6 && value.version !== 7 && value.version !== 8 && value.version !== 9 && value.version !== 10 && value.version !== 11 && value.version !== 12 && value.version !== 13 && value.version !== 14 && value.version !== 15 && value.version !== 16 && value.version !== 17 && value.version !== 18 && value.version !== 19) throw invalidBackup(`不支持的备份版本：${String(value.version)}`)
  if (!isRecord(value.data)) throw invalidBackup('备份缺少 data 数据区')

  const requiredCollectionNames = ['items', 'reviews', 'methods', 'methodEvidence', 'itemLinks'] as const
  for (const name of requiredCollectionNames) {
    if (!Array.isArray(value.data[name])) throw invalidBackup(`备份缺少 ${name} 数据表`)
    if (value.data[name].some((entry) => !isRecord(entry) || typeof entry.id !== 'string')) {
      throw invalidBackup(`${name} 中存在无效记录`)
    }
  }

  const rawDocument = value as unknown as BackupDocument
  const legacyEvidence = rawDocument.data.methodEvidence
  const rawMethodVersions = Array.isArray(value.data.methodVersions)
    ? value.data.methodVersions as unknown as MethodVersion[]
    : rawDocument.data.methods.map((method) => ({
      id: newId(), methodId: method.id, version: method.version,
      title: method.title, applicable: method.applicable, unsuitable: method.unsuitable, steps: method.steps,
      sourceReviewId: legacyEvidence.find((entry) => entry.methodId === method.id)?.reviewId,
      createdAt: method.createdAt,
    }))
  const reviewIdsForNormalization = new Set(rawDocument.data.reviews.map((review) => review.id))
  const methodVersions: MethodVersion[] = rawMethodVersions.map((version): MethodVersion => {
    if (!version.sourceReviewId || reviewIdsForNormalization.has(version.sourceReviewId)) return version
    const { sourceReviewId: _sourceReviewId, ...normalizedVersion } = version
    return normalizedVersion
  })
  const methodApplications = Array.isArray(value.data.methodApplications)
    ? value.data.methodApplications as unknown as BackupDocument['data']['methodApplications']
    : []
  const itemStatusEvents: ItemStatusEvent[] = Array.isArray(value.data.itemStatusEvents)
    ? value.data.itemStatusEvents as unknown as ItemStatusEvent[]
    : rawDocument.data.items.map((item) => ({
      id: newId(), itemId: item.id, toStatus: item.status, createdAt: item.createdAt,
    }))
  const parsedMethodTombstones = Array.isArray(value.data.methodTombstones)
    ? value.data.methodTombstones as MethodTombstone[]
    : []
  const normalizedData: BackupData = { ...rawDocument.data, methodVersions, methodApplications, itemStatusEvents, methodTombstones: parsedMethodTombstones }
  const document: BackupDocument = value.version === 19
    ? { ...rawDocument, version: 19, data: { ...normalizedData, explorationTracks: value.data.explorationTracks as BackupDataV3['explorationTracks'], dailyNotes: Array.isArray(value.data.dailyNotes) ? value.data.dailyNotes as BackupDataV19['dailyNotes'] : [], dailyNoteEntries: Array.isArray(value.data.dailyNoteEntries) ? value.data.dailyNoteEntries as BackupDataV19['dailyNoteEntries'] : [], moodEntries: Array.isArray(value.data.moodEntries) ? value.data.moodEntries as BackupDataV19['moodEntries'] : [], mealEntries: Array.isArray(value.data.mealEntries) ? value.data.mealEntries as BackupDataV19['mealEntries'] : [], dailySummaries: Array.isArray(value.data.dailySummaries) ? value.data.dailySummaries as BackupDataV19['dailySummaries'] : [], dailyDietRecommendations: Array.isArray(value.data.dailyDietRecommendations) ? value.data.dailyDietRecommendations as BackupDataV19['dailyDietRecommendations'] : [], homeAiCards: Array.isArray(value.data.homeAiCards) ? value.data.homeAiCards as BackupDataV19['homeAiCards'] : [], homeAiCardCaches: Array.isArray(value.data.homeAiCardCaches) ? value.data.homeAiCardCaches as BackupDataV19['homeAiCardCaches'] : [], sleepEntries: Array.isArray(value.data.sleepEntries) ? value.data.sleepEntries as BackupDataV19['sleepEntries'] : [], tasks: Array.isArray(value.data.tasks) ? value.data.tasks as BackupDataV19['tasks'] : [] } }
    : value.version === 18
    ? { ...rawDocument, version: 18, data: { ...normalizedData, explorationTracks: value.data.explorationTracks as BackupDataV3['explorationTracks'], dailyNotes: Array.isArray(value.data.dailyNotes) ? value.data.dailyNotes as BackupDataV18['dailyNotes'] : [], dailyNoteEntries: Array.isArray(value.data.dailyNoteEntries) ? value.data.dailyNoteEntries as BackupDataV18['dailyNoteEntries'] : [], moodEntries: Array.isArray(value.data.moodEntries) ? value.data.moodEntries as BackupDataV18['moodEntries'] : [], mealEntries: Array.isArray(value.data.mealEntries) ? value.data.mealEntries as BackupDataV18['mealEntries'] : [], dailySummaries: Array.isArray(value.data.dailySummaries) ? value.data.dailySummaries as BackupDataV18['dailySummaries'] : [], dailyDietRecommendations: Array.isArray(value.data.dailyDietRecommendations) ? value.data.dailyDietRecommendations as BackupDataV18['dailyDietRecommendations'] : [], homeAiCards: Array.isArray(value.data.homeAiCards) ? value.data.homeAiCards as BackupDataV18['homeAiCards'] : [], homeAiCardCaches: Array.isArray(value.data.homeAiCardCaches) ? value.data.homeAiCardCaches as BackupDataV18['homeAiCardCaches'] : [], sleepEntries: Array.isArray(value.data.sleepEntries) ? value.data.sleepEntries as BackupDataV18['sleepEntries'] : [], tasks: Array.isArray(value.data.tasks) ? value.data.tasks as BackupDataV18['tasks'] : [] } }
    : value.version === 17
    ? { ...rawDocument, version: 17, data: { ...normalizedData, explorationTracks: value.data.explorationTracks as BackupDataV3['explorationTracks'], dailyNotes: Array.isArray(value.data.dailyNotes) ? value.data.dailyNotes as BackupDataV17['dailyNotes'] : [], dailyNoteEntries: Array.isArray(value.data.dailyNoteEntries) ? value.data.dailyNoteEntries as BackupDataV17['dailyNoteEntries'] : [], moodEntries: Array.isArray(value.data.moodEntries) ? value.data.moodEntries as BackupDataV17['moodEntries'] : [], mealEntries: Array.isArray(value.data.mealEntries) ? value.data.mealEntries as BackupDataV17['mealEntries'] : [], dailySummaries: Array.isArray(value.data.dailySummaries) ? value.data.dailySummaries as BackupDataV17['dailySummaries'] : [], dailyDietRecommendations: Array.isArray(value.data.dailyDietRecommendations) ? value.data.dailyDietRecommendations as BackupDataV17['dailyDietRecommendations'] : [], homeAiCards: Array.isArray(value.data.homeAiCards) ? value.data.homeAiCards as BackupDataV17['homeAiCards'] : [], homeAiCardCaches: Array.isArray(value.data.homeAiCardCaches) ? value.data.homeAiCardCaches as BackupDataV17['homeAiCardCaches'] : [], sleepEntries: Array.isArray(value.data.sleepEntries) ? value.data.sleepEntries as BackupDataV17['sleepEntries'] : [], tasks: Array.isArray(value.data.tasks) ? value.data.tasks as BackupDataV17['tasks'] : [] } }
    : value.version === 16
    ? { ...rawDocument, version: 16, data: { ...normalizedData, explorationTracks: value.data.explorationTracks as BackupDataV3['explorationTracks'], dailyNotes: Array.isArray(value.data.dailyNotes) ? value.data.dailyNotes as BackupDataV16['dailyNotes'] : [], dailyNoteEntries: Array.isArray(value.data.dailyNoteEntries) ? value.data.dailyNoteEntries as BackupDataV16['dailyNoteEntries'] : [], moodEntries: Array.isArray(value.data.moodEntries) ? value.data.moodEntries as BackupDataV16['moodEntries'] : [], mealEntries: Array.isArray(value.data.mealEntries) ? value.data.mealEntries as BackupDataV16['mealEntries'] : [], dailySummaries: Array.isArray(value.data.dailySummaries) ? value.data.dailySummaries as BackupDataV16['dailySummaries'] : [], dailyDietRecommendations: Array.isArray(value.data.dailyDietRecommendations) ? value.data.dailyDietRecommendations as BackupDataV16['dailyDietRecommendations'] : [], homeAiCards: Array.isArray(value.data.homeAiCards) ? value.data.homeAiCards as BackupDataV16['homeAiCards'] : [], homeAiCardCaches: Array.isArray(value.data.homeAiCardCaches) ? value.data.homeAiCardCaches as BackupDataV16['homeAiCardCaches'] : [], sleepEntries: Array.isArray(value.data.sleepEntries) ? value.data.sleepEntries as BackupDataV16['sleepEntries'] : [], tasks: Array.isArray(value.data.tasks) ? value.data.tasks as BackupDataV16['tasks'] : [] } }
    : value.version === 15
    ? { ...rawDocument, version: 15, data: { ...normalizedData, explorationTracks: value.data.explorationTracks as BackupDataV3['explorationTracks'], dailyNotes: Array.isArray(value.data.dailyNotes) ? value.data.dailyNotes as BackupDataV15['dailyNotes'] : [], dailyNoteEntries: Array.isArray(value.data.dailyNoteEntries) ? value.data.dailyNoteEntries as BackupDataV15['dailyNoteEntries'] : [], moodEntries: Array.isArray(value.data.moodEntries) ? value.data.moodEntries as BackupDataV15['moodEntries'] : [], mealEntries: Array.isArray(value.data.mealEntries) ? value.data.mealEntries as BackupDataV15['mealEntries'] : [], dailySummaries: Array.isArray(value.data.dailySummaries) ? value.data.dailySummaries as BackupDataV15['dailySummaries'] : [], dailyDietRecommendations: Array.isArray(value.data.dailyDietRecommendations) ? value.data.dailyDietRecommendations as BackupDataV15['dailyDietRecommendations'] : [], homeAiCards: Array.isArray(value.data.homeAiCards) ? value.data.homeAiCards as BackupDataV15['homeAiCards'] : [], homeAiCardCaches: Array.isArray(value.data.homeAiCardCaches) ? value.data.homeAiCardCaches as BackupDataV15['homeAiCardCaches'] : [], sleepEntries: Array.isArray(value.data.sleepEntries) ? value.data.sleepEntries as BackupDataV15['sleepEntries'] : [], tasks: Array.isArray(value.data.tasks) ? value.data.tasks as BackupDataV15['tasks'] : [] } }
    : value.version === 14
    ? { ...rawDocument, version: 14, data: { ...normalizedData, explorationTracks: value.data.explorationTracks as BackupDataV3['explorationTracks'], dailyNotes: Array.isArray(value.data.dailyNotes) ? value.data.dailyNotes as BackupDataV14['dailyNotes'] : [], dailyNoteEntries: Array.isArray(value.data.dailyNoteEntries) ? value.data.dailyNoteEntries as BackupDataV14['dailyNoteEntries'] : [], moodEntries: Array.isArray(value.data.moodEntries) ? value.data.moodEntries as BackupDataV14['moodEntries'] : [], mealEntries: Array.isArray(value.data.mealEntries) ? value.data.mealEntries as BackupDataV14['mealEntries'] : [], dailySummaries: Array.isArray(value.data.dailySummaries) ? value.data.dailySummaries as BackupDataV14['dailySummaries'] : [], dailyDietRecommendations: Array.isArray(value.data.dailyDietRecommendations) ? value.data.dailyDietRecommendations as BackupDataV14['dailyDietRecommendations'] : [], homeAiCards: Array.isArray(value.data.homeAiCards) ? value.data.homeAiCards as BackupDataV14['homeAiCards'] : [], homeAiCardCaches: Array.isArray(value.data.homeAiCardCaches) ? value.data.homeAiCardCaches as BackupDataV14['homeAiCardCaches'] : [], sleepEntries: Array.isArray(value.data.sleepEntries) ? value.data.sleepEntries as BackupDataV14['sleepEntries'] : [], tasks: Array.isArray(value.data.tasks) ? value.data.tasks as BackupDataV14['tasks'] : [] } }
    : value.version === 13
    ? { ...rawDocument, version: 13, data: { ...normalizedData, explorationTracks: value.data.explorationTracks as BackupDataV3['explorationTracks'], dailyNotes: Array.isArray(value.data.dailyNotes) ? value.data.dailyNotes as BackupDataV13['dailyNotes'] : [], dailyNoteEntries: Array.isArray(value.data.dailyNoteEntries) ? value.data.dailyNoteEntries as BackupDataV13['dailyNoteEntries'] : [], moodEntries: Array.isArray(value.data.moodEntries) ? value.data.moodEntries as BackupDataV13['moodEntries'] : [], mealEntries: Array.isArray(value.data.mealEntries) ? value.data.mealEntries as BackupDataV13['mealEntries'] : [], dailySummaries: Array.isArray(value.data.dailySummaries) ? value.data.dailySummaries as BackupDataV13['dailySummaries'] : [], dailyDietRecommendations: Array.isArray(value.data.dailyDietRecommendations) ? value.data.dailyDietRecommendations as BackupDataV13['dailyDietRecommendations'] : [], homeAiCards: Array.isArray(value.data.homeAiCards) ? value.data.homeAiCards as BackupDataV13['homeAiCards'] : [], homeAiCardCaches: Array.isArray(value.data.homeAiCardCaches) ? value.data.homeAiCardCaches as BackupDataV13['homeAiCardCaches'] : [], sleepEntries: Array.isArray(value.data.sleepEntries) ? value.data.sleepEntries as BackupDataV13['sleepEntries'] : [] } }
    : value.version === 12
    ? { ...rawDocument, version: 12, data: { ...normalizedData, explorationTracks: value.data.explorationTracks as BackupDataV3['explorationTracks'], dailyNotes: Array.isArray(value.data.dailyNotes) ? value.data.dailyNotes as BackupDataV12['dailyNotes'] : [], dailyNoteEntries: Array.isArray(value.data.dailyNoteEntries) ? value.data.dailyNoteEntries as BackupDataV12['dailyNoteEntries'] : [], moodEntries: Array.isArray(value.data.moodEntries) ? value.data.moodEntries as BackupDataV12['moodEntries'] : [], mealEntries: Array.isArray(value.data.mealEntries) ? value.data.mealEntries as BackupDataV12['mealEntries'] : [], dailySummaries: Array.isArray(value.data.dailySummaries) ? value.data.dailySummaries as BackupDataV12['dailySummaries'] : [], dailyDietRecommendations: Array.isArray(value.data.dailyDietRecommendations) ? value.data.dailyDietRecommendations as BackupDataV12['dailyDietRecommendations'] : [], homeAiCards: Array.isArray(value.data.homeAiCards) ? value.data.homeAiCards as BackupDataV12['homeAiCards'] : [], homeAiCardCaches: Array.isArray(value.data.homeAiCardCaches) ? value.data.homeAiCardCaches as BackupDataV12['homeAiCardCaches'] : [], sleepEntries: Array.isArray(value.data.sleepEntries) ? value.data.sleepEntries as BackupDataV12['sleepEntries'] : [] } }
    : value.version === 11
    ? { ...rawDocument, version: 11, data: { ...normalizedData, explorationTracks: value.data.explorationTracks as BackupDataV3['explorationTracks'], dailyNotes: Array.isArray(value.data.dailyNotes) ? value.data.dailyNotes as BackupDataV11['dailyNotes'] : [], dailyNoteEntries: Array.isArray(value.data.dailyNoteEntries) ? value.data.dailyNoteEntries as BackupDataV11['dailyNoteEntries'] : [], moodEntries: Array.isArray(value.data.moodEntries) ? value.data.moodEntries as BackupDataV11['moodEntries'] : [], mealEntries: Array.isArray(value.data.mealEntries) ? value.data.mealEntries as BackupDataV11['mealEntries'] : [], dailySummaries: Array.isArray(value.data.dailySummaries) ? value.data.dailySummaries as BackupDataV11['dailySummaries'] : [], dailyDietRecommendations: Array.isArray(value.data.dailyDietRecommendations) ? value.data.dailyDietRecommendations as BackupDataV11['dailyDietRecommendations'] : [], homeAiCards: Array.isArray(value.data.homeAiCards) ? value.data.homeAiCards as BackupDataV11['homeAiCards'] : [], homeAiCardCaches: Array.isArray(value.data.homeAiCardCaches) ? value.data.homeAiCardCaches as BackupDataV11['homeAiCardCaches'] : [] } }
    : value.version === 10
    ? { ...rawDocument, version: 10, data: { ...normalizedData, explorationTracks: value.data.explorationTracks as BackupDataV3['explorationTracks'], dailyNotes: Array.isArray(value.data.dailyNotes) ? value.data.dailyNotes as BackupDataV10['dailyNotes'] : [], moodEntries: Array.isArray(value.data.moodEntries) ? value.data.moodEntries as BackupDataV10['moodEntries'] : [], mealEntries: Array.isArray(value.data.mealEntries) ? value.data.mealEntries as BackupDataV10['mealEntries'] : [], dailySummaries: Array.isArray(value.data.dailySummaries) ? value.data.dailySummaries as BackupDataV10['dailySummaries'] : [], dailyDietRecommendations: Array.isArray(value.data.dailyDietRecommendations) ? value.data.dailyDietRecommendations as BackupDataV10['dailyDietRecommendations'] : [], homeAiCards: Array.isArray(value.data.homeAiCards) ? value.data.homeAiCards as BackupDataV10['homeAiCards'] : [], homeAiCardCaches: Array.isArray(value.data.homeAiCardCaches) ? value.data.homeAiCardCaches as BackupDataV10['homeAiCardCaches'] : [] } }
    : value.version === 9
    ? { ...rawDocument, version: 9, data: { ...normalizedData, explorationTracks: value.data.explorationTracks as BackupDataV3['explorationTracks'], dailyNotes: Array.isArray(value.data.dailyNotes) ? value.data.dailyNotes as BackupDataV9['dailyNotes'] : [], moodEntries: Array.isArray(value.data.moodEntries) ? value.data.moodEntries as BackupDataV9['moodEntries'] : [], mealEntries: Array.isArray(value.data.mealEntries) ? value.data.mealEntries as BackupDataV9['mealEntries'] : [], dailySummaries: Array.isArray(value.data.dailySummaries) ? value.data.dailySummaries as BackupDataV9['dailySummaries'] : [], dailyDietRecommendations: Array.isArray(value.data.dailyDietRecommendations) ? value.data.dailyDietRecommendations as BackupDataV9['dailyDietRecommendations'] : [] } }
    : value.version === 8
    ? { ...rawDocument, version: 8, data: { ...normalizedData, explorationTracks: value.data.explorationTracks as BackupDataV3['explorationTracks'], dailyNotes: Array.isArray(value.data.dailyNotes) ? value.data.dailyNotes as BackupDataV8['dailyNotes'] : [], moodEntries: Array.isArray(value.data.moodEntries) ? value.data.moodEntries as BackupDataV8['moodEntries'] : [], mealEntries: Array.isArray(value.data.mealEntries) ? value.data.mealEntries as BackupDataV8['mealEntries'] : [], dailySummaries: Array.isArray(value.data.dailySummaries) ? value.data.dailySummaries as BackupDataV8['dailySummaries'] : [] } }
    : value.version === 7
    ? { ...rawDocument, version: 7, data: { ...normalizedData, explorationTracks: value.data.explorationTracks as BackupDataV3['explorationTracks'], dailyNotes: Array.isArray(value.data.dailyNotes) ? value.data.dailyNotes as BackupDataV7['dailyNotes'] : [], moodEntries: Array.isArray(value.data.moodEntries) ? value.data.moodEntries as BackupDataV7['moodEntries'] : [], mealEntries: Array.isArray(value.data.mealEntries) ? value.data.mealEntries as BackupDataV7['mealEntries'] : [] } }
    : value.version === 6
    ? { ...rawDocument, version: 6, data: { ...normalizedData, explorationTracks: value.data.explorationTracks as BackupDataV3['explorationTracks'], dailyNotes: Array.isArray(value.data.dailyNotes) ? value.data.dailyNotes as BackupDataV6['dailyNotes'] : [], moodEntries: Array.isArray(value.data.moodEntries) ? value.data.moodEntries as BackupDataV6['moodEntries'] : [] } }
    : value.version === 5
    ? { ...rawDocument, version: 5, data: { ...normalizedData, explorationTracks: value.data.explorationTracks as BackupDataV3['explorationTracks'], dailyNotes: Array.isArray(value.data.dailyNotes) ? value.data.dailyNotes as BackupDataV5['dailyNotes'] : [] } }
    : value.version === 4
    ? { ...rawDocument, version: 4, data: { ...normalizedData, explorationTracks: value.data.explorationTracks as BackupDataV3['explorationTracks'], dailyNotes: Array.isArray(value.data.dailyNotes) ? (value.data.dailyNotes as BackupDataV4['dailyNotes']).map(note => ({ ...note, aiConversationId: undefined })) : [] } }
    : value.version === 3
    ? { ...rawDocument, version: 3, data: { ...normalizedData, explorationTracks: value.data.explorationTracks as BackupDataV3['explorationTracks'] } }
    : {
      ...rawDocument,
      version: 2,
      data: { ...normalizedData, items: normalizedData.items.map(({ explorationTrackId: _trackId, ...item }) => item) },
    }
  const { items, reviews, methods, methodEvidence, itemLinks, methodTombstones } = document.data
  requireUniqueIds(items, '事项')
  requireUniqueIds(reviews, '复盘')
  requireUniqueIds(methods, '方法')
  requireUniqueIds(methodEvidence, '方法证据')
  requireUniqueIds(methodVersions, '方法版本')
  requireUniqueIds(methodApplications, '方法应用')
  requireUniqueIds(itemStatusEvents, '状态事件')
  requireUniqueIds(itemLinks, '想法来源关系')
  const tombstoneIds = new Set(methodTombstones.map((entry) => entry.methodId))
  if (methodTombstones.some((entry) => !entry.methodId || !entry.title || !entry.permanentlyDeletedAt || !Array.isArray(entry.versions) || entry.versions.some(({ version }) => !Number.isInteger(version)))) {
    throw invalidBackup('方法墓碑存在无效记录')
  }

  const itemIds = new Set(items.map((item) => item.id))
  const reviewIds = new Set(reviews.map((review) => review.id))
  const methodIds = new Set(methods.map((method) => method.id))
  if ([...methodIds].some((methodId) => tombstoneIds.has(methodId))) throw invalidBackup('方法与墓碑不能同时存在')
  if (items.some((item) => !item.title || !itemStatuses.includes(item.status) || (item.startAction !== undefined && typeof item.startAction !== 'string'))) {
    throw invalidBackup('事项中存在空标题、非法状态或无效启动动作')
  }
  if (reviews.some((review) => !itemIds.has(review.itemId))) throw invalidBackup('复盘引用了不存在的事项')
  if (methodEvidence.some((entry) => !(methodIds.has(entry.methodId) || tombstoneIds.has(entry.methodId)) || !reviewIds.has(entry.reviewId))) {
    throw invalidBackup('方法证据引用了不存在的方法或复盘')
  }
  if (methodVersions.some((entry) => !methodIds.has(entry.methodId) || (entry.sourceReviewId && !reviewIds.has(entry.sourceReviewId)))) {
    throw invalidBackup('方法版本引用了不存在的方法或复盘')
  }
  if (methodApplications.some((entry) => !(methodIds.has(entry.methodId) || tombstoneIds.has(entry.methodId)) || !itemIds.has(entry.itemId))) {
    throw invalidBackup('方法应用引用了不存在的方法或事项')
  }
  if (new Set(methodApplications.map((entry) => entry.itemId)).size !== methodApplications.length) {
    throw invalidBackup('同一事项不能关联多个方法应用')
  }
  if (methodApplications.some((entry) => !(
    methodIds.has(entry.methodId)
      ? methodVersions.some((version) => version.methodId === entry.methodId && version.version === entry.methodVersion)
      : methodTombstones.find((tombstone) => tombstone.methodId === entry.methodId)?.versions.some((version) => version.version === entry.methodVersion)
  ))) {
    throw invalidBackup('方法应用引用了不存在的方法版本')
  }
  if (itemStatusEvents.some((event) => !itemIds.has(event.itemId) || !itemStatuses.includes(event.toStatus) || (event.fromStatus && !itemStatuses.includes(event.fromStatus)))) {
    throw invalidBackup('状态事件引用了不存在的事项或非法状态')
  }
  if (itemLinks.some((link) => !reviewIds.has(link.sourceReviewId) || !itemIds.has(link.targetItemId) || link.type !== 'derived_from_review')) {
    throw invalidBackup('想法来源关系存在无效引用')
  }
  if (document.version === 3 || document.version === 4 || document.version === 5 || document.version === 6 || document.version === 7 || document.version === 8) validateV3Data(document.data)
  if ((document.version === 4 || document.version === 5) && document.data.dailyNotes.some(note => !note.id || !/^\d{4}-\d{2}-\d{2}$/.test(note.entryDate) || typeof note.content !== 'string' || !isTimestamp(note.createdAt) || !isTimestamp(note.updatedAt) || (note.aiConversationId !== undefined && !note.aiConversationId))) throw invalidBackup('日记存在无效记录')
  if ((document.version === 6 || document.version === 7) && document.data.moodEntries.some(entry => !entry.id || typeof entry.content !== 'string' || typeof entry.entryDate !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(entry.entryDate) || typeof entry.moodLevel !== 'number' || entry.moodLevel < 1 || entry.moodLevel > 5 || !isTimestamp(entry.createdAt) || !isTimestamp(entry.updatedAt))) throw invalidBackup('情绪记录存在无效记录')
  if ((document.version === 7 || document.version === 15) && document.data.mealEntries.some(entry => !entry.id || !(entry.mealType === 'breakfast' || entry.mealType === 'lunch' || entry.mealType === 'dinner') || typeof entry.entryDate !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(entry.entryDate) || typeof entry.content !== 'string' || !isTimestamp(entry.createdAt) || !isTimestamp(entry.updatedAt))) throw invalidBackup('三餐记录存在无效记录')
  if (document.version === 8 && document.data.dailySummaries.some(entry => !entry.id || typeof entry.entryDate !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(entry.entryDate) || typeof entry.content !== 'string' || !isTimestamp(entry.createdAt) || !isTimestamp(entry.updatedAt))) throw invalidBackup('状态小结存在无效记录')
  if (document.version === 10 || document.version === 11 || document.version === 12) {
    const cards = document.data.homeAiCards
    const caches = document.data.homeAiCardCaches
    if (!Array.isArray(cards) || !Array.isArray(caches)) throw invalidBackup('备份缺少首页自定义AI卡片数据')
    const cardIds = new Set<string>()
    for (const card of cards) {
      if (!isRecord(card) || typeof card.id !== 'string' || !card.id.trim() || cardIds.has(card.id)) throw invalidBackup('首页自定义AI卡片存在空 ID 或重复 ID')
      cardIds.add(card.id)
      if (typeof card.cardTitle !== 'string' || !card.cardTitle.trim() || typeof card.aiPrompt !== 'string' || !card.aiPrompt.trim()) throw invalidBackup('首页自定义AI卡片存在无效标题或提示词')
      if (!homeAiCardSizes.includes(card.cardSize) || !homeAiCardThemes.includes(card.cardTheme) || !homeAiCardRefreshModes.includes(card.refreshMode)) throw invalidBackup('首页自定义AI卡片存在非法枚举值')
      if (typeof card.sortIndex !== 'number' || !Number.isInteger(card.sortIndex) || typeof card.isHidden !== 'boolean') throw invalidBackup('首页自定义AI卡片存在无效排序或隐藏字段')
      if (!isTimestamp(card.createdAt) || !isTimestamp(card.updatedAt)) throw invalidBackup('首页自定义AI卡片存在无效时间')
    }
    const cacheKeys = new Set<string>()
    for (const cache of caches) {
      if (!isRecord(cache) || typeof cache.id !== 'string' || !cache.id.trim() || typeof cache.cardId !== 'string' || !cardIds.has(cache.cardId)) throw invalidBackup('首页自定义AI卡片缓存引用无效')
      if (typeof cache.cacheDate !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(cache.cacheDate) || typeof cache.aiOutput !== 'string') throw invalidBackup('首页自定义AI卡片缓存存在无效记录')
      if (!isTimestamp(cache.createdAt) || !isTimestamp(cache.updatedAt)) throw invalidBackup('首页自定义AI卡片缓存存在无效时间')
      const key = `${cache.cardId}:${cache.cacheDate}`
      if (cacheKeys.has(key)) throw invalidBackup('首页自定义AI卡片存在重复缓存')
      cacheKeys.add(key)
    }
  }
  if (document.version === 11 || document.version === 12) {
    const noteIds = new Set(document.data.dailyNotes.map(note => note.id))
    // Schema 34 导出的 V11 带 slotIndex，Schema 35 之后不再有该字段：
    // 存在就校验值域，缺省视为新格式，两种都能恢复。
    if (document.data.dailyNoteEntries.some(entry =>
      !entry.id || typeof entry.dailyNoteId !== 'string' || !entry.dailyNoteId || !noteIds.has(entry.dailyNoteId) ||
      typeof entry.entryDate !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(entry.entryDate) ||
      !hasValidLegacySlotIndex(entry) ||
      typeof entry.recordedAt !== 'string' || !isTimestamp(entry.recordedAt) ||
      (entry.timePrecision !== 'minute' && entry.timePrecision !== 'day') ||
      typeof entry.content !== 'string' || !isTimestamp(entry.createdAt) || !isTimestamp(entry.updatedAt)
    )) throw invalidBackup('手记条目存在无效记录或引用了不存在的手记')
  }
  if (document.version === 12) {
    const sleepEntries = document.data.sleepEntries
    if (!Array.isArray(sleepEntries)) throw invalidBackup('备份缺少睡眠记录数据')
    const sleepDates = new Set<string>()
    for (const entry of sleepEntries) {
      if (!entry.id || typeof entry.sleepDate !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(entry.sleepDate)) throw invalidBackup('睡眠记录存在无效日期或 ID')
      if (sleepDates.has(entry.sleepDate)) throw invalidBackup('睡眠记录存在重复日期')
      sleepDates.add(entry.sleepDate)
      if (typeof entry.bedAt !== 'string' || !isTimestamp(entry.bedAt)) throw invalidBackup('睡眠记录存在无效入睡时间')
      if (entry.wakeAt !== undefined) {
        if (typeof entry.wakeAt !== 'string' || !isTimestamp(entry.wakeAt) || Date.parse(entry.wakeAt) <= Date.parse(entry.bedAt)) {
          throw invalidBackup('睡眠记录存在无效起床时间')
        }
      }
      if (entry.note !== undefined && (typeof entry.note !== 'string' || entry.note.length > 200)) throw invalidBackup('睡眠记录备注无效')
      if (!isTimestamp(entry.createdAt) || !isTimestamp(entry.updatedAt)) throw invalidBackup('睡眠记录存在无效时间')
    }
  }
  if (document.version === 13 || document.version === 14 || document.version === 15) {
    const sleepEntries = document.data.sleepEntries
    if (!Array.isArray(sleepEntries)) throw invalidBackup('备份缺少睡眠记录数据')
    const byDate = new Map<string, SleepEntry>()
    for (const entry of sleepEntries) {
      if (!entry.id || typeof entry.sleepDate !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(entry.sleepDate)) throw invalidBackup('睡眠记录存在无效日期或 ID')
      if (byDate.has(entry.sleepDate)) throw invalidBackup('睡眠记录存在重复日期')
      if (!entry.wakeAt && !entry.bedAt) throw invalidBackup('睡眠记录至少要有起床或入睡时间')
      if (entry.wakeAt !== undefined) {
        if (typeof entry.wakeAt !== 'string' || !isTimestamp(entry.wakeAt) || !isValidSleepWake(entry.sleepDate, entry.wakeAt)) {
          throw invalidBackup('睡眠记录存在无效起床时间')
        }
      }
      if (entry.bedAt !== undefined) {
        if (typeof entry.bedAt !== 'string' || !isTimestamp(entry.bedAt) || !isValidSleepBed(entry.sleepDate, entry.bedAt, entry.wakeAt)) {
          throw invalidBackup('睡眠记录存在无效入睡时间')
        }
      }
      if (entry.note !== undefined && (typeof entry.note !== 'string' || entry.note.length > 200)) throw invalidBackup('睡眠记录备注无效')
      if (!isTimestamp(entry.createdAt) || !isTimestamp(entry.updatedAt)) throw invalidBackup('睡眠记录存在无效时间')
      byDate.set(entry.sleepDate, entry)
    }
    // 跨天顺序链：bed(D) <= wake(D+1)，相等表示 0 小时。
    for (const entry of sleepEntries) {
      if (!entry.bedAt) continue
      const following = byDate.get(addDays(entry.sleepDate, 1))
      if (!following?.wakeAt) continue
      if (Date.parse(entry.bedAt) > Date.parse(following.wakeAt)) {
        throw invalidBackup('睡眠记录存在起床早于前晚入睡的组合')
      }
      if (Date.parse(following.wakeAt) - Date.parse(entry.bedAt) > 18 * 60 * 60 * 1000) {
        throw invalidBackup('睡眠记录存在超过 18 小时的跨度')
      }
    }
  }
  if (document.version === 14 || document.version === 15 || document.version === 16 || document.version === 17 || document.version === 18 || document.version === 19) {
    const tasks = document.data.tasks
    if (!Array.isArray(value.data.tasks)) throw invalidBackup('备份缺少任务数据')
    const taskIds = new Set<string>()
    for (const task of tasks) {
      if (!isRecord(task) || typeof task.id !== 'string' || !task.id.trim() || taskIds.has(task.id) || typeof task.title !== 'string' || !task.title.trim() || task.title.length > 120) throw invalidBackup('任务存在无效标题、重复或无效 ID')
      taskIds.add(task.id)
      if (task.status !== 'active' && task.status !== 'pool' && task.status !== 'completed') throw invalidBackup('任务存在无效状态')
      if (!isTimestamp(task.createdAt) || !isTimestamp(task.updatedAt)) throw invalidBackup('任务存在无效时间')
      if (task.parentTaskId !== undefined && (typeof task.parentTaskId !== 'string' || !task.parentTaskId.trim())) throw invalidBackup('任务承接关系无效')
      if (task.isUrgent !== undefined && typeof task.isUrgent !== 'boolean') throw invalidBackup('任务紧急标记无效')
      if (task.isImportant !== undefined && typeof task.isImportant !== 'boolean') throw invalidBackup('任务重要标记无效')
      if (task.detail !== undefined && (typeof task.detail !== 'string' || task.detail.length > 2000)) throw invalidBackup('任务详情无效')
      if (task.scope !== undefined && task.scope !== 'work' && task.scope !== 'life') throw invalidBackup('任务工作/生活分类无效')
      if (task.detailLineStamps !== undefined && (!Array.isArray(task.detailLineStamps) || task.detailLineStamps.some((stamp: unknown) => typeof stamp !== 'string' || Number.isNaN(Date.parse(stamp))))) throw invalidBackup('任务详情行时间无效')
      if (task.status === 'completed') {
        if (!isTimestamp(task.completedAt)) throw invalidBackup('已完成任务缺少完成时间')
      } else if (task.completedAt !== undefined) {
        throw invalidBackup('未完成任务不应带完成时间')
      }
    }
  }
  if (document.version === 5) {
    const conversationIds = new Set((document.data.aiConversations ?? []).map(entry => entry.conversation.id))
    document.data.dailyNotes = document.data.dailyNotes.map(note => note.aiConversationId && !conversationIds.has(note.aiConversationId) ? { ...note, aiConversationId: undefined } : note)
  }
  // V12 的跨天睡眠记录在全部旧校验通过后再拆分，避免「只有起床」的行被旧规则误判。
  let normalized: BackupDocument = document
  if (normalized.version === 12) {
    normalized = {
      ...normalized,
      version: 13,
      data: { ...normalized.data, sleepEntries: convertV12SleepEntries(normalized.data.sleepEntries) },
    } as BackupDocument
  }
  // V13 没有任务数据，恢复时补空数组，统一升到 V14。
  if (normalized.version === 13) {
    normalized = {
      ...normalized,
      version: 14,
      data: { ...normalized.data, tasks: [] },
    } as BackupDocument
  }
  // V15 去掉了三餐饱腹度：旧备份里的该字段在升级时丢弃，不再回写。
  if (normalized.version === 14) {
    normalized = {
      ...normalized,
      version: 15,
      data: {
        ...normalized.data,
        mealEntries: normalized.data.mealEntries.map((entry) => {
          const { feeling: _feeling, ...rest } = entry as typeof entry & { feeling?: number }
          return rest as typeof entry
        }),
      },
    } as BackupDocument
  }
  // V16 只给任务加了可选的承接关系，旧备份升级时留空即可。
  if (normalized.version === 15) {
    normalized = {
      ...normalized,
      version: 16,
      data: { ...normalized.data },
    } as BackupDocument
  }
  // V17 给任务补四象限与详情：旧任务默认「重要不紧急」，详情留空。
  if (normalized.version === 16) {
    normalized = {
      ...normalized,
      version: 17,
      data: {
        ...normalized.data,
        tasks: normalized.data.tasks.map((task) => ({
          ...task,
          isUrgent: task.isUrgent ?? false,
          isImportant: task.isImportant ?? true,
        })),
      },
    } as BackupDocument
  }
  // V18 给任务补工作/生活分类，旧任务默认归到工作。
  if (normalized.version === 17) {
    normalized = {
      ...normalized,
      version: 18,
      data: {
        ...normalized.data,
        tasks: normalized.data.tasks.map((task) => ({ ...task, scope: task.scope === 'life' ? 'life' : 'work' })),
      },
    } as BackupDocument
  }
  // V19 只给任务详情加了可选的逐行时间，旧数据升级时留空即可。
  if (normalized.version === 18) {
    normalized = {
      ...normalized,
      version: 19,
      data: { ...normalized.data },
    } as BackupDocument
  }
  return normalized
}

export class BackupApplicationService {
  constructor(private readonly repository: BackupRepository, private readonly aiConversations?: AiConversationBackupStore, private readonly aiPreferences?: AiPreferenceBackupStore, private readonly dailyNotes?: DailyNoteBackupStore, private readonly moodEntries?: MoodEntryBackupStore, private readonly mealEntries?: MealEntryBackupStore, private readonly dailySummaries?: DailySummaryBackupStore, private readonly dailyDietRecommendations?: DailyDietRecommendationBackupStore, private readonly homeAiCards?: HomeAiCardBackupStore, private readonly sleepEntries?: SleepBackupStore, private readonly tasks?: TaskBackupStore) {}

  async createBackup(): Promise<BackupDocument> {
    const data = await this.repository.exportData()
    if (this.aiConversations) data.aiConversations = await this.aiConversations.exportBackup()
    if (this.aiPreferences) data.aiPreferences = await this.aiPreferences.exportBackup()
    if (this.dailyNotes && 'explorationTracks' in data) {
      ;(data as BackupDataV5).dailyNotes = await this.dailyNotes.exportBackup()
      // V11：正文改由条目承载；dailyNotes 仍保留合成文本，方便旧版本读取该备份。
      ;(data as BackupDataV11).dailyNoteEntries = await this.dailyNotes.exportEntryBackup()
    }
    if (this.moodEntries && 'explorationTracks' in data) (data as BackupDataV6).moodEntries = await this.moodEntries.exportBackup()
    if (this.mealEntries && 'explorationTracks' in data) (data as BackupDataV7).mealEntries = await this.mealEntries.exportBackup()
    if (this.dailySummaries && 'explorationTracks' in data) (data as BackupDataV8).dailySummaries = await this.dailySummaries.exportBackup()
    if (this.dailyDietRecommendations && 'explorationTracks' in data) (data as BackupDataV9).dailyDietRecommendations = await this.dailyDietRecommendations.exportBackup()
    if (this.homeAiCards && 'explorationTracks' in data) {
      const homeAiCardData = await this.homeAiCards.exportBackup()
      ;(data as BackupDataV10).homeAiCards = homeAiCardData.cards
      ;(data as BackupDataV10).homeAiCardCaches = homeAiCardData.caches
    }
    if (this.sleepEntries && 'explorationTracks' in data) (data as BackupDataV13).sleepEntries = await this.sleepEntries.exportBackup()
    if (this.tasks && 'explorationTracks' in data) (data as BackupDataV14).tasks = await this.tasks.exportBackup()
    return {
      format: 'knowledge-base-backup',
      version: 'tasks' in data ? 19 : 'sleepEntries' in data ? 13 : 'dailyNoteEntries' in data ? 11 : 'homeAiCards' in data ? 10 : 'dailyDietRecommendations' in data ? 9 : 'dailySummaries' in data ? 8 : 'mealEntries' in data ? 7 : 'moodEntries' in data ? 6 : 'dailyNotes' in data ? 5 : 'explorationTracks' in data ? 3 : 2,
      exportedAt: new Date().toISOString(),
      appVersion: '0.1.0',
      data,
    } as BackupDocument
  }

  parseAndValidate(input: string): BackupDocument {
    return parseAndValidateBackup(input)
  }

  async restoreBackup(document: BackupDocument): Promise<void> {
    const data = { ...document.data, methodTombstones: document.data.methodTombstones ?? [] }
    await this.repository.replaceData(data)
    if (this.aiConversations && data.aiConversations) await this.aiConversations.replaceBackup(data.aiConversations)
    if (this.aiPreferences && data.aiPreferences) await this.aiPreferences.replaceBackup(data.aiPreferences)
    // 按「备份里实际有什么」恢复，不再按版本白名单：旧写法对 V8+ 传入 [] 会清空
    // dailyNotes / moodEntries / mealEntries 等已存在的表（既有数据丢失缺陷）。
    if (this.dailyNotes) {
      await this.dailyNotes.replaceBackup('dailyNotes' in document.data && Array.isArray(document.data.dailyNotes) ? document.data.dailyNotes : [])
      if ('dailyNoteEntries' in document.data && Array.isArray(document.data.dailyNoteEntries)) await this.dailyNotes.replaceEntryBackup(document.data.dailyNoteEntries)
      else await this.dailyNotes.materializeLegacyContent()
    }
    if (this.moodEntries) await this.moodEntries.replaceBackup('moodEntries' in document.data && Array.isArray(document.data.moodEntries) ? document.data.moodEntries : [])
    if (this.mealEntries) await this.mealEntries.replaceBackup('mealEntries' in document.data && Array.isArray(document.data.mealEntries) ? document.data.mealEntries : [])
    if (this.dailySummaries) await this.dailySummaries.replaceBackup('dailySummaries' in document.data && Array.isArray(document.data.dailySummaries) ? document.data.dailySummaries : [])
    if (this.dailyDietRecommendations) await this.dailyDietRecommendations.replaceBackup('dailyDietRecommendations' in document.data && Array.isArray(document.data.dailyDietRecommendations) ? document.data.dailyDietRecommendations : [])
    if (this.homeAiCards) await this.homeAiCards.replaceBackup('homeAiCards' in document.data && Array.isArray(document.data.homeAiCards) && Array.isArray(document.data.homeAiCardCaches)
      ? { cards: document.data.homeAiCards, caches: document.data.homeAiCardCaches }
      : { cards: [], caches: [] })
    if (this.sleepEntries) await this.sleepEntries.replaceBackup('sleepEntries' in document.data && Array.isArray(document.data.sleepEntries) ? document.data.sleepEntries : [])
    if (this.tasks) await this.tasks.replaceBackup('tasks' in document.data && Array.isArray(document.data.tasks) ? document.data.tasks : [])
  }

  async restoreBackupSafely(document: BackupDocument, preserveCurrent: (backup: BackupDocument) => void | Promise<void>): Promise<void> {
    const safetyBackup = await this.createBackup()
    await preserveCurrent(safetyBackup)
    await this.restoreBackup(document)
  }
}
