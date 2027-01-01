import { Button } from '@astryxdesign/core/Button'
import { Collapsible } from '@astryxdesign/core/Collapsible'
import { Heading } from '@astryxdesign/core/Heading'
import { Icon } from '@astryxdesign/core/Icon'
import { Link } from '@astryxdesign/core/Link'
import { List, ListItem } from '@astryxdesign/core/List'
import { Spinner } from '@astryxdesign/core/Spinner'
import { HStack, VStack } from '@astryxdesign/core/Stack'
import { Tab, TabList } from '@astryxdesign/core/TabList'
import { Text } from '@astryxdesign/core/Text'
import { TextArea } from '@astryxdesign/core/TextArea'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useEffect, useState } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import { api, download } from '../api'
import { DataTable } from '../components/DataTable'
import { time } from '../components/format'
import { Empty, ErrorNote, ListField, Loaded, Page, Panel, Pick, Tag } from '../components/ui'
import { UnsavedGuard } from '../components/unsaved'
import type { Content, Resume, ResumeMeta, Section } from '../types'

export default function Resumes() {
  const { id } = useParams()
  return id ? <Viewer key={id} id={Number(id)} /> : <All />
}

function All() {
  const q = useQuery({ queryKey: ['resumes'], queryFn: () => api.get<ResumeMeta[]>('/resumes') })
  const role = (r: ResumeMeta) => <Link href={`/resumes/${r.id}`} weight="semibold">{r.title}</Link>
  return <Page title="Resume Studio" lead="One resume for each job, built from whichever of your resumes suits it. Every version is kept."><Panel flush><Loaded query={q}>{l => l.length ? <DataTable label="Resumes" rows={l} rowKey={r => r.id} columns={[
    { key: 'role', header: 'Role', width: { grow: 3, min: 220 }, cell: role }, { key: 'company', header: 'Company', width: { grow: 1.5, min: 140 }, cell: r => r.company }, { key: 'version', header: 'Version', align: 'end', width: 90, cell: r => r.version }, { key: 'made', header: 'Made', width: { grow: 1, min: 150 }, cell: r => time(r.created_at) },
  ]} phone={r => ({ label: role(r), description: `${r.company}, version ${r.version}, ${time(r.created_at)}` })} /> : <Empty title="No resumes yet" action={<Button label="Discover jobs" href="/jobs" />}>Open a job and choose Prepare application.</Empty>}</Loaded></Panel></Page>
}

const KEY = { GOOD: ['good', 'Well covered'], ONCE: ['plain', 'Used once'], 'NOT SHOWN': ['warn', 'You have it, not shown'], MISSING: ['bad', 'Not in your profile'] } as const

