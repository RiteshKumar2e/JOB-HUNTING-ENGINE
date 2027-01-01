import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { api } from '../api'
import { DraftEditor } from '../components/DraftEditor'
import { Button, Card, day, Empty, ErrorNote, Labelled, Loaded, Page, Score, sentence, SOURCE, Status, time } from '../components/ui'
import type { Application, Draft, Overview } from '../types'

export default function Tracker() {
  const { id } = useParams()
  return id ? <One key={id} id={id} /> : <All />
}

const SORT: Record<string, (a: Application, b: Application) => number> = { updated: (a, b) => b.updated_at.localeCompare(a.updated_at), applied: (a, b) => (b.applied_at ?? '').localeCompare(a.applied_at ?? ''), score: (a, b) => b.score - a.score, follow: (a, b) => (a.follow_up_at ?? '9').localeCompare(b.follow_up_at ?? '9'), company: (a, b) => a.company.localeCompare(b.company) }

function All() {
  const q = useQuery({ queryKey: ['applications'], queryFn: () => api.get<Application[]>('/applications') })
  const o = useQuery({ queryKey: ['tracker'], queryFn: () => api.get<Overview>('/tracker/overview') })
  const [text, setText] = useState(''), [status, setStatus] = useState(''), [sort, setSort] = useState('updated')
  return <Page title="Application Tracker" lead={o.data && `${o.data.applied_this_week.length} applied this week, ${o.data.follow_ups_due.length} follow-ups due, ${o.data.replies_waiting.length} waiting for a reply, ${o.data.interviews.length} interviews.`}>
    {!!o.data?.follow_ups_due.length && <Card title="Follow up today" pad={false}><ul className="divide-y divide-line/70">{o.data.follow_ups_due.map(b => <li key={b.id} className="flex justify-between px-4 py-2"><span>{b.title}, {b.company} <span className="text-soft">applied {day(b.applied_at)}</span></span><Link className="link" to={`/tracker/${b.id}`}>Write the follow-up</Link></li>)}</ul></Card>}
    <Card pad={false}><div className="flex flex-wrap gap-2 border-b border-line p-3"><input className="input max-w-60" aria-label="Search applications" placeholder="Role, company or recruiter" value={text} onChange={e => setText(e.target.value)} />
      <select className="input w-auto" aria-label="Status" value={status} onChange={e => setStatus(e.target.value)}><option value="">Any status</option>{['SHORTLISTED', 'PREPARED', 'NEEDS YOU', 'READY FOR REVIEW', 'SUBMITTED', 'UNDER REVIEW', 'INTERVIEW', 'OFFER', 'REJECTED', 'CLOSED'].map(s => <option key={s} value={s}>{sentence(s)}</option>)}</select>
      <select className="input w-auto" aria-label="Sort" value={sort} onChange={e => setSort(e.target.value)}><option value="updated">Recently updated first</option><option value="applied">Recently applied first</option><option value="follow">Next follow-up first</option><option value="score">Best score first</option><option value="company">Company A to Z</option></select></div>
      <Loaded query={q}>{all => { const l = all.filter(a => (!status || a.status === status) && `${a.title} ${a.company} ${a.recruiter}`.toLowerCase().includes(text.toLowerCase())).sort(SORT[sort]); return l.length ? <table className="table"><thead><tr><th>Role</th><th>Status</th><th>Score</th><th>Source</th><th>Posted</th><th>Resume</th><th>Applied</th><th>Follow up</th><th>Recruiter</th></tr></thead><tbody>{l.map(a => <tr key={a.id}><td className="min-w-52"><Link className="link font-semibold" to={`/tracker/${a.id}`}>{a.title}</Link><div className="text-soft">{a.company}</div></td><td><Status status={a.status} /></td><td><Score value={a.score} /></td><td>{SOURCE[a.source]}</td><td className="whitespace-nowrap">{day(a.posted_at) || 'Not known'}</td><td>{a.resume_id ? <Link className="link" to={`/resumes/${a.resume_id}`}>v{a.resume_version}</Link> : ''}</td><td className="whitespace-nowrap">{day(a.applied_at)}</td><td className="whitespace-nowrap">{a.follow_up_done ? 'Done' : day(a.follow_up_at)}</td><td>{a.recruiter}</td></tr>)}</tbody></table> : <Empty>{all.length ? 'Nothing matches these filters.' : 'No applications yet. Shortlist or prepare a job to start one.'}</Empty> }}</Loaded></Card>
  </Page>
}

