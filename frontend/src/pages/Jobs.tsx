import { Button } from '@astryxdesign/core/Button'
import { CheckboxInput } from '@astryxdesign/core/CheckboxInput'
import { Collapsible } from '@astryxdesign/core/Collapsible'
import { DateInput } from '@astryxdesign/core/DateInput'
import { Dialog, DialogHeader } from '@astryxdesign/core/Dialog'
import { FileInput } from '@astryxdesign/core/FileInput'
import { Pagination } from '@astryxdesign/core/Pagination'
import { SegmentedControl, SegmentedControlItem } from '@astryxdesign/core/SegmentedControl'
import { HStack, VStack } from '@astryxdesign/core/Stack'
import { Text } from '@astryxdesign/core/Text'
import { TextArea } from '@astryxdesign/core/TextArea'
import { TextInput } from '@astryxdesign/core/TextInput'
import type { ISODateString } from '@astryxdesign/core/utils'
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useDeferredValue, useEffect, useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { api } from '../api'
import { DataTable } from '../components/DataTable'
import { plural, sentence, SOURCE, time } from '../components/format'
import { JobTable } from '../components/JobTable'
import { Empty, ErrorNote, Fields, Loaded, Note, Page, Panel, Pick } from '../components/ui'
import type { Job, SearchRun } from '../types'
import { useRun } from './Dashboard'

const SIZE = 50
const NO_FILTERS = { q: '', role: '', location: '', work_mode: '', max_years: '', min_score: '', source: '', flag: '', show_old: '' }
type Filters = typeof NO_FILTERS

