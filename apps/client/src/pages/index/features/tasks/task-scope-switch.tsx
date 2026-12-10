import type { TaskScope } from '@knowledge-base/contracts'

const OPTIONS: Array<{ value: TaskScope; label: string }> = [
  { value: 'work', label: '工作' },
  { value: 'life', label: '生活' },
]

/** 工作 / 生活切换：滑块跟随，自绘（与组件库演示保持一致）。 */
export function TaskScopeSwitch({ value, onChange }: { value: TaskScope; onChange: (scope: TaskScope) => void }) {
  return <div className='tasks-mode-switch' role='group' aria-label='工作 / 生活'>
    <span className={`tasks-mode-thumb ${value === 'life' ? 'is-right' : ''}`} aria-hidden='true' />
    {OPTIONS.map(option => <button
      key={option.value}
      type='button'
      className={`tasks-mode-option${value === option.value ? ' is-active' : ''}`}
      aria-pressed={value === option.value}
      onClick={() => onChange(option.value)}
    >{option.label}</button>)}
  </div>
}
