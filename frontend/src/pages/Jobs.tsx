import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { api } from '../api'
import { JobTable } from '../components/JobTable'
import { Button, Card, Empty, ErrorNote, Labelled, Loaded, Modal, Note, Page, SOURCE, time } from '../components/ui'
import type { Job, SearchRun } from '../types'
import { useRun } from './Dashboard'

const SIZE = 50
export default function Jobs() {
  const [params] = useSearchParams()
  const [f, setF] = useState({ q: '', flag: '', source: '', sort: 'score', min_score: params.get('min') ?? '0', show_old: 'false', offset: 0 })
  const [adding, setAdding] = useState(false)
  const set = (k: string, v: string | number) => setF(x => ({ ...x, offset: 0, [k]: v }))
  const { run, busy, error } = useRun()
  const ranked = useQuery({ queryKey: ['jobs', 'ranked'], queryFn: () => api.get<Job[]>('/jobs/ranked') })
  const all = useQuery({ queryKey: ['jobs', f], placeholderData: keepPreviousData, queryFn: () => api.get<{ total: number; jobs: Job[] }>(`/jobs?${new URLSearchParams({ ...f, offset: String(f.offset), limit: String(SIZE) })}`) })
  const searches = useQuery({ queryKey: ['searches'], queryFn: () => api.get<SearchRun[]>('/searches') })
  const pick = ranked.data?.filter(j => j.score >= 60 && !j.application_status).slice(0, 3) ?? []
  return <Page title="Job Discovery" lead="Searches company job boards and your Gmail job alerts, then scores each job against your profile." actions={<><Button onClick={() => setAdding(true)}>Add a job</Button><Button kind="primary" disabled={busy} onClick={run}>Find new jobs</Button></>}>
    <ErrorNote error={error} />
    <Card title="Today’s list" pad={false}><Loaded query={ranked}>{jobs => <>{pick.length > 0 && <p className="border-b border-line px-4 py-2.5">Suggested for today: {pick.map(p => p.number).join(', ')}, the highest scores you haven’t started. Type <b>PREPARE {pick.map(p => p.number).join(',')}</b> above.</p>}<JobTable numbered jobs={jobs} empty="No numbered list yet. It’s made by your next search, with the 10 best matches." /></>}</Loaded></Card>
    <Card title="All jobs" pad={false}>
      <div className="flex flex-wrap items-center gap-2 border-b border-line p-3">
        <input className="input max-w-60" type="text" aria-label="Search jobs" placeholder="Title, company or city" value={f.q} onChange={e => set('q', e.target.value)} />
        <select className="input w-auto" aria-label="Sort" value={f.sort} onChange={e => set('sort', e.target.value)}><option value="score">Best score first</option><option value="posted">Newest posting first</option><option value="found">Recently found first</option><option value="company">Company A to Z</option></select>
        <select className="input w-auto" aria-label="Minimum score" value={f.min_score} onChange={e => set('min_score', e.target.value)}><option value="0">Any score</option><option value="50">50 or more</option><option value="70">70 or more</option></select>
        <select className="input w-auto" aria-label="Source" value={f.source} onChange={e => set('source', e.target.value)}><option value="">All sources</option>{Object.entries(SOURCE).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select>
        <select className="input w-auto" aria-label="Flag" value={f.flag} onChange={e => set('flag', e.target.value)}><option value="">Any flag</option>{['STRETCH', 'APPLY BY HAND', 'NEEDS YOU', 'SCAM RISK', 'ALREADY APPLIED', 'OLD'].map(x => <option key={x} value={x}>{x.charAt(0) + x.slice(1).toLowerCase()}</option>)}</select>
        <label className="flex items-center gap-1.5"><input type="checkbox" checked={f.show_old === 'true'} onChange={e => set('show_old', String(e.target.checked))} />Show old jobs</label>
      </div>
      <Loaded query={all}>{d => <><JobTable jobs={d.jobs} empty="No jobs match these filters." />
        <div className="flex items-center justify-between gap-3 border-t border-line px-4 py-2 text-soft"><span>{d.total} job{d.total === 1 ? '' : 's'}</span>{d.total > SIZE && <span className="flex items-center gap-2"><Button small disabled={!f.offset} onClick={() => setF({ ...f, offset: f.offset - SIZE })}>Previous</Button>{f.offset + 1} to {Math.min(f.offset + SIZE, d.total)}<Button small disabled={f.offset + SIZE >= d.total} onClick={() => setF({ ...f, offset: f.offset + SIZE })}>Next</Button></span>}</div></>}</Loaded>
    </Card>
    <Card title="Search history" pad={false}><Loaded query={searches}>{list => list.length ? <table className="table"><thead><tr><th>When</th><th>Companies checked</th><th>Jobs read</th><th>Title fits</th><th>City fits</th><th>Matches</th><th>New</th><th>Old</th><th>Couldn’t check</th></tr></thead><tbody>{list.map(s => <tr key={s.id}><td className="whitespace-nowrap">{time(s.started_at)}{s.status !== 'DONE' && <div className="text-warn">{s.status === 'RUNNING' ? 'Running' : 'Stopped early'}</div>}</td>
      <td title={s.summary.checked_names?.join(', ')}>{s.summary.checked ?? ''}</td><td>{s.summary.listed?.toLocaleString('en-IN')}</td><td>{s.summary.title_matches}</td><td>{s.summary.place_matches}</td><td>{s.summary.matches}</td><td>{s.summary.new}</td><td>{s.summary.dropped_old}</td><td>{s.summary.failed?.length ? <details><summary>{s.summary.failed.length}</summary><ul className="text-sm text-soft">{s.summary.failed.map(x => <li key={x.company}>{x.company}: {x.error}</li>)}</ul></details> : s.summary.failed ? 0 : ''}</td></tr>)}</tbody></table> : <Empty>No searches yet.</Empty>}</Loaded></Card>
    {adding && <AddJob onClose={() => setAdding(false)} />}
  </Page>
}

const BLANK = { source: 'manual', company: '', company_slug: '', external_id: '', title: '', location: '', work_mode: null as string | null, posted_at: null as string | null, url: '', apply_url: '', description: '', salary: null as string | null }
type Draft = typeof BLANK & { note?: string }

function AddJob({ onClose }: { onClose: () => void }) {
  const client = useQueryClient(), navigate = useNavigate()
  const [mode, setMode] = useState<'url' | 'text' | 'image'>('url')
  const [input, setInput] = useState('')
  const [job, setJob] = useState<Draft | null>(null)
  const read = useMutation({ mutationFn: (file?: File) => (file ? api.upload<Draft>('/jobs/read-image', file) : mode === 'url' ? api.post<Draft>('/jobs/read-url', { url: input }) : api.post<Draft>('/jobs/read-text', { text: input })), onSuccess: setJob })
  const save = useMutation({ mutationFn: ({ note: _, ...j }: Draft) => api.post<Job>('/jobs', j), onSuccess: j => { client.invalidateQueries(); navigate(`/jobs/${j.id}`) } })
  const set = (k: keyof typeof BLANK, v: string | null) => setJob(j => ({ ...j!, [k]: v }))
  return <Modal title="Add a job" onClose={onClose}>
    {!job ? <>
      <div className="flex gap-1" role="tablist">{([['url', 'Link'], ['text', 'Text'], ['image', 'Screenshot']] as const).map(([k, l]) => <Button key={k} role="tab" aria-selected={mode === k} kind={mode === k ? 'primary' : 'secondary'} onClick={() => { setMode(k); setInput(''); read.reset() }}>{l}</Button>)}</div>
      {mode === 'url' && <Labelled label="Link to the job" hint="LinkedIn and Naukri links are saved but never opened. You paste the description yourself."><input className="input" type="url" value={input} onChange={e => setInput(e.target.value)} placeholder="https://" /></Labelled>}
      {mode === 'text' && <Labelled label="Job description or post"><textarea className="input" rows={10} value={input} onChange={e => setInput(e.target.value)} /></Labelled>}
      {mode === 'image' && <Labelled label="Screenshot (PNG, JPG or WebP)"><input className="input" type="file" accept="image/png,image/jpeg,image/webp" disabled={read.isPending} onChange={e => e.target.files?.[0] && read.mutate(e.target.files[0])} /></Labelled>}
      <ErrorNote error={read.error} />
      <div className="flex gap-2">{mode !== 'image' && <Button kind="primary" disabled={read.isPending || input.trim().length < (mode === 'text' ? 20 : 4)} onClick={() => read.mutate(undefined)}>{read.isPending ? 'Reading…' : 'Read it'}</Button>}{mode === 'image' && read.isPending && <p>Reading the screenshot…</p>}<Button kind="quiet" onClick={() => setJob(BLANK)}>Type it in instead</Button></div>
    </> : <form className="space-y-3" onSubmit={e => { e.preventDefault(); save.mutate(job) }}>
      {job.note && <Note>{job.note}</Note>}
      <div className="grid gap-3 sm:grid-cols-2">
        <Labelled label="Job title"><input required className="input" value={job.title} onChange={e => set('title', e.target.value)} /></Labelled><Labelled label="Company"><input required className="input" value={job.company} onChange={e => set('company', e.target.value)} /></Labelled>
        <Labelled label="City"><input className="input" value={job.location} onChange={e => set('location', e.target.value)} /></Labelled><Labelled label="Work mode"><select className="input" value={job.work_mode ?? ''} onChange={e => set('work_mode', e.target.value || null)}><option value="">Not stated</option><option value="office">Office</option><option value="hybrid">Hybrid</option><option value="remote">Remote</option></select></Labelled>
        <Labelled label="Posted on" hint="Leave empty if you don’t know"><input className="input" type="date" value={job.posted_at?.slice(0, 10) ?? ''} onChange={e => set('posted_at', e.target.value || null)} /></Labelled><Labelled label="Salary, if shown"><input className="input" value={job.salary ?? ''} onChange={e => set('salary', e.target.value || null)} /></Labelled>
      </div>
      <Labelled label="Application form link" hint="Only the employer’s own form. Empty means you apply by hand."><input className="input" value={job.apply_url} onChange={e => set('apply_url', e.target.value)} /></Labelled>
      <Labelled label="Full job description"><textarea className="input" rows={9} value={job.description} onChange={e => set('description', e.target.value)} /></Labelled>
      <ErrorNote error={save.error} /><div className="flex gap-2"><Button type="submit" kind="primary" disabled={save.isPending}>Save and score</Button><Button kind="quiet" onClick={() => setJob(null)}>Back</Button></div>
    </form>}
  </Modal>
}
