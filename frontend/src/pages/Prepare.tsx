import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { api, download } from '../api'
import { usePrepare } from '../components/JobTable'
import { useTasks } from '../components/tasks'
import { ago, Button, Card, Empty, ErrorNote, Labelled, Loaded, Note, Page, Status, Tag } from '../components/ui'
import type { Application, Field } from '../types'

export default function Prepare() {
  const { id } = useParams()
  return id ? <One key={id} id={id} /> : <List statuses={['NEEDS YOU', 'PREPARED']} to="/prepare" title="Application Preparation" lead="Jobs with a resume and answers ready. Anything only you can answer is marked." empty="Nothing prepared yet. Open a job and choose Prepare application." />
}

export function List({ statuses, to, title, lead, empty }: { statuses: string[]; to: string; title: string; lead: string; empty: string }) {
  const q = useQuery({ queryKey: ['applications'], queryFn: () => api.get<Application[]>('/applications') })
  return <Page title={title} lead={lead}><Card pad={false}><Loaded query={q}>{all => { const l = all.filter(a => statuses.includes(a.status)); return l.length ? <table className="table"><thead><tr><th>Role</th><th>Status</th><th>Waiting for you</th><th>Resume</th><th>Updated</th></tr></thead><tbody>{l.map(a => { const n = a.fields.filter(f => f.status === 'NEEDS YOU').length; return <tr key={a.id}><td><Link className="link font-semibold" to={`${to}/${a.id}`}>{a.title}</Link><div className="text-soft">{a.company}</div></td><td><Status status={a.status} /></td><td>{n ? `${n} question${n > 1 ? 's' : ''}` : 'Nothing'}</td><td>{a.resume_id ? <Link className="link" to={`/resumes/${a.resume_id}`}>Version {a.resume_version}</Link> : 'None'}</td><td>{ago(a.updated_at)}</td></tr> })}</tbody></table> : <Empty>{empty}</Empty> }}</Loaded></Card></Page>
}

const SOURCE: Record<string, string> = { greenhouse: 'Questions read from the company’s own form.', form: 'Questions read from the application page.', standard: 'The form couldn’t be read in advance, so these are the questions forms usually ask. New ones may appear when it’s filled.' }

function One({ id }: { id: string }) {
  const q = useQuery({ queryKey: ['application', id], queryFn: () => api.get<Application>(`/applications/${id}`) })
  const [edits, setEdits] = useState<Record<number, { value: string; remember: boolean }>>({})
  const client = useQueryClient(), navigate = useNavigate()
  const { watch, running } = useTasks()
  const { prepare, busy } = usePrepare()
  const save = useMutation({ mutationFn: () => api.put(`/applications/${id}/answers`, Object.entries(edits).map(([i, e]) => ({ index: Number(i), ...e }))), onSuccess: () => { setEdits({}); client.invalidateQueries() } })
  const fill = useMutation({ mutationFn: () => api.post<{ task_id: number }>(`/applications/${id}/fill`), onSuccess: r => watch(r.task_id, t => t.status === 'DONE' && navigate(`/review/${id}`)) })
  return <Loaded query={q}>{a => {
    const need = a.fields.filter(f => f.status === 'NEEDS YOU').length, dirty = Object.keys(edits).length > 0, hand = a.route === 'BY_HAND', open = ['PREPARED', 'NEEDS YOU', 'READY FOR REVIEW'].includes(a.status)
    const set = (i: number, v: Partial<{ value: string; remember: boolean }>) => setEdits(e => ({ ...e, [i]: { value: a.fields[i].value, remember: true, ...e[i], ...v } }))
    const row = (f: Field, i: number) => <div key={i} className="grid gap-2 px-4 py-3 md:grid-cols-[2fr_3fr]">
      <div><p className="font-medium">{f.label}{f.required && <span className="text-soft"> (required)</span>}</p><p className="text-sm text-soft">{f.status === 'READY' ? `From ${f.source === 'you' ? 'you' : f.source === 'profile' ? 'your profile' : f.source === 'resume' ? 'this job’s resume' : f.source}` : f.why}</p></div>
      {f.status === 'LEFT FOR YOU' ? <p className="text-soft">You answer this in the form window.</p> : f.value === '[resume]' ? <p>{a.resume_filename}.pdf</p> : <div className="space-y-1">
        {f.options.length ? <select aria-label={f.label} className="input" value={edits[i]?.value ?? f.value} onChange={e => set(i, { value: e.target.value })}><option value="">Choose</option>{f.options.map(o => <option key={o}>{o}</option>)}</select> : f.type === 'textarea' || f.value.length > 90 ? <textarea aria-label={f.label} className="input" rows={5} value={edits[i]?.value ?? f.value} onChange={e => set(i, { value: e.target.value })} /> : <input aria-label={f.label} className="input" value={edits[i]?.value ?? f.value} onChange={e => set(i, { value: e.target.value })} />}
        {edits[i] && <label className="flex items-center gap-1.5 text-sm"><input type="checkbox" checked={edits[i].remember} onChange={e => set(i, { remember: e.target.checked })} />Remember this for other forms</label>}</div>}
    </div>
    const groups = [['Needs you', 'NEEDS YOU'], ['Ready', 'READY'], ['You answer these in the form', 'LEFT FOR YOU'], ['Optional, left empty', 'OPTIONAL']] as const
    return <Page title={a.title} lead={<>{a.company}. <Link className="link" to={`/jobs/${a.job_id}`}>View the job</Link>{a.resume_id && <> or <Link className="link" to={`/resumes/${a.resume_id}`}>its resume</Link></>}</>}
      actions={open && <><Button disabled={busy} onClick={() => prepare([a.job_id])}>Prepare again</Button>{dirty && <Button kind="primary" disabled={save.isPending} onClick={() => save.mutate()}>Save answers</Button>}{!hand && <Button kind={dirty ? 'secondary' : 'primary'} disabled={dirty || need > 0 || fill.isPending || !!running} onClick={() => fill.mutate()}>{a.window_open || a.status === 'READY FOR REVIEW' ? 'Fill again' : 'Fill the form'}</Button>}</>}>
      <div className="flex gap-2"><Status status={a.status} />{hand && <Tag tone="brand">Apply by hand</Tag>}</div><ErrorNote error={save.error || fill.error} />
      {a.submit_attempted_at && open && <Note>Submit was clicked, but the result wasn’t clear. <Link className="link" to={`/review/${id}`}>Record what happened</Link>.</Note>}
      {!hand && open && <p className="text-soft">{need ? `Answer ${need} question${need > 1 ? 's' : ''} before filling.` : 'Filling opens a browser window you can watch. It stops before Submit.'} {SOURCE[a.fields_source ?? '']} If the engine pauses for a sign-in or CAPTCHA, finish it in that window and choose Fill again to continue.</p>}
      {hand && open && <PastePack id={id} app={a} />}
      {!hand && groups.map(([title, st]) => { const rows = a.fields.map((f, i) => [f, i] as const).filter(([f]) => f.status === st); return rows.length > 0 && <Card key={st} title={title} pad={false}><div className="divide-y divide-line/70">{rows.map(([f, i]) => row(f, i))}</div></Card> })}
    </Page>
  }}</Loaded>
}

