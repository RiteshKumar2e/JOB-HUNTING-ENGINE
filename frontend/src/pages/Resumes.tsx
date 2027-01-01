import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useEffect, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { api, download } from '../api'
import { Button, Card, Empty, ErrorNote, Labelled, ListInput, Loaded, Page, Tag, time } from '../components/ui'
import type { Content, Resume, ResumeMeta, Section } from '../types'

export default function Resumes() {
  const { id } = useParams()
  return id ? <Viewer key={id} id={Number(id)} /> : <List />
}

function List() {
  const q = useQuery({ queryKey: ['resumes'], queryFn: () => api.get<ResumeMeta[]>('/resumes') })
  return <Page title="Resume Studio" lead="One resume for each job, built from whichever of your resumes suits it. Every version is kept."><Card pad={false}><Loaded query={q}>{l => l.length ? <table className="table"><thead><tr><th>Role</th><th>Company</th><th>Version</th><th>Made</th></tr></thead><tbody>{l.map(r => <tr key={r.id}><td><Link className="link font-semibold" to={`/resumes/${r.id}`}>{r.title}</Link></td><td>{r.company}</td><td>{r.version}</td><td>{time(r.created_at)}</td></tr>)}</tbody></table> : <Empty>No resumes yet. Open a job and choose Prepare application.</Empty>}</Loaded></Card></Page>
}

const KEY = { GOOD: ['good', 'Well covered'], ONCE: ['plain', 'Used once'], 'NOT SHOWN': ['warn', 'You have it, not shown'], MISSING: ['bad', 'Not in your profile'] } as const

function Viewer({ id }: { id: number }) {
  const q = useQuery({ queryKey: ['resume', id], queryFn: () => api.get<Resume>(`/resumes/${id}`) })
  const meta = q.data
  const job = useQuery({ queryKey: ['resumes', 'job', meta?.job_id], queryFn: () => api.get<ResumeMeta[]>(`/resumes?job_id=${meta!.job_id}`), enabled: !!meta })
  const navigate = useNavigate(), client = useQueryClient()
  const [src, setSrc] = useState('')
  const [editing, setEditing] = useState(false)
  const [failed, setFailed] = useState<unknown>(null)
  useEffect(() => { let url = ''; let live = true; api.blob(`/resumes/${id}/file/pdf`).then(b => { if (live) setSrc(url = URL.createObjectURL(b)) }).catch(setFailed); return () => { live = false; if (url) URL.revokeObjectURL(url) } }, [id])
  const again = useMutation({ mutationFn: () => api.post<Resume>(`/jobs/${meta!.job_id}/resume`, {}), onSuccess: r => { client.invalidateQueries(); navigate(`/resumes/${r.id}`) } })
  const info = job.data?.find(r => r.id === id)
  return <Loaded query={q}>{r => <Page title={info ? `${info.title}, ${info.company}` : 'Resume'} lead={<>Version {r.version}{r.content.track && `, based on your ${r.content.track} resume`}. <Link className="link" to={`/jobs/${r.job_id}`}>View the job</Link></>}
    actions={<><select className="input w-auto" aria-label="Version" value={id} onChange={e => navigate(`/resumes/${e.target.value}`)}>{job.data?.map(v => <option key={v.id} value={v.id}>Version {v.version}, {time(v.created_at)}</option>)}</select><Button disabled={again.isPending} onClick={() => again.mutate()}>Build again</Button><Button onClick={() => setEditing(!editing)}>{editing ? 'Stop editing' : 'Edit'}</Button><Button onClick={() => download(`/resumes/${id}/file/docx`, r.filename + '.docx').catch(setFailed)}>Download Word</Button><Button kind="primary" onClick={() => download(`/resumes/${id}/file/pdf`, r.filename + '.pdf').catch(setFailed)}>Download PDF</Button></>}>
    <ErrorNote error={again.error || failed} />
    <div className="grid gap-5 xl:grid-cols-[1fr_1fr]">
      <div className="min-w-0">{editing ? <Edit id={id} content={r.content} onSaved={n => { client.invalidateQueries(); setEditing(false); navigate(`/resumes/${n}`) }} /> : src ? <iframe title="Resume preview" src={src + '#toolbar=0&view=FitH'} className="h-[1000px] max-h-[130vh] w-full rounded-md border border-line bg-white" /> : <p className="text-soft">Loading preview…</p>}</div>
      <div className="min-w-0 space-y-5">
        <Card title="Checks"><ul className="space-y-1.5">{r.report.checks.map(c => <li key={c.check} className="flex items-start gap-2"><Tag tone={c.ok ? 'good' : 'bad'}>{c.ok ? 'Pass' : 'Fail'}</Tag><span>{c.check}{c.detail && <span className="block text-sm text-soft">{c.detail}</span>}</span></li>)}</ul>
          {r.report.truth.lines.some(l => l.status !== 'VERIFIED') && <div className="mt-3 border-t border-line pt-3"><p className="font-medium">Read these yourself</p><ul className="list-disc pl-5 text-sm">{r.report.truth.lines.filter(l => l.status !== 'VERIFIED').map(l => <li key={l.text}>{l.text} <span className="text-soft">({l.why})</span></li>)}</ul></div>}</Card>
        <Card title="Changed for this job"><ul className="list-disc space-y-1 pl-5">{r.report.changed.map(c => <li key={c}>{c}</li>)}</ul>{r.report.dropped.length > 0 && <details className="mt-2"><summary className="text-brand">Lines left out</summary><ul className="mt-1 list-disc pl-5 text-sm text-soft">{r.report.dropped.map(c => <li key={c}>{c}</li>)}</ul></details>}</Card>
        <Card title="Keywords" pad={false}>{r.report.keywords.length ? <table className="table"><thead><tr><th>Keyword</th><th>In the job as</th><th>Used</th><th>Status</th></tr></thead><tbody>{r.report.keywords.map(k => <tr key={k.keyword}><td>{k.keyword}{k.required && <span className="text-soft"> (required)</span>}</td><td>{k.in_jd_as}</td><td>{k.used}</td><td><Tag tone={KEY[k.status as keyof typeof KEY][0]}>{KEY[k.status as keyof typeof KEY][1]}</Tag></td></tr>)}</tbody></table> : <Empty>No recognisable skills in this job’s description.</Empty>}</Card>
        <Card title="Proof for each requirement" pad={false}>{r.report.requirements.length ? <table className="table"><thead><tr><th>They ask for</th><th>Proof in your profile</th></tr></thead><tbody>{r.report.requirements.map(k => <tr key={k.requirement}><td className="font-medium">{k.requirement}</td><td className="text-soft">{k.proof || <span className="text-bad">Nothing. It isn’t claimed.</span>}</td></tr>)}</tbody></table> : <Empty>None recognised.</Empty>}</Card>
      </div>
    </div>
  </Page>}</Loaded>
}

