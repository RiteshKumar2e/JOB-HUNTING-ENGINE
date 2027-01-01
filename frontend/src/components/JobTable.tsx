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
import { ago, applicationPath, sentence } from './format'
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
  const tags = (j: Job) => (isStarted(j) || j.flags.length > 0) && <HStack gap={1} wrap="wrap" align="center">{isStarted(j) && <Status status={j.application_status!} />}{j.flags.map(f => <Flag key={f} flag={f} />)}</HStack>
  const place = (j: Job) => [j.location || 'City not stated', j.work_mode && sentence(j.work_mode)].filter(Boolean).join(', ')
  const actions = (j: Job) => isStarted(j) ? <Button size="sm" label="Open" href={applicationPath(j.application_id!, j.application_status)} /> : <HStack gap={1} align="center">
    <Button size="sm" label="Prepare" isDisabled={busy || j.flags.includes('SCAM RISK') || j.flags.includes('NEEDS YOU')} onClick={() => prepare([j.id])} />
    <IconButton size="sm" variant="ghost" label={`${j.shortlisted ? 'Remove from shortlist' : 'Shortlist'}: ${j.title}`} tooltip={j.shortlisted ? 'Remove from shortlist' : 'Shortlist'} isDisabled={shortlist.isPending} icon={<Icon icon={j.shortlisted ? BookmarkCheck : Bookmark} size="sm" color={j.shortlisted ? 'accent' : 'secondary'} />} onClick={() => shortlist.mutate(j)} />
  </HStack>
  const columns: Column<Job>[] = [
    ...(numbered ? [{ key: 'number', header: 'No.', width: 56, cell: (j: Job) => <Text weight="semibold">{j.number}</Text> }] : []),
    { key: 'score', header: 'Match', width: 80, cell: j => <Score bar value={j.score} /> },
    { key: 'role', header: 'Role', width: { grow: 3, min: 230 }, cell: j => <VStack gap={1}><Link href={`/jobs/${j.id}`} weight="semibold">{j.title}</Link><Text color="secondary">{j.company}</Text>{tags(j)}</VStack> },
    { key: 'place', header: 'Location', width: { grow: 1.5, min: 140 }, cell: j => <Text maxLines={3}>{place(j)}</Text> },
    { key: 'posted', header: 'Posted', width: 112, cell: j => ago(j.posted_at) },
    { key: 'fit', header: 'Skills you have', width: { grow: 2, min: 160 }, cell: j => <Text color="secondary">{j.breakdown.parts?.skills.matched?.slice(0, 5).join(', ') || 'None recognised'}</Text> },
    { key: 'gap', header: 'Missing', width: { grow: 1, min: 110 }, cell: j => <Text color={j.breakdown.gap ? 'primary' : 'secondary'}>{j.breakdown.gap || 'None'}</Text> },
    { key: 'actions', header: 'Actions', width: 136, cell: actions },
  ]
  return <>
    {(error || shortlist.error) && <div className="p-4"><ErrorNote error={error || shortlist.error} /></div>}
    <DataTable label={label} rows={jobs} rowKey={j => j.id} columns={columns} phone={j => ({
      start: <Score value={j.score} />,
      label: <Link href={`/jobs/${j.id}`} weight="semibold">{numbered && `${j.number}. `}{j.title}</Link>,
      description: <VStack gap={2}><Text color="secondary">{j.company}, {place(j)}. {ago(j.posted_at)}</Text>{j.breakdown.gap && <Text color="secondary">Missing: {j.breakdown.gap}</Text>}{tags(j)}{actions(j)}</VStack>,
    })} />
  </>
}