interface Pack { job: { url: string }; resume_id: number; items: { label: string; text: string; status: string }[] }
function PastePack({ id, app }: { id: string; app: Application }) {
  const q = useQuery({ queryKey: ['paste-pack', id], queryFn: () => api.get<Pack>(`/applications/${id}/paste-pack`) })
  const client = useQueryClient()
  const [copied, setCopied] = useState('')
  const [failed, setFailed] = useState<unknown>(null)
  const [on, setOn] = useState('')
  const mark = useMutation({ mutationFn: () => api.post(`/applications/${id}/mark-submitted`, { applied_on: on || null }), onSuccess: () => client.invalidateQueries() })
  return <Loaded query={q}>{p => <>
    <Card title="Paste Pack" pad={false} action={<div className="flex gap-2"><Button small onClick={() => download(`/resumes/${p.resume_id}/file/pdf`, app.resume_filename + '.pdf').catch(setFailed)}>Download resume</Button>{p.job.url && <a className="link" href={p.job.url} target="_blank" rel="noreferrer">Open the job</a>}</div>}>
      <ErrorNote error={failed} /><div className="divide-y divide-line/70">{p.items.map(i => <div key={i.label} className="flex items-start gap-3 px-4 py-3"><div className="min-w-0 flex-1"><p className="font-medium">{i.label} {i.status === 'NEEDS YOU' && <Tag tone="warn">Needs you</Tag>}</p><p className="max-w-[80ch] text-soft">{i.text || <>Not in your profile. <Link className="link" to="/profile">Add it</Link></>}</p></div>{i.text && <Button small onClick={() => navigator.clipboard.writeText(i.text).then(() => setCopied(i.label)).catch(() => setFailed(new Error('Copying is blocked in this browser. Select the text instead.')))}>{copied === i.label ? 'Copied' : 'Copy'}</Button>}</div>)}</div></Card>
    <Card title="Applied?"><div className="flex flex-wrap items-end gap-3"><Labelled label="Applied on" hint="Empty means today"><input className="input" type="date" value={on} onChange={e => setOn(e.target.value)} /></Labelled><Button kind="primary" disabled={mark.isPending} onClick={() => mark.mutate()}>I submitted it myself</Button></div><ErrorNote error={mark.error} /></Card>
  </>}</Loaded>
}
