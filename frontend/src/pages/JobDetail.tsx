import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { api } from '../api'
import { usePrepare, useShortlist } from '../components/JobTable'
import { ago, Button, Card, day, Empty, ErrorNote, Flag, Labelled, Loaded, Note, Page, Score, SOURCE, Status, Tag } from '../components/ui'
import type { Job } from '../types'

const PARTS = [['skills', 'Skills'], ['experience', 'Experience'], ['location', 'City and mode'], ['freshness', 'Freshness'], ['salary', 'Salary']] as const

export default function JobDetail() {
  const { id } = useParams()
  const client = useQueryClient()
  const q = useQuery({ queryKey: ['job', id], queryFn: () => api.get<Job>(`/jobs/${id}`) })
  const [track, setTrack] = useState('')
  const [text, setText] = useState<string | null>(null)
  const { prepare, busy, error } = usePrepare()
  const shortlist = useShortlist()
  const save = useMutation({ mutationFn: (description: string) => api.patch<Job>(`/jobs/${id}`, { description }), onSuccess: () => { setText(null); client.invalidateQueries() } })
  return <Loaded query={q}>{j => {
    const p = j.breakdown.parts, app = j.application_id, sent = app && !['DISCOVERED', 'SHORTLISTED', 'PREPARED', 'NEEDS YOU', 'READY FOR REVIEW', 'CLOSED'].includes(j.application_status!)
    const editing = text !== null || !j.description
    return <Page title={j.title} lead={<>{j.company}, {j.location || 'city not stated'}. {j.posted_at ? `Posted ${ago(j.posted_at).toLowerCase()} (${day(j.posted_at)})` : 'Posting date not known'}. {SOURCE[j.source]}.</>}
      actions={<>{!sent && <Button disabled={shortlist.isPending} onClick={() => shortlist.mutate(j)}>{j.shortlisted ? 'Remove from shortlist' : 'Shortlist'}</Button>}{!sent && <Button kind="primary" disabled={busy || !j.description || j.flags.includes('SCAM RISK')} onClick={() => prepare([j.id], track)}>{app && j.resumes?.length ? 'Prepare again' : 'Prepare application'}</Button>}</>}>
      <div className="flex flex-wrap items-center gap-2">{j.application_status && <Status status={j.application_status} />}{j.flags.map(f => <Flag key={f} flag={f} />)}{j.state === 'CLOSED' && <Tag tone="bad">Closed</Tag>}{j.url && <a className="link" href={j.url} target="_blank" rel="noreferrer">Original posting</a>}{app && <Link className="link" to={j.application_status === 'READY FOR REVIEW' ? `/review/${app}` : sent ? `/tracker/${app}` : `/prepare/${app}`}>Application</Link>}</div>
      <ErrorNote error={error || shortlist.error} />
      {j.breakdown.scam?.map(s => <Note key={s} tone="bad">{s}</Note>)}
      <div className="grid gap-5 xl:grid-cols-[3fr_2fr]">
        <Card title="Job description" action={!editing && <Button small kind="quiet" onClick={() => setText(j.description!)}>Edit</Button>}>
          {editing ? <div className="space-y-3"><Labelled label="Paste the full description" hint="The score, resume and answers all come from this text."><textarea className="input" rows={18} value={text ?? ''} onChange={e => setText(e.target.value)} /></Labelled><ErrorNote error={save.error} /><div className="flex gap-2"><Button kind="primary" disabled={!text?.trim() || save.isPending} onClick={() => save.mutate(text!)}>Save and score</Button>{j.description && <Button kind="quiet" onClick={() => setText(null)}>Cancel</Button>}</div></div>
            : <div className="max-w-[75ch] leading-relaxed whitespace-pre-line [overflow-wrap:anywhere]">{j.description}</div>}
        </Card>
        <div className="space-y-5">
          <Card title="Score" action={<span><Score value={j.score} /> <span className="text-soft">of 100</span></span>}><dl className="space-y-3">{PARTS.map(([k, label]) => <div key={k}><div className="flex justify-between"><dt className="font-medium">{label}</dt><dd className="num">{p[k].points} of {p[k].max}</dd></div><div className="my-1 h-1.5 rounded-full bg-sunk"><div className="h-full rounded-full bg-brand" style={{ width: `${p[k].max ? (100 * p[k].points) / p[k].max : 0}%` }} /></div><p className="text-sm text-soft">{p[k].why}</p></div>)}</dl></Card>
          <Card title="Skills asked for"><div className="space-y-3">{([['Required, and in your profile', p.skills.matched, 'good'], ['Required, missing', p.skills.missing, 'bad'], ['Optional, and in your profile', p.skills.nice_matched, 'good'], ['Optional, missing', p.skills.nice_missing, 'plain']] as const).filter(x => x[1]?.length).map(([label, list, tone]) => <div key={label}><p className="mb-1 text-sm text-soft">{label}</p><div className="flex flex-wrap gap-1">{list!.map(s => <Tag key={s} tone={tone}>{s}</Tag>)}</div></div>)}{!p.skills.matched?.length && !p.skills.missing?.length && <p className="text-soft">None recognised in the description.</p>}</div></Card>
          {!!j.tracks?.length && <Card title="Resume to start from"><select className="input" aria-label="Resume track" value={track} onChange={e => setTrack(e.target.value)}><option value="">Choose for me ({j.tracks.find(t => t.best)?.name})</option>{j.tracks.map(t => <option key={t.name} value={t.name}>{t.name}</option>)}</select><p className="mt-2 text-sm text-soft">Relevant projects and skills from your other resumes are added either way.</p></Card>}
          <Card title="Resumes for this job" pad={false}>{j.resumes?.length ? <ul className="divide-y divide-line/70">{j.resumes.map(r => <li key={r.id} className="flex justify-between px-4 py-2"><Link className="link" to={`/resumes/${r.id}`}>Version {r.version}</Link><span className="text-soft">{day(r.created_at)}</span></li>)}</ul> : <Empty>None yet. Preparing the application makes one.</Empty>}</Card>
        </div>
      </div>
    </Page>
  }}</Loaded>
}
