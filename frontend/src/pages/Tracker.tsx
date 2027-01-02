import { Button } from '@astryxdesign/core/Button'
import { DateInput } from '@astryxdesign/core/DateInput'
import { Link } from '@astryxdesign/core/Link'
import { List, ListItem } from '@astryxdesign/core/List'
import { HStack, VStack } from '@astryxdesign/core/Stack'
import { Switch } from '@astryxdesign/core/Switch'
import type { TableSortState } from '@astryxdesign/core/Table'
import { Text } from '@astryxdesign/core/Text'
import { TextArea } from '@astryxdesign/core/TextArea'
import { TextInput } from '@astryxdesign/core/TextInput'
import type { ISODateString } from '@astryxdesign/core/utils'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import { useParams } from 'react-router-dom'
import { api } from '../api'
import { DataTable } from '../components/DataTable'
import { DraftEditor } from '../components/DraftEditor'
import { day, plural, sentence, SOURCE, time } from '../components/format'
import { SaveFile } from '../components/SaveFile'
import { Columns, Empty, ErrorNote, Fields, Loaded, Page, Panel, Pick, Status } from '../components/ui'
import type { Application, Draft, Overview } from '../types'

export default function Tracker() {
  const { id } = useParams()
  return id ? <One key={id} id={id} /> : <All />
}

const STATUSES = ['SHORTLISTED', 'PREPARED', 'NEEDS YOU', 'READY FOR REVIEW', 'SUBMITTED', 'UNDER REVIEW', 'ASSESSMENT', 'INTERVIEW', 'OFFER', 'REJECTED', 'WITHDRAWN', 'CLOSED']
/** What each sortable column compares. Empty dates go last whichever way the column is sorted. */
const SORT: Record<string, (a: Application) => string | number | null> = { role: a => a.title.toLowerCase(), status: a => STATUSES.indexOf(a.status), score: a => a.score, applied: a => a.applied_at, follow: a => (a.follow_up_done ? null : a.follow_up_at), updated: a => a.updated_at }

function All() {
  const q = useQuery({ queryKey: ['applications'], queryFn: () => api.get<Application[]>('/applications') })
  const o = useQuery({ queryKey: ['tracker'], queryFn: () => api.get<Overview>('/tracker/overview') })
  const [text, setText] = useState(''), [status, setStatus] = useState('')
  const [sort, setSort] = useState<TableSortState<string>>([{ sortKey: 'updated', direction: 'descending' }])
  const due = o.data?.follow_ups_due ?? []
  const order = (a: Application, b: Application) => {
    const { sortKey, direction } = sort[0] ?? { sortKey: 'updated', direction: 'descending' }, x = SORT[sortKey](a), y = SORT[sortKey](b)
    return x === y ? 0 : x === null ? 1 : y === null ? -1 : (x < y ? -1 : 1) * (direction === 'ascending' ? 1 : -1)
  }
  return <Page title="Tracker" lead={o.data && `${plural(o.data.applied_this_week.length, 'application')} this week, ${plural(due.length, 'follow-up')} due, ${o.data.replies_waiting.length} waiting for a reply, ${plural(o.data.interviews.length, 'interview')}.`} actions={<SaveFile name="tracker.xlsx" label="Download Excel" />}>
    {due.length > 0 && <Panel title="Follow up today" flush><List hasDividers>{due.map(b => <ListItem key={b.id} label={b.title} description={`${b.company}, applied ${day(b.applied_at)}`} endContent={<Button size="sm" label="Write the follow-up" href={`/app/tracker/${b.id}`} />} />)}</List></Panel>}
    <Panel flush>
      <HStack gap={3} wrap="wrap" align="end" className="border-b border-border p-4"><TextInput label="Search applications" isLabelHidden startIcon="search" hasClear width={280} placeholder="Role, company or recruiter" value={text} onChange={setText} /><Pick label="Status" hideLabel width={200} value={status} onChange={setStatus} options={[['', 'Any status'], ...STATUSES.map(s => [s, sentence(s)] as const)]} /></HStack>
      <Loaded query={q}>{all => {
        const rows = all.filter(a => (!status || a.status === status) && `${a.title} ${a.company} ${a.recruiter}`.toLowerCase().includes(text.trim().toLowerCase())).sort(order)
        if (!rows.length) return all.length ? <Empty title="Nothing matches these filters" action={<Button label="Clear filters" onClick={() => { setText(''); setStatus('') }} />} /> : <Empty title="No applications yet" action={<Button label="Discover jobs" href="/app/jobs" />}>Shortlist or prepare a job to start one.</Empty>
        const role = (a: Application) => <Link href={`/app/tracker/${a.id}`} weight="semibold">{a.title}</Link>
        const follow = (a: Application) => (a.follow_up_done ? 'Done' : day(a.follow_up_at) || '–')
        return <DataTable label="Applications" rows={rows} rowKey={a => a.id} sort={sort} onSort={setSort} columns={[
          { key: 'role', header: 'Role', sortable: true, width: { grow: 2.4, min: 210 }, cell: a => <VStack gap={0.5}>{role(a)}<Text color="secondary">{a.company}</Text></VStack> },
          { key: 'status', header: 'Status', sortable: true, width: { grow: 1.5, min: 150 }, cell: a => <Status status={a.status} /> },
          { key: 'score', header: 'Match', sortable: true, align: 'end', width: 94, cell: a => Math.round(a.score) },
          { key: 'source', header: 'Source', width: { grow: 1.2, min: 120 }, cell: a => SOURCE[a.source] },
          { key: 'applied', header: 'Applied', sortable: true, width: 124, cell: a => day(a.applied_at) || '–' },
          { key: 'follow', header: 'Follow up', sortable: true, width: 130, cell: follow },
          { key: 'recruiter', header: 'Recruiter', width: { grow: 1.1, min: 110 }, cell: a => a.recruiter || '–' },
          { key: 'resume', header: 'Resume', width: 88, cell: a => a.resume_id ? <Link href={`/app/resumes/${a.resume_id}`}>v{a.resume_version}</Link> : '–' },
        ]} phone={a => ({ label: role(a), description: <VStack gap={1}><Text color="secondary">{a.company}{a.applied_at && `, applied ${day(a.applied_at)}`}</Text><Status status={a.status} />{a.follow_up_at && <Text color="secondary">Follow up: {follow(a)}</Text>}</VStack> })} />
      }}</Loaded></Panel>
  </Page>
}