function Viewer({ id }: { id: number }) {
  const q = useQuery({ queryKey: ['resume', id], queryFn: () => api.get<Resume>(`/resumes/${id}`) })
  const meta = q.data
  const job = useQuery({ queryKey: ['resumes', 'job', meta?.job_id], queryFn: () => api.get<ResumeMeta[]>(`/resumes?job_id=${meta!.job_id}`), enabled: !!meta })
  const navigate = useNavigate(), client = useQueryClient()
  const [src, setSrc] = useState(''), [editing, setEditing] = useState(false), [tab, setTab] = useState('checks')
  const [failed, setFailed] = useState<unknown>(null)
  useEffect(() => { let url = ''; let live = true; api.blob(`/resumes/${id}/file/pdf`).then(b => { if (live) setSrc(url = URL.createObjectURL(b)) }).catch(setFailed); return () => { live = false; if (url) URL.revokeObjectURL(url) } }, [id])
  const again = useMutation({ meta: { done: 'New version made' }, mutationFn: () => api.post<Resume>(`/jobs/${meta!.job_id}/resume`, {}), onSuccess: r => { client.invalidateQueries(); navigate(`/resumes/${r.id}`) } })
  const info = job.data?.find(r => r.id === id)
  const save = (kind: 'pdf' | 'docx', name: string) => download(`/resumes/${id}/file/${kind}`, `${name}.${kind}`).catch(setFailed)
  return <Loaded query={q} rows={8}>{r => {
    const unsure = r.report.truth.lines.filter(l => l.status !== 'VERIFIED'), covered = r.report.keywords.filter(k => k.used > 0).length
    return <Page title={info?.title ?? 'Resume'} lead={<>{info?.company}{r.content.track && `. Based on your ${r.content.track} resume`}. <Link href={`/jobs/${r.job_id}`}>View the job</Link></>}
      actions={<><Pick label="Version" hideLabel width={230} value={String(id)} onChange={v => v && navigate(`/resumes/${v}`)} options={(job.data ?? [{ ...r }]).map(v => [String(v.id), `Version ${v.version}, ${time(v.created_at)}`] as const)} /><Button label="Build again" isLoading={again.isPending} onClick={() => again.mutate()} /><Button label={editing ? 'Stop editing' : 'Edit'} onClick={() => setEditing(!editing)} /><Button label="Word" onClick={() => save('docx', r.filename)} /><Button variant="primary" label="Download PDF" onClick={() => save('pdf', r.filename)} /></>}>
      <ErrorNote error={again.error || failed} />
      <div className="grid items-start gap-5 xl:grid-cols-2">
        {editing ? <Edit id={id} content={r.content} onSaved={n => { client.invalidateQueries(); setEditing(false); navigate(`/resumes/${n}`) }} /> : src ? <iframe title="Resume preview" src={src + '#toolbar=0&view=FitH'} className="h-[70vh] w-full rounded-lg border border-border bg-surface xl:sticky xl:top-0 xl:h-[calc(100dvh-8rem)]" /> : <HStack justify="center" className="py-20"><Spinner aria-label="Loading the preview" /></HStack>}
        <VStack gap={4} className="min-w-0">
          <TabList value={tab} onChange={setTab} hasDivider><Tab value="checks" label="Checks" /><Tab value="keywords" label={`Keywords (${covered} of ${r.report.keywords.length})`} /><Tab value="proof" label="Proof" /><Tab value="changes" label="Changes" /></TabList>
          {tab === 'checks' && <Panel title="Checks" flush><List hasDividers>{r.report.checks.map(c => <ListItem key={c.check} align="first-line" startContent={<Icon icon={c.ok ? 'success' : 'error'} size="sm" color={c.ok ? 'success' : 'error'} aria-label={c.ok ? 'Passed' : 'Failed'} />} label={c.check} description={c.detail && <Text type="supporting" color="secondary">{c.detail}</Text>} />)}</List></Panel>}
          {tab === 'checks' && unsure.length > 0 && <Panel title="Read these yourself" flush><List hasDividers>{unsure.map(l => <ListItem key={l.text} label={l.text} description={<Text type="supporting" color="secondary">{l.why}</Text>} />)}</List></Panel>}
          {tab === 'keywords' && <Panel title="Keyword coverage" flush>{r.report.keywords.length ? <DataTable label="Keywords" rows={r.report.keywords} rowKey={k => k.keyword} columns={[
            { key: 'keyword', header: 'Keyword', width: { grow: 2, min: 130 }, cell: k => <Text>{k.keyword}{k.required && <Text color="secondary"> (required)</Text>}</Text> }, { key: 'jd', header: 'In the job as', width: { grow: 1.4, min: 110 }, cell: k => k.in_jd_as }, { key: 'used', header: 'Used', align: 'end', width: 66, cell: k => k.used }, { key: 'status', header: 'Status', width: { grow: 1.8, min: 170 }, cell: k => <Tag tone={KEY[k.status as keyof typeof KEY][0]} label={KEY[k.status as keyof typeof KEY][1]} /> },
          ]} phone={k => ({ label: k.keyword, description: k.required ? 'Required' : 'Optional', end: <Tag tone={KEY[k.status as keyof typeof KEY][0]} label={KEY[k.status as keyof typeof KEY][1]} /> })} /> : <Empty title="No skills recognised in this job’s description" />}</Panel>}
          {tab === 'proof' && <Panel title="Proof for each requirement" flush>{r.report.requirements.length ? <List hasDividers>{r.report.requirements.map(k => <ListItem key={k.requirement} align="start" label={<Text weight="medium">{k.requirement}</Text>} description={k.proof ? <Text color="secondary">{k.proof}</Text> : <Text color="inherit" className="text-error">No proof in your profile, so it isn’t claimed.</Text>} />)}</List> : <Empty title="No requirements recognised" />}</Panel>}
          {tab === 'changes' && <><Panel title="Changed for this job"><List listStyle="disc" density="compact">{r.report.changed.map(c => <ListItem key={c} label={c} />)}</List></Panel>{r.report.dropped.length > 0 && <Panel><Collapsible defaultIsOpen={false} trigger={`Lines left out (${r.report.dropped.length})`}><List listStyle="disc" density="compact">{r.report.dropped.map(c => <ListItem key={c} label={<Text color="secondary">{c}</Text>} />)}</List></Collapsible></Panel>}</>}
        </VStack>
      </div>
    </Page>
  }}</Loaded>
}