export default function Jobs() {
  const [params] = useSearchParams()
  const [f, setF] = useState<Filters>({ ...NO_FILTERS, q: params.get('q') ?? '', min_score: params.get('min') ?? '' })
  const [sort, setSort] = useState('score'), [page, setPage] = useState(1)
  const [adding, setAdding] = useState(false)
  const set = (v: Partial<Filters>) => { setF(x => ({ ...x, ...v })); setPage(1) }
  useEffect(() => { const q = params.get('q'); if (q !== null) { setF({ ...NO_FILTERS, q }); setPage(1) } }, [params])
  const { run, busy, error } = useRun()
  const sent = useDeferredValue(f)
  const ranked = useQuery({ queryKey: ['jobs', 'ranked'], queryFn: () => api.get<Job[]>('/jobs/ranked') })
  const all = useQuery({ queryKey: ['jobs', sent, sort, page], placeholderData: keepPreviousData, queryFn: () => api.get<{ total: number; jobs: Job[] }>(`/jobs?${new URLSearchParams({ ...Object.fromEntries(Object.entries(sent).filter(([, v]) => v)), sort, limit: String(SIZE), offset: String((page - 1) * SIZE) })}`) })
  const searches = useQuery({ queryKey: ['searches'], queryFn: () => api.get<SearchRun[]>('/searches') })
  const pick = ranked.data?.filter(j => j.score >= 60 && !j.application_status).slice(0, 3) ?? []
  const closer = searches.data?.[0]?.summary.closer_titles ?? []
  const filtered = Object.values(f).some(Boolean)
  return <Page title="Discover Jobs" lead="Searches company job boards and your Gmail job alerts, then scores each job against your profile." actions={<><Button label="Add a job" onClick={() => setAdding(true)} /><Button variant="primary" label="Find new jobs" isDisabled={busy} onClick={run} /></>}>
    <ErrorNote error={error} />
    {closer.length > 0 && <Note title="Fewer than 10 jobs matched" action={<Button label="Edit target roles" href="/app/profile?tab=jobs" />}>{`Your cities also have openings called ${closer.join(' and ')}. Add ${closer.length > 1 ? 'them' : 'it'} to your target roles if ${closer.length > 1 ? 'they suit' : 'it suits'} you.`}</Note>}
    <Panel title="Today’s list" flush action={pick.length > 0 && <Text color="secondary">Suggested: {pick.map(p => p.number).join(', ')}</Text>}><Loaded query={ranked}>{jobs => <JobTable numbered label="Today’s list" jobs={jobs} empty={<Empty title="No list for today yet">Your next search makes it, with the 10 best matches.</Empty>} />}</Loaded></Panel>
    <Panel title="All jobs" flush action={<Pick label="Sort by" hideLabel width={210} value={sort} onChange={v => { setSort(v); setPage(1) }} options={[['score', 'Best match first'], ['posted', 'Newest posting first'], ['found', 'Recently found first'], ['company', 'Company A to Z']]} />}>
      <VStack gap={3} className="border-b border-border bg-body/60 p-4">
        <Fields max={4}>
          <TextInput label="Search" startIcon="search" hasClear placeholder="Title, company or city" value={f.q} onChange={q => set({ q })} />
          <TextInput label="Role" hasClear placeholder="For example, backend" value={f.role} onChange={role => set({ role })} />
          <TextInput label="Location" hasClear placeholder="For example, Pune" value={f.location} onChange={location => set({ location })} />
          <Pick label="Work mode" value={f.work_mode} onChange={work_mode => set({ work_mode })} options={[['', 'Any'], ['remote', 'Remote'], ['hybrid', 'Hybrid'], ['office', 'Office'], ['unstated', 'Not stated']]} />
          <Pick label="Experience asked for" value={f.max_years} onChange={max_years => set({ max_years })} options={[['', 'Any'], ['0', 'None needed, or not stated'], ['1', 'Up to 1 year'], ['2', 'Up to 2 years'], ['3', 'Up to 3 years'], ['5', 'Up to 5 years']]} />
          <Pick label="Match score" value={f.min_score} onChange={min_score => set({ min_score })} options={[['', 'Any'], ['50', '50 or more'], ['60', '60 or more'], ['70', '70 or more']]} />
          <Pick label="Source" value={f.source} onChange={source => set({ source })} options={[['', 'Any'], ...Object.entries(SOURCE)]} />
          <Pick label="Flag" value={f.flag} onChange={flag => set({ flag })} options={[['', 'Any'], ...['STRETCH', 'APPLY BY HAND', 'NEEDS YOU', 'SCAM RISK', 'ALREADY APPLIED', 'OLD'].map(x => [x, sentence(x)] as const)]} />
        </Fields>
        <HStack justify="between" align="center" gap={3} wrap="wrap"><CheckboxInput label="Include old postings" value={f.show_old === 'true'} onChange={on => set({ show_old: on ? 'true' : '' })} />{filtered && <Button size="sm" variant="ghost" label="Clear filters" onClick={() => set(NO_FILTERS)} />}</HStack>
      </VStack>
      <Loaded query={all}>{d => <><JobTable label="All jobs" jobs={d.jobs} empty={filtered ? <Empty title="No jobs match these filters" action={<Button label="Clear filters" onClick={() => set(NO_FILTERS)} />} /> : <Empty title="No jobs yet">Find new jobs, or add one yourself.</Empty>} />
        {d.total > 0 && <HStack justify="between" align="center" gap={3} wrap="wrap" className="border-t border-border px-4 py-2"><Text color="secondary">{plural(d.total, 'job')}</Text>{d.total > SIZE && <Pagination page={page} onChange={setPage} totalItems={d.total} pageSize={SIZE} />}</HStack>}</>}</Loaded>
    </Panel>
    <Panel title="Search history" flush><Loaded query={searches}>{list => list.length ? <DataTable label="Search history" rows={list} rowKey={s => s.id} columns={[
      { key: 'when', header: 'When', width: { grow: 1.4, min: 150 }, cell: s => <><Text>{time(s.started_at)}</Text>{s.status !== 'DONE' && <Text display="block" color="secondary">{s.status === 'RUNNING' ? 'Running' : 'Stopped early'}</Text>}</> },
      { key: 'checked', header: 'Companies', align: 'end', width: { grow: 1, min: 100 }, cell: s => s.summary.checked },
      { key: 'listed', header: 'Jobs read', align: 'end', width: { grow: 1, min: 90 }, cell: s => s.summary.listed?.toLocaleString('en-IN') },
      { key: 'title', header: 'Title fits', align: 'end', width: { grow: 1, min: 90 }, cell: s => s.summary.title_matches?.toLocaleString('en-IN') },
      { key: 'place', header: 'City fits', align: 'end', width: { grow: 1, min: 90 }, cell: s => s.summary.place_matches },
      { key: 'old', header: 'Too old', align: 'end', width: { grow: 1, min: 80 }, cell: s => s.summary.dropped_old },
      { key: 'matches', header: 'Matches', align: 'end', width: { grow: 1, min: 90 }, cell: s => s.summary.matches },
      { key: 'new', header: 'New', align: 'end', width: { grow: 1, min: 70 }, cell: s => s.summary.new },
      { key: 'failed', header: 'Couldn’t check', width: { grow: 2, min: 170 }, cell: s => s.summary.failed?.length ? <Collapsible defaultIsOpen={false} trigger={plural(s.summary.failed.length, 'company', 'companies')}>{s.summary.failed.map(x => <Text key={x.company} as="p" type="supporting" color="secondary">{x.company}: {x.error}</Text>)}</Collapsible> : <Text color="secondary">None</Text> },
    ]} phone={s => ({ label: time(s.started_at), description: <Text color="secondary">{plural(s.summary.checked ?? 0, 'company', 'companies')} checked, {plural(s.summary.matches ?? 0, 'match', 'matches')}, {s.summary.new ?? 0} new, {s.summary.failed?.length ?? 0} couldn’t be checked</Text> })} /> : <Empty title="No searches yet" />}</Loaded></Panel>
    {adding && <AddJob onClose={() => setAdding(false)} />}
  </Page>
}

