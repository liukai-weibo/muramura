/**
 * 任务完成时的气泡分解：从卡片区域炸开一圈柔粉气泡，纯 DOM + CSS 动画。
 * 只做视觉反馈，不参与业务；动画结束或 1.5 秒后自动清理节点。
 */
export function burstBubblesFrom(rect: DOMRect): void {
  if (typeof document === 'undefined' || typeof window === 'undefined') return
  const removeLater = (element: HTMLElement, listener: () => void) => {
    element.addEventListener('animationend', listener, { once: true })
    window.setTimeout(() => element.remove(), 1500)
  }

  const ring = document.createElement('span')
  ring.className = 'task-bubble-ring'
  const ringSize = Math.max(rect.width, rect.height) * 0.95
  ring.style.cssText = `left:${rect.left + rect.width / 2}px;top:${rect.top + rect.height / 2}px;width:${ringSize}px;height:${ringSize}px`
  document.body.appendChild(ring)
  removeLater(ring, () => ring.remove())

  const count = 28
  for (let index = 0; index < count; index += 1) {
    const spark = Math.random() < 0.28
    const bubble = document.createElement('span')
    bubble.className = spark ? 'task-bubble-particle is-spark' : 'task-bubble-particle'
    const size = spark ? 2 + Math.random() * 3 : 6 + Math.random() * 9
    const x = rect.left + rect.width * (0.08 + Math.random() * 0.84)
    const y = rect.top + rect.height * (0.15 + Math.random() * 0.7)
    const angle = Math.random() * Math.PI * 2
    const distance = (spark ? 26 : 20) + Math.random() * (spark ? 46 : 34)
    const duration = 0.65 + Math.random() * 0.3
    const delay = Math.random() * 90
    bubble.style.cssText = `left:${x}px;top:${y}px;width:${size}px;height:${size}px;--dx:${Math.cos(angle) * distance}px;--dy:${Math.sin(angle) * distance * 0.75 - 6 - Math.random() * 14}px;--dur:${duration}s;--delay:${delay}ms`
    document.body.appendChild(bubble)
    removeLater(bubble, () => bubble.remove())
  }
}
