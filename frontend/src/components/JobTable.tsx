import { useMutation, useQueryClient } from '@tanstack/react-query'
import { Link } from 'react-router-dom'
import { api } from '../api'
import type { Job } from '../types'
import { useTasks } from './tasks'
import { ago, Button, Empty, ErrorNote, Flag, Score, Status } from './ui'

export function usePrepare() {
  const { watch, running } = useTasks()
  const m = useMutation({ mutationFn: (v: { ids: number[]; track?: string }) => api.post<{ task_id: number }>('/applications/prepare', { job_ids: v.ids, track: v.track || null }), onSuccess: r => watch(r.task_id) })
  return { prepare: (ids: number[], track?: string) => m.mutate({ ids, track }), busy: m.isPending || !!running, error: m.error }
}

export function useShortlist() {
  const client = useQueryClient()
  return useMutation({ mutationFn: (j: Job) => api.patch(`/jobs/${j.id}`, { shortlisted: !j.shortlisted }), onSuccess: () => client.invalidateQueries() })
}

export function JobTable({ jobs, empty, numbered }: { jobs: Job[]; empty: string; numbered?: boolean }) {
  const { prepare, busy, error } = usePrepare()
  const shortlist = useShortlist()
  if (!jobs.length) return <Empty>{empty}</Empty>
  return <>
    {(error || shortlist.error) && <div className="p-3"><ErrorNote error={error || shortlist.error} /></div>}
    <table className="table">
      <thead><tr>{numbered && <th>No.</th>}<th>Score</th><th>Role</th><th>City</th><th>Posted</th><th>Why it fits</th><th>Gap</th><th><span className="sr-only">Actions</span></th></tr></thead>
      <tbody>{jobs.map(j => <tr key={j.id}>
        {numbered && <td className="font-semibold">{j.number}</td>}
        <td><Score value={j.score} /></td>
        <td className="min-w-56"><Link className="link font-semibold" to={`/jobs/${j.id}`}>{j.title}</Link><div className="text-soft">{j.company}</div><div className="mt-1 flex flex-wrap gap-1">{j.application_status && !['DISCOVERED'].includes(j.application_status) && <Status status={j.application_status} />}{j.flags.map(f => <Flag key={f} flag={f} />)}</div></td>
        <td className="max-w-44">{j.location || 'Not stated'}{j.work_mode && <div className="text-soft capitalize">{j.work_mode}</div>}</td>
        <td className="whitespace-nowrap">{ago(j.posted_at)}</td>
        <td className="min-w-48 text-soft">{j.breakdown.parts?.skills.matched?.slice(0, 5).join(', ') || j.breakdown.parts?.skills.why}</td>
        <td className="min-w-32 text-soft">{j.breakdown.gap || 'None'}</td>
        <td><div className="flex flex-col items-stretch gap-1">
          {j.application_id && j.application_status && !['DISCOVERED', 'SHORTLISTED', 'CLOSED'].includes(j.application_status)
            ? <Link className="link text-center whitespace-nowrap" to={j.application_status === 'READY FOR REVIEW' ? `/review/${j.application_id}` : ['PREPARED', 'NEEDS YOU'].includes(j.application_status) ? `/prepare/${j.application_id}` : `/tracker/${j.application_id}`}>Open</Link>
            : <><Button small disabled={busy || j.flags.includes('SCAM RISK') || j.flags.includes('NEEDS YOU')} onClick={() => prepare([j.id])}>Prepare</Button><Button small kind="quiet" disabled={shortlist.isPending} onClick={() => shortlist.mutate(j)}>{j.shortlisted ? 'Remove' : 'Shortlist'}</Button></>}
        </div></td>
      </tr>)}</tbody>
    </table></>
}
