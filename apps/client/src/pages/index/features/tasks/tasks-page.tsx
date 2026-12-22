import { useEffect, useRef, useState } from 'react'
import type { DragEvent as ReactDragEvent, MouseEvent as ReactMouseEvent } from 'react'
import type { Task, TaskQuadrant, TaskScope, TaskStatus } from '@knowledge-base/contracts'
import { taskQuadrant } from '@knowledge-base/contracts'
import { useTasks } from './use-tasks'
import { TaskInlineCreate } from './task-inline-create'
import { TaskDetailPanel } from './task-detail-panel'
import { TaskQuadrantGuide } from './task-quadrant-guide'
import { TaskScopeSwitch } from './task-scope-switch'
import { burstBubblesFrom } from './bubble-burst'
import './tasks-page.scss'

/** 四象限：顺序固定为「先做 → 计划 → 应付 → 有空再说」。 */
const TASK_QUADRANT_CELLS: Array<{ key: TaskQuadrant; label: string; hint: string; emoji: string; motto: string; urgent: boolean; important: boolean }> = [
  { key: 'urgent-important', label: '紧急且重要', hint: '先做', emoji: '🔥', motto: '危机象限 · 立即做', urgent: true, important: true },
  { key: 'important', label: '重要不紧急', hint: '计划', emoji: '🌱', motto: '规划象限 · 持续做', urgent: false, important: true },
  { key: 'urgent', label: '紧急不重要', hint: '尽快应付', emoji: '⏰', motto: '无益象限 · 快速做', urgent: true, important: false },
  { key: 'normal', label: '不紧急不重要', hint: '有空再说', emoji: '🍃', motto: '琐事象限 · 拒绝做', urgent: false, important: false },
]

const formatCompletedAt = (iso?: string): string => {
  if (!iso) return ''
  const date = new Date(iso)
  return `${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')} ${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`
}

interface DraggingTask {
  id: string
  status: TaskStatus
}

const SCOPE_KEY = 'marumaru.tasks-scope.v1'