function One({ id }: { id: string }) {
  const client = useQueryClient()
  const q = useQuery({ queryKey: ['application', id], queryFn: () => api.get<Application>(`/applications/${id}`) })
  const patch = useMutation({ meta: { done: 'Saved' }, mutationFn: (v: object) => api.patch<Application>(`/applications/${id}`, v), onSuccess: () => client.invalidateQueries() })
  const write = useMutation({ mutationFn: () => api.post<Draft>(`/applications/${id}/follow-up-draft`) })
  return <Loaded query={q} rows={8}>{a => <Page title={a.title} lead={<>{a.company}. <Link href={`/app/jobs/${a.job_id}`}>View the job</Link>{a.resume_id && <> or <Link href={`/app/resumes/${a.resume_id}`}>the resume used</Link></>}</>}
    actions={<>{['PREPARED', 'NEEDS YOU'].includes(a.status) && <Button variant="primary" label="Continue preparing" href={`/app/prepare/${id}`} />}{a.status === 'READY FOR REVIEW' && <Button variant="primary" label="Open the review" href={`/app/review/${id}`} />}</>}>
    <ErrorNote error={patch.error || write.error} />
    <Columns>
      <VStack gap={5}>
        <Panel title="Status"><HStack gap={4} align="center" wrap="wrap"><Status status={a.status} />{!!a.moves?.length && <Pick label="Change status" hideLabel width={200} value="" isDisabled={patch.isPending} onChange={s => s && patch.mutate({ status: s })} options={[['', 'Change status…'], ...a.moves.map(m => [m, sentence(m)] as const)]} />}</HStack>
          {a.applied_at && <Text as="p" color="secondary">Applied {day(a.applied_at)}. {a.confirmation ? `The site said: “${a.confirmation}”` : 'Recorded by you.'}</Text>}</Panel>
        {a.applied_at && <Panel title="Follow-up"><HStack gap={4} align="end" wrap="wrap"><DateInput label="Follow up on" value={(a.follow_up_at ?? undefined) as ISODateString | undefined} onChange={v => v && patch.mutate({ follow_up_at: v })} /><div className="pb-1.5"><Switch label="Done" value={a.follow_up_done} onChange={on => patch.mutate({ follow_up_done: on })} /></div><Button label="Draft a message" isLoading={write.isPending} onClick={() => write.mutate()} /></HStack>{write.data && <DraftEditor key={write.data.id} draft={write.data} />}</Panel>}
        <Details key={a.id} a={a} save={v => patch.mutate(v)} busy={patch.isPending} />
      </VStack>
      <Panel title="History" flush>{a.events?.length ? <List hasDividers>{a.events.map((e, i) => <ListItem key={i} align="start" label={sentence(e.to_status)} description={e.note && <Text type="supporting" color="secondary">{e.note}</Text>} endContent={<Text type="supporting" color="secondary" className="whitespace-nowrap">{time(e.at)}</Text>} />)}</List> : <Empty title="No history yet" />}</Panel>
    </Columns>
  </Page>}</Loaded>
}

function Details({ a, save, busy }: { a: Application; save: (v: object) => void; busy: boolean }) {
  const [v, set] = useState({ recruiter: a.recruiter, notes: a.notes })
  const same = v.recruiter === a.recruiter && v.notes === a.notes
  return <Panel title="Recruiter and notes"><Fields max={1}><TextInput label="Recruiter" description="Name, email or phone" value={v.recruiter} onChange={recruiter => set({ ...v, recruiter })} /><TextArea label="Notes" rows={4} value={v.notes} onChange={notes => set({ ...v, notes })} /></Fields><HStack><Button variant="primary" label="Save notes" isDisabled={same} isLoading={busy} onClick={() => save(v)} /></HStack></Panel>
}