function Edit({ id, content, onSaved }: { id: number; content: Content; onSaved: (id: number) => void }) {
  const [c, setC] = useState(content)
  const save = useMutation({ mutationFn: () => api.put<Resume>(`/resumes/${id}`, c), onSuccess: r => onSaved(r.id) })
  const sec = (i: number, v: Partial<Section>) => setC({ ...c, sections: c.sections.map((s, n) => (n === i ? { ...s, ...v } : s)) })
  const area = (label: string, value: string, on: (v: string) => void, remove?: () => void) => <div className="flex gap-2"><textarea aria-label={label} className="input" rows={2} value={value} onChange={e => on(e.target.value)} />{remove && <Button small kind="quiet" onClick={remove}>Remove</Button>}</div>
  return <Card title="Edit this version" action={<Button small kind="primary" disabled={save.isPending} onClick={() => save.mutate()}>{save.isPending ? 'Checking…' : 'Save as a new version'}</Button>}><div className="space-y-5">
    <p className="text-sm text-soft">Put **two stars** around bold text. New numbers or skills must be in your Master Profile first, or the edit is refused.</p><ErrorNote error={save.error} />
    <Labelled label="Titles"><ListInput value={c.titles} onChange={titles => setC({ ...c, titles })} /></Labelled><Labelled label="Top tools"><ListInput value={c.tools} onChange={tools => setC({ ...c, tools })} /></Labelled>
    {c.sections.map((s, i) => <fieldset key={s.key} className="space-y-2 border-t border-line pt-3"><legend className="sr-only">{s.heading}</legend><div className="flex justify-between"><b>{s.heading}</b><span className="flex gap-1"><Button small kind="quiet" disabled={!i} onClick={() => { const x = [...c.sections];[x[i - 1], x[i]] = [x[i], x[i - 1]]; setC({ ...c, sections: x }) }}>Move up</Button><Button small kind="quiet" onClick={() => setC({ ...c, sections: c.sections.filter((_, n) => n !== i) })}>Remove</Button></span></div>
      {s.text !== undefined && area(s.heading, s.text, v => sec(i, { text: v }))}
      {s.rows?.map((r, n) => <Labelled key={n} label={r.category}><ListInput value={r.items} onChange={items => sec(i, { rows: s.rows!.map((x, m) => (m === n ? { ...x, items } : x)) })} /></Labelled>)}
      {s.lines?.map((l, n) => <div key={n}>{area(`${s.heading} ${n + 1}`, l, v => sec(i, { lines: s.lines!.map((x, m) => (m === n ? v : x)) }), () => sec(i, { lines: s.lines!.filter((_, m) => m !== n) }))}</div>)}
      {s.entries?.map((e, n) => { const put = (bullets: typeof e.bullets) => sec(i, { entries: s.entries!.map((x, m) => (m === n ? { ...x, bullets } : x)) }); return <div key={n} className="space-y-2"><div className="flex justify-between"><span className="font-medium">{e.left}</span>{s.entries!.length > 1 && <Button small kind="quiet" onClick={() => sec(i, { entries: s.entries!.filter((_, m) => m !== n) })}>Remove</Button>}</div>{e.bullets.map((b, k) => <div key={k}>{area(`${e.left} point ${k + 1}`, b.text, v => put(e.bullets.map((x, m) => (m === k ? { ...x, text: v } : x))), () => put(e.bullets.filter((_, m) => m !== k)))}</div>)}</div> })}
    </fieldset>)}
  </div></Card>
}
