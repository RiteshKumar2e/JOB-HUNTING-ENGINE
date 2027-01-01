import { AlertDialog } from '@astryxdesign/core/AlertDialog'
import { useEffect } from 'react'
import { useBlocker } from 'react-router-dom'

/** Asks before unsaved edits are lost, whether by closing the tab or by moving to another page. */
export function UnsavedGuard({ active }: { active: boolean }) {
  useEffect(() => {
    if (!active) return
    const warn = (e: BeforeUnloadEvent) => e.preventDefault()
    window.addEventListener('beforeunload', warn)
    return () => window.removeEventListener('beforeunload', warn)
  }, [active])
  const blocker = useBlocker(({ currentLocation, nextLocation }) => active && currentLocation.pathname !== nextLocation.pathname)
  return <AlertDialog isOpen={blocker.state === 'blocked'} onOpenChange={open => { if (!open && blocker.state === 'blocked') blocker.reset() }} title="Leave without saving?" description="Your changes on this page haven’t been saved." cancelLabel="Stay here" actionLabel="Leave" onAction={() => blocker.proceed?.()} />
}