function Edit({ id, content, onSaved }: { id: number; content: Content; onSaved: (id: number) => void }) {
  const [c, setC] = useState(content)
  const [saved, setSaved] = useState(false)
  const save = useMutation({ meta: { done: 'Saved as a new version' }, mutationFn: () => api.put<Resume>(`/resumes/${id}`, c), onSuccess: r => { setSaved(true); setTimeout(() => onSaved(r.id)) } })
  const sec = (i: number, v: Partial<Section>) => setC({ ...c, sections: c.sections.map((s, n) => (n === i ? { ...s, ...v } : s)) })
  const area = (label: string, value: string, on: (v: string) => void, remove?: () => void) => <HStack gap={2} align="start"><TextArea width="100%" label={label} isLabelHidden rows={2} value={value} onChange={on} />{remove && <Button size="sm" variant="ghost" label="Remove" onClick={remove} />}</HStack>
  return <Panel title="Edit this version" action={<Button size="sm" variant="primary" label="Save as a new version" isLoading={save.isPending} onClick={() => save.mutate()} />}>
    <UnsavedGuard active={!saved && JSON.stringify(c) !== JSON.stringify(content)} />
    <Text as="p" color="secondary">Put **two stars** around bold text. New numbers or skills must be in your Master Profile first, or the edit is refused.</Text><ErrorNote error={save.error} />
    <ListField label="Titles" value={c.titles} onChange={titles => setC({ ...c, titles })} /><ListField label="Top tools" value={c.tools} onChange={tools => setC({ ...c, tools })} />
    {c.sections.map((s, i) => <VStack key={s.key} as="section" gap={3} className="border-t border-border pt-4"><HStack justify="between" align="center"><Heading level={4} accessibilityLevel={3}>{s.heading}</Heading><HStack gap={1}><Button size="sm" variant="ghost" label="Move up" isDisabled={!i} onClick={() => { const x = [...c.sections];[x[i - 1], x[i]] = [x[i], x[i - 1]]; setC({ ...c, sections: x }) }} /><Button size="sm" variant="ghost" label="Remove" onClick={() => setC({ ...c, sections: c.sections.filter((_, n) => n !== i) })} /></HStack></HStack>
      {s.text !== undefined && area(s.heading, s.text, v => sec(i, { text: v }))}
      {s.rows?.map((r, n) => <ListField key={n} label={r.category} value={r.items} onChange={items => sec(i, { rows: s.rows!.map((x, m) => (m === n ? { ...x, items } : x)) })} />)}
      {s.lines?.map((l, n) => <div key={n}>{area(`${s.heading} ${n + 1}`, l, v => sec(i, { lines: s.lines!.map((x, m) => (m === n ? v : x)) }), () => sec(i, { lines: s.lines!.filter((_, m) => m !== n) }))}</div>)}
      {s.entries?.map((e, n) => { const put = (bullets: typeof e.bullets) => sec(i, { entries: s.entries!.map((x, m) => (m === n ? { ...x, bullets } : x)) }); return <VStack key={n} gap={2}><HStack justify="between" align="center" gap={2}><Text weight="medium">{e.left}</Text>{s.entries!.length > 1 && <Button size="sm" variant="ghost" label="Remove" onClick={() => sec(i, { entries: s.entries!.filter((_, m) => m !== n) })} />}</HStack>{e.bullets.map((b, k) => <div key={k}>{area(`${e.left} point ${k + 1}`, b.text, v => put(e.bullets.map((x, m) => (m === k ? { ...x, text: v } : x))), () => put(e.bullets.filter((_, m) => m !== k)))}</div>)}</VStack> })}
    </VStack>)}
  </Panel>
}