export function TasksPage() {
  const tasks = useTasks()
  const [scope, setScope] = useState<TaskScope>(() => window.localStorage.getItem(SCOPE_KEY) === 'life' ? 'life' : 'work')
  const [guideOpen, setGuideOpen] = useState(false)
  useEffect(() => { window.localStorage.setItem(SCOPE_KEY, scope) }, [scope])
  const [completedOpen, setCompletedOpen] = useState(false)
  const [selectedId, setSelectedId] = useState<string>()
  const [addingQuadrant, setAddingQuadrant] = useState<TaskQuadrant>()
  const [addingTitle, setAddingTitle] = useState('')
  const [addingBusy, setAddingBusy] = useState(false)
  const [addingError, setAddingError] = useState('')
  // 草稿只存在内存里：Esc/点外面收起后保留，刷新页面就没了。
  const addingDraftsRef = useRef<Record<string, string>>({})
  const addInputRefs = useRef<Record<string, HTMLInputElement | null>>({})
  const [quadrantDrop, setQuadrantDrop] = useState<TaskQuadrant>()
  const suppressClickRef = useRef(0)
  const [poolPinned, setPoolPinned] = useState(false)
  const [dragging, setDragging] = useState<DraggingTask>()
  const dragRef = useRef<DraggingTask>()
  const movePendingRef = useRef(false)
  const [dropTarget, setDropTarget] = useState<'active' | 'pool'>()
  // 手动展开与拖动临时展开独立；离开模块时组件卸载，自动恢复收起。
  // 拖动任务时不再自动展开长期池：把任务拖到右侧把手即可移入。
  const poolOpen = poolPinned

  const finish = (id: string) => {
    if (tasks.busyId) return
    setSelectedId(current => current === id ? undefined : current)
    void tasks.complete(id)
  }

  // 打开输入框后聚焦一次；不要依赖 addingTitle，否则每敲一个字光标都会被重置。
  useEffect(() => {
    if (!addingQuadrant) return
    const input = addInputRefs.current[draftKeyOf(addingQuadrant)]
    if (!input) return
    input.focus()
    const end = input.value.length
    input.setSelectionRange(end, end)
  }, [addingQuadrant, scope])

  const activeTasks = tasks.active.filter(task => task.scope === scope)
  const poolTasks = tasks.pool.filter(task => task.scope === scope)
  const completedTasks = tasks.completed.filter(task => task.scope === scope)
  const selectedTask = [...tasks.active, ...tasks.pool, ...tasks.completed].find(task => task.id === selectedId)

  /** 拖拽刚结束的一次 click 是拖出来的，不该顺带展开详情。 */
  const rowClick = (event: ReactMouseEvent<HTMLDivElement>, task: Task) => {
    if (Date.now() < suppressClickRef.current) return
    if (event.target instanceof Element && event.target.closest('button, input, textarea')) return
    setSelectedId(current => current === task.id ? undefined : task.id)
  }


  /** 拖到另一格＝改它的四象限。 */
  const dropIntoQuadrant = async (key: TaskQuadrant) => {
    const current = dragRef.current
    endDrag()
    setQuadrantDrop(undefined)
    if (!current || tasks.busyId) return
    const cell = TASK_QUADRANT_CELLS.find(item => item.key === key)
    if (!cell) return
    // 从长期池拖进来：先领取成今日任务，再落到这一格。
    if (current.status === 'pool') {
      if (!(await tasks.claim(current.id))) return
      await tasks.update(current.id, { isUrgent: cell.urgent, isImportant: cell.important })
      return
    }
    if (current.status !== 'active') return
    await tasks.update(current.id, { isUrgent: cell.urgent, isImportant: cell.important })
  }

  const draftKeyOf = (quadrant: TaskQuadrant) => `${scope}:${quadrant}`

  const openQuadrantEditor = (quadrant: TaskQuadrant) => {
    if (addingQuadrant === quadrant) return
    if (addingQuadrant) addingDraftsRef.current[draftKeyOf(addingQuadrant)] = addingTitle
    setAddingQuadrant(quadrant)
    setAddingTitle(addingDraftsRef.current[draftKeyOf(quadrant)] ?? '')
    setAddingError('')
  }

  const closeQuadrantEditor = () => {
    if (!addingQuadrant) return
    addingDraftsRef.current[draftKeyOf(addingQuadrant)] = addingTitle
    setAddingQuadrant(undefined)
    setAddingTitle('')
    setAddingError('')
  }

  const submitQuadrantTask = async (key: TaskQuadrant) => {
    const cell = TASK_QUADRANT_CELLS.find(item => item.key === key)
    const title = addingTitle.trim()
    if (!cell || !title || addingBusy) return
    setAddingBusy(true)
    const ok = await tasks.create(title, 'active', undefined, { isUrgent: cell.urgent, isImportant: cell.important }, scope)
    setAddingBusy(false)
    if (ok) {
      delete addingDraftsRef.current[draftKeyOf(key)]
      setAddingTitle('')
      setAddingQuadrant(undefined)
      setAddingError('')
    } else {
      setAddingError('没有添加成功，请重试')
    }
  }

  const startDrag = (event: ReactDragEvent<HTMLDivElement>, task: Task) => {
    if (tasks.busyId || movePendingRef.current || (event.target instanceof Element && event.target.closest('button'))) {
      event.preventDefault()
      return
    }
    suppressClickRef.current = Date.now() + 400
    const current = { id: task.id, status: task.status }
    dragRef.current = current
    event.dataTransfer.effectAllowed = 'move'
    event.dataTransfer.setData('text/plain', task.id)
    setDragging(current)
  }

  const endDrag = () => {
    dragRef.current = undefined
    setDragging(undefined)
    setDropTarget(undefined)
  }

  const leaveTarget = (event: ReactDragEvent<HTMLElement>) => {
    if (event.relatedTarget instanceof Node && event.currentTarget.contains(event.relatedTarget)) return
    setDropTarget(undefined)
  }

  const dropInto = async (target: 'active' | 'pool') => {
    const current = dragRef.current
    // 先消费本次拖动，防止 drop / dragend 或冒泡造成重复写入。
    endDrag()
    if (!current || current.status === target || tasks.busyId || movePendingRef.current) return
    movePendingRef.current = true
    try {
      if (current.status === 'pool' && target === 'active') await tasks.claim(current.id)
      if (current.status === 'active' && target === 'pool') await tasks.abandon(current.id)
    } finally {
      movePendingRef.current = false
    }
  }

  const completedEntry = <button type='button' className='tasks-completed-entry' onClick={() => setCompletedOpen(true)}>
    已完成 <span>{completedTasks.length}</span>
  </button>

  const completedPanel = completedOpen && <div className='tasks-completed-backdrop' role='dialog' aria-modal='true' aria-label='已完成任务' onClick={() => setCompletedOpen(false)}>
    <div className='tasks-completed-panel' onClick={event => event.stopPropagation()}>
      <div className='tasks-completed-heading'>
        <div><span className='section-kicker'>归档</span><h2>已完成</h2></div>
        <button type='button' className='tasks-completed-close' aria-label='关闭' onClick={() => setCompletedOpen(false)}>✕</button>
      </div>
      {completedTasks.length === 0
        ? <p className='tasks-state'>还没有已完成的任务。</p>
        : <div className='tasks-completed-list'>
          {completedTasks.map((task: Task) => <div
            key={task.id}
            className={`tasks-completed-row`}
            role='button'
            tabIndex={0}
            title='查看详情'
            onClick={() => setSelectedId(task.id)}
            onKeyDown={event => { if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); setSelectedId(task.id) } }}
          >
            <button type='button' role='checkbox' aria-checked={true} aria-label={`取消完成：${task.title}`}
              className='tasks-check is-checked' disabled={Boolean(tasks.busyId)} onClick={(event) => { event.stopPropagation(); void tasks.restore(task.id) }}><span /></button>
            <span className='tasks-completed-title'>{task.title}</span>
            
            <span className='tasks-completed-time'>{formatCompletedAt(task.completedAt)}</span>
          </div>)}
        </div>}
    </div>
  </div>

  const activeRow = (task: Task) => <div
    key={task.id}
    className={`tasks-row ${dragging?.id === task.id ? 'is-dragging' : ''} ${selectedId === task.id ? 'is-selected' : ''}`}
    draggable
    onDragStart={event => startDrag(event, task)}
    onDragEnd={endDrag}
    onClick={event => rowClick(event, task)}
  >
    <button
      type='button'
      className='tasks-check'
      role='checkbox'
      aria-checked={false}
      aria-label={`完成：${task.title}`}
      disabled={tasks.busyId === task.id}
      onClick={event => {
        event.stopPropagation()
        const card = event.currentTarget.closest('.tasks-row')
        if (card instanceof HTMLElement && !tasks.busyId) {
          card.classList.add('is-bursting')
          burstBubblesFrom(card.getBoundingClientRect())
          window.setTimeout(() => card.classList.remove('is-bursting'), 400)
        }
        finish(task.id)
      }}
    ><span /></button>
    <span className='tasks-row-title'>{task.title}</span>
    <button
      type='button'
      className='tasks-row-action'
      disabled={tasks.busyId === task.id}
      onClick={() => void tasks.abandon(task.id)}
    >移入长期</button>
    <button
      type='button'
      className='tasks-row-delete'
      disabled={tasks.busyId === task.id}
      onClick={() => { setSelectedId(current => current === task.id ? undefined : current); void tasks.remove(task.id) }}
    >删除</button>
  </div>

  return <div className={`tasks-page ${poolOpen ? 'pool-open' : ''}`}>
    <header className='tasks-page-heading'>
      <span className='section-kicker'>任务</span>
      <p>把想做的事放进来，完成就勾掉；长期任务收在右侧抽屉里，拖动即可切换。</p>
    </header>

    <div className={`tasks-columns ${poolOpen ? 'is-pool-open' : 'is-pool-closed'}`}>
      <section
        className={`tasks-panel is-active ${dropTarget === 'active' ? 'is-drop-target' : ''}`}
        onDragOver={event => { if (dragging?.status === 'pool') { event.preventDefault(); setDropTarget('active') } }}
        onDragLeave={leaveTarget}
        onDrop={event => { event.preventDefault(); void dropInto('active') }}
      >
        <div className='tasks-mode-bar'>
          <TaskScopeSwitch value={scope} onChange={next => {
            if (addingQuadrant) addingDraftsRef.current[draftKeyOf(addingQuadrant)] = addingTitle
            setAddingQuadrant(undefined)
            setAddingTitle('')
            setAddingError('')
            setScope(next)
          }} />

          <button type='button' className='tasks-guide-button' aria-label='四象限说明' onClick={() => setGuideOpen(true)}>? 四象限怎么用</button>
        </div>
        {dragging?.status === 'pool' && <div className='tasks-drop-hint'>移入想做</div>}

        {tasks.loading ? <p className='tasks-state'>正在读取任务…</p>
          : <div className='tasks-quadrants'>
            {TASK_QUADRANT_CELLS.map(cell => {
              // 完成即归档，不再在象限里停留。
              const activeList = activeTasks.filter(task => taskQuadrant(task) === cell.key)
              const empty = activeList.length === 0
              return <div
                key={cell.key}
                className={`tasks-quadrant is-${cell.key} ${quadrantDrop === cell.key ? 'is-drop-target' : ''}`}
                onDragOver={event => { if (dragging) { event.preventDefault(); event.stopPropagation(); setQuadrantDrop(cell.key) } }}
                onDragLeave={event => { if (!event.currentTarget.contains(event.relatedTarget as Node)) setQuadrantDrop(undefined) }}
                onDrop={event => { event.preventDefault(); event.stopPropagation(); void dropIntoQuadrant(cell.key) }}
              >
                <div className='tasks-quadrant-head'>
                  <span className='tasks-quadrant-title'><span className='tasks-quadrant-emoji' aria-hidden='true'>{cell.emoji}</span>{cell.label}<span className='tasks-quadrant-hint'>{cell.hint}</span></span>
                  <div
                    className={`tasks-quadrant-compose ${addingQuadrant === cell.key ? 'is-open' : ''}`}
                    onBlur={event => { if (!event.currentTarget.contains(event.relatedTarget as Node)) closeQuadrantEditor() }}
                  >
                    <button
                      type='button'
                      className='tasks-quadrant-add'
                      aria-label={`在「${cell.label}」添加任务`}
                      aria-expanded={addingQuadrant === cell.key}
                      onClick={() => openQuadrantEditor(cell.key)}
                    ><span className='tasks-quadrant-add-icon' aria-hidden='true'>＋</span>新建任务</button>
                    <div className='tasks-quadrant-form'>
                      <input
                        ref={element => { addInputRefs.current[`${scope}:${cell.key}`] = element }}
                        className='tasks-quadrant-input'
                        value={addingQuadrant === cell.key ? addingTitle : ''}
                        maxLength={120}
                        placeholder='添加一条任务，回车确定'
                        aria-label={`新任务：${cell.label}`}
                        disabled={addingBusy}
                        onChange={event => { setAddingTitle(event.target.value); setAddingError('') }}
                        onKeyDown={event => {
                          if (event.key === 'Enter' && !event.nativeEvent.isComposing) { event.preventDefault(); void submitQuadrantTask(cell.key) }
                          if (event.key === 'Escape') { event.preventDefault(); closeQuadrantEditor() }
                        }}
                      />
                      <button
                        type='button'
                        className='tasks-quadrant-confirm'
                        aria-label='确定添加'
                        disabled={addingBusy || addingQuadrant !== cell.key || !addingTitle.trim()}
                        onClick={() => void submitQuadrantTask(cell.key)}
                      >{addingBusy && addingQuadrant === cell.key ? '…' : '✓'}</button>
                    </div>
                  </div>
                  <span className='tasks-quadrant-tools'>
                    <span className='tasks-count'>{activeList.length}</span>
                  </span>
                </div>
                {addingQuadrant === cell.key && addingError && <p className='tasks-quadrant-error'>{addingError}</p>}
                {empty
                  ? <div className='tasks-quadrant-empty'>
                    <span className='tasks-quadrant-empty-icon' aria-hidden='true'>{cell.emoji}</span>
                    <span>{cell.motto}</span>
                  </div>
                  : <div className='tasks-list is-chips'>{activeList.map(activeRow)}</div>}
              </div>
            })}
          </div>}

        {selectedTask && <TaskDetailPanel
          task={selectedTask}
          onClose={() => setSelectedId(undefined)}
          onSave={patch => tasks.update(selectedTask.id, patch)}
          onPreview={patch => tasks.patchLocal(selectedTask.id, patch)}
          canDelete={selectedTask.status !== 'completed'}
          onDelete={async () => { const ok = await tasks.remove(selectedTask.id); if (ok) setSelectedId(undefined) }}
        />}
      </section>
    </div>

    <button
      type='button'
      className={`tasks-pool-toggle ${poolOpen ? 'is-open' : ''}`}
      aria-label={poolOpen ? '收起任务池' : '展开任务池'}
      aria-expanded={poolOpen}
      title='任务池'
      onClick={() => setPoolPinned(open => !open)}
      onDragOver={event => { if (dragging?.status === 'active') { event.preventDefault(); setDropTarget('pool') } }}
      onDragLeave={() => setDropTarget(undefined)}
      onDrop={event => { event.preventDefault(); void dropInto('pool') }}
    >{poolOpen ? '›' : '‹'}</button>

    {dragging?.status === 'active' && !poolOpen && <div className='tasks-pool-drag-hint' role='status'>拖到这里移入长期</div>}

    <aside
      className={`tasks-panel is-pool tasks-pool-drawer ${poolOpen ? 'is-open' : ''} ${dropTarget === 'pool' ? 'is-drop-target' : ''}`}
      aria-hidden={!poolOpen}
      onDragOver={event => { if (dragging?.status === 'active') { event.preventDefault(); setDropTarget('pool') } }}
      onDragLeave={leaveTarget}
      onDrop={event => { event.preventDefault(); void dropInto('pool') }}
    >
      <div className='tasks-panel-heading'>
        <div><span className='section-kicker'>长期</span><h2>任务池</h2></div>
        <span className='tasks-count'>{poolTasks.length}</span>
      </div>
      {dragging?.status === 'active' && <div className='tasks-drop-hint'>移入长期任务</div>}
      <TaskInlineCreate bucket='pool' onCreate={(title, bucket) => tasks.create(title, bucket, undefined, undefined, scope)} />

      {tasks.loading ? <p className='tasks-state'>正在读取任务…</p>
        : poolTasks.length === 0 ? <div className='tasks-empty'>
          <p>任务池是空的。把不急着今天做的事先存到这里。</p>
        </div>
          : <div className='tasks-list'>
            {poolTasks.map(task => <div
              key={task.id}
              className={`tasks-row is-pool-row ${dragging?.id === task.id ? 'is-dragging' : ''}`}
              draggable
              onDragStart={event => startDrag(event, task)}
              onDragEnd={endDrag}
            >
              <span className='tasks-row-title'>{task.title}</span>
              <button
                type='button'
                className='tasks-row-delete'
                disabled={tasks.busyId === task.id}
                onClick={() => void tasks.remove(task.id)}
              >删除</button>
              <button
                type='button'
                className='tasks-claim'
                disabled={tasks.busyId === task.id}
                onClick={() => void tasks.claim(task.id)}
              >领取</button>
            </div>)}
          </div>}
    </aside>

    {tasks.error && <p className='tasks-error' role='status'>{tasks.error}</p>}
    {completedEntry}
    {completedPanel}
    {guideOpen && <TaskQuadrantGuide onClose={() => setGuideOpen(false)} />}

  </div>
}
