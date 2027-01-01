import { useEffect } from 'react'

/** Warn before the tab closes with unsaved edits. */
export function useBeforeUnload(active: boolean) {
  useEffect(() => {
    if (!active) return
    const warn = (e: BeforeUnloadEvent) => e.preventDefault()
    window.addEventListener('beforeunload', warn)
    return () => window.removeEventListener('beforeunload', warn)
  }, [active])
}

/** Warn before following a link inside the app with unsaved edits. */
export function useBlocker(active: boolean) {
  useEffect(() => {
    if (!active) return
    const stop = (e: MouseEvent) => {
      const a = (e.target as HTMLElement).closest('a')
      if (a && !a.target && a.pathname !== location.pathname && !window.confirm('Leave without saving your changes?')) { e.preventDefault(); e.stopPropagation() }
    }
    document.addEventListener('click', stop, true)
    return () => document.removeEventListener('click', stop, true)
  }, [active])
}
