import { useEffect } from 'react'
import type { PropsWithChildren } from 'react'
import '@nutui/nutui-react-taro/dist/style.css'
import './app.scss'

const TAB_INDENT = '    '

/** 多行输入里 Tab 插入四个空格，而不是切换焦点；单行输入保持默认的 Tab 导航。 */
function isMultilineEditable(target: EventTarget | null): target is HTMLElement {
  if (!(target instanceof HTMLElement)) return false
  if (target.isContentEditable) return true
  return target.tagName === 'TEXTAREA'
}

function insertAtCaret(element: HTMLElement, text: string): void {
  // execCommand 会走浏览器原生插入，保留撤销栈，也会触发 React 的 onChange。
  try {
    if (document.execCommand?.('insertText', false, text)) return
  } catch { /* 某些环境不支持时走下面的兜底 */ }
  if (element instanceof HTMLTextAreaElement) {
    const start = element.selectionStart ?? element.value.length
    const end = element.selectionEnd ?? start
    element.setRangeText(text, start, end, 'end')
    element.dispatchEvent(new Event('input', { bubbles: true }))
  }
}

export default function App({ children }: PropsWithChildren) {
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Tab' || event.shiftKey || event.ctrlKey || event.altKey || event.metaKey) return
      if (!isMultilineEditable(event.target)) return
      event.preventDefault()
      insertAtCaret(event.target, TAB_INDENT)
    }
    document.addEventListener('keydown', onKeyDown, true)
    return () => document.removeEventListener('keydown', onKeyDown, true)
  }, [])

  return children
}
