import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from 'react'
import { useNavigate } from 'react-router-dom'
import { api } from '../api'
import type { Task } from '../types'
import { Button, ErrorNote, sentence } from './ui'

interface Ctx { watch: (id: number, onDone?: (t: Task) => void) => void; running: Task | null }
const TaskContext = createContext<Ctx>({ watch: () => {}, running: null })
export const useTasks = () => useContext(TaskContext)

export function TaskProvider({ children }: { children: ReactNode }) {
  const client = useQueryClient()
  const [id, setId] = useState<number | null>(null)
  const done = useRef<((t: Task) => void) | undefined>(undefined)
  const recent = useQuery({ queryKey: ['tasks'], queryFn: () => api.get<Task[]>('/tasks') })
  // After a page reload, pick up work that is still going.
  useEffect(() => { const live = recent.data?.find(t => t.status === 'RUNNING'); if (live && id === null) setId(live.id) }, [recent.data, id])
  const task = useQuery({ queryKey: ['task', id], queryFn: () => api.get<Task>(`/tasks/${id}`), enabled: id !== null, refetchInterval: q => (q.state.data && q.state.data.status !== 'RUNNING' ? false : 1200) })
  const t = task.data ?? null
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

function TaskPanel({ task, onClose }: { task: Task; onClose: () => void }) {
  const stop = useMutation({ mutationFn: () => api.post('/stop') })
  const [open, setOpen] = useState(true)
  const end = useRef<HTMLDivElement>(null)
  const live = task.status === 'RUNNING'
  useEffect(() => { end.current?.scrollIntoView({ block: 'nearest' }) }, [task.log.length])
  const tone = { RUNNING: 'text-brand', DONE: 'text-good', FAILED: 'text-bad', STOPPED: 'text-warn' }[task.status]
  return <aside aria-label="Progress" className="fixed right-4 bottom-4 z-20 w-[min(440px,calc(100vw-2rem))] rounded-md border border-line bg-card shadow-lg">
    <header className="flex items-center gap-3 px-3 py-2">
      <b>{sentence(task.command.split(' ')[0])}</b><span className={`${tone} font-medium`}>{live ? 'Running' : sentence(task.status)}</span>
      <span className="ml-auto flex gap-1">{live && <Button small onClick={() => stop.mutate()} disabled={stop.isPending}>Stop</Button>}<Button small kind="quiet" onClick={() => setOpen(!open)}>{open ? 'Hide' : 'Show'}</Button>{!live && <Button small kind="quiet" onClick={onClose}>Close</Button>}</span>
    </header>
    {open && <div aria-live="polite" className="max-h-56 space-y-1 overflow-y-auto border-t border-line px-3 py-2 text-sm">
      {task.log.slice(-60).map((l, i) => <p key={i} className={l.level === 'error' ? 'text-bad' : l.level === 'warning' ? 'text-warn' : ''}>{l.message}</p>)}
      {task.error && <p className="font-medium text-bad">{task.error}</p>}{!task.log.length && live && <p className="text-soft">Starting…</p>}<div ref={end} />
    </div>}
  </aside>
}

interface CommandReply { command: string; message: string; task_id?: number; goto?: string }
export function CommandBar() {
  const [text, setText] = useState('')
  const { watch } = useTasks()
  const navigate = useNavigate()
  const client = useQueryClient()
  const run = useMutation({
    mutationFn: (t: string) => api.post<CommandReply>('/commands', { text: t }),
    onSuccess: r => { setText(''); if (r.goto) navigate(r.goto); if (r.task_id) watch(r.task_id); else client.invalidateQueries() },
  })
  return <div className="relative w-full max-w-xl">
    <form onSubmit={e => { e.preventDefault(); if (text.trim()) run.mutate(text) }} className="flex gap-2">
      <input aria-label="Command" list="commands" className="input font-medium" placeholder="Type a command: RUN, PREPARE 1,3, FILL 1, TRACKER" value={text} onChange={e => { setText(e.target.value); if (run.error || run.data) run.reset() }} />
      <datalist id="commands">{['SETUP', 'RUN', 'PREPARE 1', 'FILL 1', 'REVIEW', 'SUBMIT 1', 'TRACKER', 'STOP'].map(c => <option key={c} value={c} />)}</datalist>
      <Button type="submit" kind="primary" disabled={run.isPending || !text.trim()}>Go</Button>
    </form>
    {(run.error || (run.data && !run.data.task_id)) && <div className="absolute z-10 mt-1 w-full shadow-md">{run.error ? <ErrorNote error={run.error} /> : <p role="status" className="rounded border border-line bg-card px-3 py-2">{run.data!.message}</p>}</div>}
  </div>
}
