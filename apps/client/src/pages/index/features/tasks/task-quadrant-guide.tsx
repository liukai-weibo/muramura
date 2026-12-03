/** 四象限说明：点「?」弹层，用图文解释每一格的取舍。 */
export function TaskQuadrantGuide({ onClose }: { onClose: () => void }) {
  const cells = [
    { emoji: '🔥', title: '紧急且重要 · 危机象限', body: '马上做。截止就在眼前、又真的影响结果的事，先处理它；但长期停在这里说明一直在救火。' },
    { emoji: '🌱', title: '重要不紧急 · 规划象限', body: '安排时间做。成长、健康、复盘、搭建长期能力都在这里，最容易因为「不急」被无限推迟。' },
    { emoji: '⏰', title: '紧急不重要 · 无益象限', body: '快速做或交出去。别人的急事、临时打断、纯回执类的事，尽量压缩时间，别让它吞掉计划。' },
    { emoji: '🍃', title: '不紧急不重要 · 琐事象限', body: '拒绝做或留到有空。刷信息、整理收藏夹这类事不产生价值，放到最后，甚至不做也没关系。' },
  ]

  return <div className='task-guide-backdrop' role='dialog' aria-modal='true' aria-label='四象限说明' onClick={onClose}>
    <div className='task-guide-panel' onClick={event => event.stopPropagation()}>
      <header className='task-guide-head'>
        <div>
          <span className='section-kicker'>用法</span>
          <h2>四象限怎么用</h2>
        </div>
        <button type='button' className='task-detail-close' onClick={onClose}>关闭</button>
      </header>

      <div className='task-guide-grid' aria-hidden='true'>
        <div className='task-guide-cell is-urgent-important'><span>🔥</span><b>紧急且重要</b><small>立即做</small></div>
        <div className='task-guide-cell is-important'><span>🌱</span><b>重要不紧急</b><small>持续做</small></div>
        <div className='task-guide-cell is-urgent'><span>⏰</span><b>紧急不重要</b><small>快速做</small></div>
        <div className='task-guide-cell is-normal'><span>🍃</span><b>不紧急不重要</b><small>拒绝做</small></div>
      </div>

      <ul className='task-guide-list'>
        {cells.map(cell => <li key={cell.title}>
          <span className='task-guide-emoji' aria-hidden='true'>{cell.emoji}</span>
          <div><b>{cell.title}</b><p>{cell.body}</p></div>
        </li>)}
      </ul>

      <p className='task-guide-foot'>拖动任务卡到另一格即可改象限；工作与生活是两套独立看板，各自有四象限和任务池。</p>
    </div>
  </div>
}