function One({ id }: { id: string }) {
  const client = useQueryClient()
  const q = useQuery({ queryKey: ['application', id], queryFn: () => api.get<Application>(`/applications/${id}`) })
  const patch = useMutation({ mutationFn: (v: object) => api.patch<Application>(`/applications/${id}`, v), onSuccess: () => client.invalidateQueries() })
  const write = useMutation({ mutationFn: () => api.post<Draft>(`/applications/${id}/follow-up-draft`) })
  return <Loaded query={q}>{a => <Page title={a.title} lead={<>{a.company}. <Link className="link" to={`/jobs/${a.job_id}`}>View the job</Link>{a.resume_id && <> or <Link className="link" to={`/resumes/${a.resume_id}`}>the resume used</Link></>}</>}>
    <ErrorNote error={patch.error || write.error} />
    <div className="grid gap-5 xl:grid-cols-[3fr_2fr]">
      <div className="space-y-5">
        <Card title="Status"><div className="flex flex-wrap items-center gap-3"><Status status={a.status} />{!!a.moves?.length && <select className="input w-auto" aria-label="Change status" value="" disabled={patch.isPending} onChange={e => e.target.value && patch.mutate({ status: e.target.value })}><option value="">Change to…</option>{a.moves.map(m => <option key={m} value={m}>{sentence(m)}</option>)}</select>}
          {['PREPARED', 'NEEDS YOU'].includes(a.status) && <Link className="link" to={`/prepare/${id}`}>Continue preparing</Link>}{a.status === 'READY FOR REVIEW' && <Link className="link" to={`/review/${id}`}>Open the review card</Link>}</div>
          {a.applied_at && <p className="mt-3">Applied {day(a.applied_at)}. {a.confirmation ? <>Confirmation: “{a.confirmation}”</> : 'Recorded by you.'}</p>}</Card>
        {a.applied_at && <Card title="Follow-up"><div className="space-y-3"><div className="flex flex-wrap items-end gap-3"><Labelled label="Date"><input type="date" className="input" value={a.follow_up_at ?? ''} onChange={e => e.target.value && patch.mutate({ follow_up_at: e.target.value })} /></Labelled><label className="flex items-center gap-1.5 pb-2"><input type="checkbox" checked={a.follow_up_done} onChange={e => patch.mutate({ follow_up_done: e.target.checked })} />Done</label><Button disabled={write.isPending} onClick={() => write.mutate()}>Draft a message</Button></div>{write.data && <DraftEditor key={write.data.id} draft={write.data} />}</div></Card>}
        <Details key={a.id} a={a} save={v => patch.mutate(v)} busy={patch.isPending} />
      </div>
      <Card title="History" pad={false}><ul className="divide-y divide-line/70">{a.events?.map((e, i) => <li key={i} className="px-4 py-2"><div className="flex justify-between gap-3"><b className="font-medium">{sentence(e.to_status)}</b><span className="text-sm whitespace-nowrap text-soft">{time(e.at)}</span></div>{e.note && <p className="text-sm text-soft">{e.note}</p>}</li>)}</ul></Card>
    </div>
  </Page>}</Loaded>
}

function Details({ a, save, busy }: { a: Application; save: (v: object) => void; busy: boolean }) {
  const [v, set] = useState({ recruiter: a.recruiter, notes: a.notes })
  const same = v.recruiter === a.recruiter && v.notes === a.notes
  return <Card title="Notes"><div className="space-y-3"><Labelled label="Recruiter"><input className="input" value={v.recruiter} onChange={e => set({ ...v, recruiter: e.target.value })} /></Labelled><Labelled label="Notes"><textarea className="input" rows={4} value={v.notes} onChange={e => set({ ...v, notes: e.target.value })} /></Labelled><Button kind="primary" disabled={same || busy} onClick={() => save(v)}>Save notes</Button></div></Card>
}
