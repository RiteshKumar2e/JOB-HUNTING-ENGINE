import { Button } from '@astryxdesign/core/Button'
import { Card } from '@astryxdesign/core/Card'
import { HStack, VStack } from '@astryxdesign/core/Stack'
import { Spinner } from '@astryxdesign/core/Spinner'
import { Text } from '@astryxdesign/core/Text'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from 'react'
import { api } from '../api'
import type { Task } from '../types'
import { sentence } from './format'

interface Ctx { watch: (id: number, onDone?: (t: Task) => void) => void; running: Task | null }
const TaskContext = createContext<Ctx>({ watch: () => {}, running: null })
export const useTasks = () => useContext(TaskContext)

/** Follows the one background job the backend runs at a time, and shows its progress. */
export function TaskProvider({ children }: { children: ReactNode }) {
  const client = useQueryClient()
  const [id, setId] = useState<number | null>(null)
  const done = useRef<((t: Task) => void) | undefined>(undefined)
  const recent = useQuery({ queryKey: ['tasks'], queryFn: () => api.get<Task[]>('/tasks') })
  // After a page reload, pick up work that is still going.
  useEffect(() => { const live = recent.data?.find(t => t.status === 'RUNNING'); if (live && id === null) setId(live.id) }, [recent.data, id])
  const task = useQuery({ queryKey: ['task', id], queryFn: () => api.get<Task>(`/tasks/${id}`), enabled: !!id, refetchInterval: q => (q.state.data && q.state.data.status !== 'RUNNING' ? false : 1200) })
  const t = id ? task.data ?? null : null
  const finished = t && t.status !== 'RUNNING' ? t.id : null
  useEffect(() => {
    if (!finished || !t) return
    client.invalidateQueries({ predicate: q => q.queryKey[0] !== 'task' })
    done.current?.(t)
    done.current = undefined
  }, [finished]) // eslint-disable-line react-hooks/exhaustive-deps
  const watch: Ctx['watch'] = (next, onDone) => { done.current = onDone; setId(next) }
  return <TaskContext.Provider value={{ watch, running: t?.status === 'RUNNING' ? t : null }}>{children}{t && <TaskPanel key={t.id} task={t} onClose={() => setId(0)} />}</TaskContext.Provider>
}

const TONE: Record<string, string> = { error: 'text-error', warning: 'text-warning', FAILED: 'text-error', STOPPED: 'text-warning', DONE: 'text-success' }

function TaskPanel({ task, onClose }: { task: Task; onClose: () => void }) {
  const stop = useMutation({ mutationFn: () => api.post('/stop') })
  const [open, setOpen] = useState(true)
  const log = useRef<HTMLDivElement>(null)
  const live = task.status === 'RUNNING'
  useEffect(() => { log.current?.scrollTo({ top: log.current.scrollHeight }) }, [task.log.length, open])
  return <Card padding={0} elevation="med" role="region" aria-label="Progress" className="fixed right-4 bottom-4 z-20 w-[min(26rem,calc(100vw-2rem))]">
    <HStack align="center" gap={2} className="py-2 pr-2 pl-3">
      {live && <Spinner size="sm" aria-label="Running" />}
      <Text weight="semibold">{sentence(task.command.split(' ')[0])}</Text><Text color="inherit" className={TONE[task.status]}>{live ? 'running' : task.status.toLowerCase()}</Text>
      <HStack gap={1} className="ml-auto">
        {live && <Button size="sm" label="Stop" isLoading={stop.isPending} onClick={() => stop.mutate()} />}
        <Button size="sm" variant="ghost" label={open ? 'Hide' : 'Show'} onClick={() => setOpen(!open)} />
        {!live && <Button size="sm" variant="ghost" label="Close" onClick={onClose} />}
      </HStack>
    </HStack>
    {open && <div ref={log} aria-live="polite" tabIndex={0} className="max-h-52 overflow-y-auto border-t border-border px-3 py-2"><VStack gap={1}>
      {task.log.slice(-60).map((l, i) => <Text as="p" key={i} type="supporting" color="inherit" className={TONE[l.level]}>{l.message}</Text>)}
      {task.error && <Text as="p" weight="medium" color="inherit" className="text-error">{task.error}</Text>}
      {!task.log.length && live && <Text color="secondary">Starting…</Text>}
    </VStack></div>}
  </Card>
}