const BLANK = { source: 'manual', company: '', company_slug: '', external_id: '', title: '', location: '', work_mode: null as string | null, posted_at: null as string | null, url: '', apply_url: '', description: '', salary: null as string | null }
type Draft = typeof BLANK & { note?: string }

function AddJob({ onClose }: { onClose: () => void }) {
  const client = useQueryClient(), navigate = useNavigate()
  const [mode, setMode] = useState('url')
  const [input, setInput] = useState('')
  const [job, setJob] = useState<Draft | null>(null)
  const read = useMutation({ mutationFn: (file?: File) => (file ? api.upload<Draft>('/jobs/read-image', file) : mode === 'url' ? api.post<Draft>('/jobs/read-url', { url: input }) : api.post<Draft>('/jobs/read-text', { text: input })), onSuccess: setJob })
  const save = useMutation({ meta: { done: 'Job saved and scored' }, mutationFn: ({ note: _, ...j }: Draft) => api.post<Job>('/jobs', j), onSuccess: j => { client.invalidateQueries(); navigate(`/app/jobs/${j.id}`) } })
  const set = (v: Partial<Draft>) => setJob(j => ({ ...j!, ...v }))
  return <Dialog isOpen onOpenChange={open => !open && onClose()} purpose="form" width={680} maxHeight="88dvh">
    <DialogHeader title="Add a job" subtitle={job ? 'Check the details before saving.' : 'From a link, its text or a screenshot.'} onOpenChange={onClose} />
    {!job ? <VStack gap={4}>
      <SegmentedControl label="Add from" value={mode} onChange={v => { setMode(v); setInput(''); read.reset() }}><SegmentedControlItem value="url" label="Link" /><SegmentedControlItem value="text" label="Text" /><SegmentedControlItem value="image" label="Screenshot" /></SegmentedControl>
      {mode === 'url' && <TextInput type="url" label="Link to the job" description="LinkedIn and Naukri links are saved but never opened. You paste the description yourself." value={input} onChange={setInput} placeholder="https://" />}
      {mode === 'text' && <TextArea label="Job description or post" rows={10} value={input} onChange={setInput} />}
      {mode === 'image' && <FileInput mode="dropzone" label="Screenshot" description="PNG, JPG or WebP, up to 8 MB" accept="image/png,image/jpeg,image/webp" maxSize={8 * 1024 * 1024} isLoading={read.isPending} value={null} onChange={v => v && !Array.isArray(v) && read.mutate(v)} />}
      <ErrorNote error={read.error} />
      <HStack gap={2}>{mode !== 'image' && <Button variant="primary" label="Read it" isLoading={read.isPending} isDisabled={input.trim().length < (mode === 'text' ? 20 : 4)} onClick={() => read.mutate(undefined)} />}<Button variant="ghost" label="Type it in instead" onClick={() => setJob(BLANK)} /></HStack>
    </VStack> : <form onSubmit={e => { e.preventDefault(); save.mutate(job) }}><VStack gap={4}>
      {job.note && <Note tone="plain" title={job.note} />}
      <Fields max={2}>
        <TextInput isRequired label="Job title" value={job.title} onChange={title => set({ title })} /><TextInput isRequired label="Company" value={job.company} onChange={company => set({ company })} />
        <TextInput label="City" value={job.location} onChange={location => set({ location })} /><Pick label="Work mode" value={job.work_mode ?? ''} onChange={v => set({ work_mode: v || null })} options={[['', 'Not stated'], ['office', 'Office'], ['hybrid', 'Hybrid'], ['remote', 'Remote']]} />
        <DateInput label="Posted on" description="Leave empty if you don’t know" hasClear max={new Date().toLocaleDateString('en-CA') as ISODateString} value={(job.posted_at?.slice(0, 10) || undefined) as ISODateString | undefined} onChange={v => set({ posted_at: v ?? null })} /><TextInput label="Salary" description="Only if it’s shown" value={job.salary ?? ''} onChange={v => set({ salary: v || null })} />
      </Fields>
      <TextInput label="Application form link" description="Only the employer’s own form. Empty means you apply by hand." value={job.apply_url} onChange={apply_url => set({ apply_url })} />
      <TextArea label="Full job description" rows={9} value={job.description} onChange={description => set({ description })} />
      <ErrorNote error={save.error} /><HStack gap={2}><Button type="submit" variant="primary" label="Save and score" isLoading={save.isPending} isDisabled={!job.title.trim() || !job.company.trim()} /><Button variant="ghost" label="Back" onClick={() => setJob(null)} /></HStack>
    </VStack></form>}
  </Dialog>
}
