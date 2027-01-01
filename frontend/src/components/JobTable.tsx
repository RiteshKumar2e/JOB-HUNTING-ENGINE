import { Button } from '@astryxdesign/core/Button'
import { Icon } from '@astryxdesign/core/Icon'
import { IconButton } from '@astryxdesign/core/IconButton'
import { Link } from '@astryxdesign/core/Link'
import { HStack, VStack } from '@astryxdesign/core/Stack'
import { Text } from '@astryxdesign/core/Text'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { Bookmark, BookmarkCheck } from 'lucide-react'
import type { ReactNode } from 'react'
import { api } from '../api'
import type { Job } from '../types'
import { DataTable, type Column } from './DataTable'
import { ago, applicationPath, city, sentence } from './format'
import { useTasks } from './tasks'
import { ErrorNote, Flag, Score, Status } from './ui'

export function usePrepare() {
  const { watch, running } = useTasks()
  const m = useMutation({ mutationFn: (v: { ids: number[]; track?: string }) => api.post<{ task_id: number }>('/applications/prepare', { job_ids: v.ids, track: v.track || null }), onSuccess: r => watch(r.task_id) })
  return { prepare: (ids: number[], track?: string) => m.mutate({ ids, track }), busy: m.isPending || !!running, error: m.error }
}

export function useShortlist() {
  const client = useQueryClient()
  return useMutation({ mutationFn: (j: Job) => api.patch(`/jobs/${j.id}`, { shortlisted: !j.shortlisted }), onSuccess: () => client.invalidateQueries() })
}

/** True once an application has moved past the shortlist. */
export const isStarted = (j: Job) => !!j.application_id && !!j.application_status && !['DISCOVERED', 'SHORTLISTED', 'CLOSED'].includes(j.application_status)

export function JobTable({ jobs, empty, numbered, label }: { jobs: Job[]; empty: ReactNode; numbered?: boolean; label: string }) {
  const { prepare, busy, error } = usePrepare()
  const shortlist = useShortlist()
  if (!jobs.length) return <>{empty}</>
  return <>
    {(error || shortlist.error) && <div className="p-4"><ErrorNote error={error || shortlist.error} /></div>}
    <JobList jobs={jobs} numbered={numbered} label={label} busy={busy} saving={shortlist.isPending} onPrepare={j => prepare([j.id])} onShortlist={j => shortlist.mutate(j)} />
  </>
}

/** The list itself, without any requests, so the public page can show it with demo jobs. */
export function JobList({ jobs, numbered, label, busy, saving, stacked, onPrepare, onShortlist, onOpen }: {
  jobs: Job[]; numbered?: boolean; label: string; busy?: boolean; saving?: boolean; stacked?: boolean; onPrepare: (j: Job) => void; onShortlist: (j: Job) => void; /** replaces the link to the job's page */ onOpen?: (j: Job) => void
}) {
  const open = (j: Job) => onOpen ? { onClick: () => onOpen(j) } : { href: `/app/jobs/${j.id}` }
  const tags = (j: Job) => (isStarted(j) || j.flags.length > 0) && <HStack gap={1} wrap="wrap" align="center">{isStarted(j) && <Status status={j.application_status!} />}{j.flags.map(f => <Flag key={f} flag={f} />)}</HStack>
  const place = (j: Job) => [city(j.location), j.work_mode && !j.location.toLowerCase().includes(j.work_mode) && sentence(j.work_mode)].filter(Boolean).join(', ')
  const actions = (j: Job) => isStarted(j) ? <Button size="sm" label="Open" href={applicationPath(j.application_id!, j.application_status)} /> : <HStack gap={1} align="center">
    <Button size="sm" label="Prepare" isDisabled={busy || j.flags.includes('SCAM RISK') || j.flags.includes('NEEDS YOU')} onClick={() => onPrepare(j)} />
    <IconButton size="sm" variant="ghost" label={`${j.shortlisted ? 'Remove from shortlist' : 'Shortlist'}: ${j.title}`} tooltip={j.shortlisted ? 'Remove from shortlist' : 'Shortlist'} isDisabled={saving} icon={<Icon icon={j.shortlisted ? BookmarkCheck : Bookmark} size="sm" color={j.shortlisted ? 'accent' : 'secondary'} />} onClick={() => onShortlist(j)} />
  </HStack>
  const columns: Column<Job>[] = [
    ...(numbered ? [{ key: 'number', header: 'No.', width: 60, cell: (j: Job) => <Text weight="semibold">{j.number}</Text> }] : []),
    { key: 'score', header: 'Match', width: 84, cell: j => <Score bar value={j.score} /> },
    { key: 'role', header: 'Role', width: { grow: 2.4, min: 190 }, cell: j => <VStack gap={1}><Link {...open(j)} weight="semibold">{j.title}</Link><Text color="secondary">{j.company}</Text>{tags(j)}</VStack> },
    { key: 'place', header: 'Location', width: { grow: 1.5, min: 140 }, cell: j => <VStack gap={1}><Text maxLines={3}>{place(j)}</Text><Text color="secondary">{j.posted_at ? `Posted ${ago(j.posted_at).replace(/^[TY]/, c => c.toLowerCase())}` : 'Date not known'}</Text></VStack> },
    { key: 'fit', header: 'Skills you have', width: { grow: 1.5, min: 120 }, cell: j => <Text color="secondary">{j.breakdown.parts?.skills.matched?.slice(0, 5).join(', ') || 'None recognised'}</Text> },
    { key: 'gap', header: 'Missing', width: { grow: 1.1, min: 100 }, cell: j => <Text color={j.breakdown.gap ? 'primary' : 'secondary'}>{j.breakdown.gap || 'None'}</Text> },
    { key: 'actions', header: 'Actions', width: 140, cell: actions },
  ]
  return <DataTable label={label} stacked={stacked} rows={jobs} rowKey={j => j.id} columns={columns} phone={j => ({
      start: <Score value={j.score} />,
      label: <Link {...open(j)} weight="semibold">{numbered && `${j.number}. `}{j.title}</Link>,
      description: <VStack gap={2}><Text color="secondary">{j.company}, {place(j)}. {ago(j.posted_at)}</Text>{j.breakdown.gap && <Text color="secondary">Missing: {j.breakdown.gap}</Text>}{tags(j)}{actions(j)}</VStack>,
  })} />
}
