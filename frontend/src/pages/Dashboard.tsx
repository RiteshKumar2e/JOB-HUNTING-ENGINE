import { useMutation, useQuery } from '@tanstack/react-query'
import { Link } from 'react-router-dom'
import { api } from '../api'
import { useTasks } from '../components/tasks'
import { Button, Card, day, Empty, ErrorNote, Loaded, Page, Score, Status, time } from '../components/ui'
import type { Brief, Dashboard as Data } from '../types'

export function useRun() {
  const { watch, running } = useTasks()
  const m = useMutation({ mutationFn: () => api.post<{ task_id: number }>('/commands', { text: 'RUN' }), onSuccess: r => watch(r.task_id) })
  return { run: () => m.mutate(), busy: m.isPending || !!running, error: m.error }
}

const Figure = ({ label, value, note, to }: { label: string; value: string | number; note: string; to: string }) => (
  <Link to={to} className="block border-line px-4 py-3 hover:bg-sunk/50 [&:not(:first-child)]:border-l max-md:[&:nth-child(odd)]:border-l-0 max-md:[&:nth-child(n+3)]:border-t"><div className="text-sm text-soft">{label}</div><div className="num font-serif text-[28px] leading-tight font-semibold">{value}</div><div className="text-[13px] text-soft">{note}</div></Link>
)
const List = ({ items, empty, meta }: { items: Brief[]; empty: string; meta: (b: Brief) => string }) => items.length
  ? <ul className="divide-y divide-line/70">{items.slice(0, 6).map(b => <li key={b.id} className="flex items-baseline justify-between gap-3 px-4 py-2"><Link className="link min-w-0 truncate" to={`/tracker/${b.id}`}>{b.title}, {b.company}</Link><span className="shrink-0 text-sm text-soft">{meta(b)}</span></li>)}</ul> : <Empty>{empty}</Empty>

export default function Dashboard() {
  const q = useQuery({ queryKey: ['dashboard'], queryFn: () => api.get<Data>('/dashboard') })
  const { run, busy, error } = useRun()
  return <Loaded query={q}>{d => {
    const missing = d.setup.checklist.filter(c => !c.done), s = d.last_search
    return <Page title="Dashboard" lead={s ? `Last search ${time(s.started_at)}: ${s.summary.checked ?? 0} companies checked, ${s.summary.matches ?? 0} matches, ${s.summary.dropped_old ?? 0} dropped as old.` : 'No search has run yet.'} actions={<Button kind="primary" disabled={busy || !d.setup.confirmed} onClick={run}>Find new jobs</Button>}>
      <ErrorNote error={error} />
      {!d.setup.confirmed && <Card title="Finish setup"><p className="mb-3">Searching starts once your profile is complete and you’ve confirmed that every line is true.</p>{missing.length > 0 && <p className="mb-3 text-soft">Still missing: {missing.map(m => m.label + (m.blocking ? ' (needed to start)' : '')).join(', ')}.</p>}<Link className="link font-semibold" to="/profile">Open Master Profile</Link></Card>}
      <div className="grid grid-cols-2 overflow-hidden rounded-md border border-line bg-card md:grid-cols-3 xl:grid-cols-6">
        <Figure label="New today" value={d.new_today} note={`${d.totals.jobs} jobs in all`} to="/jobs" /><Figure label="Strong matches" value={d.totals.high_match} note="Score 70 or more" to="/jobs?min=70" />
        <Figure label="Prepared" value={d.totals.prepared} note={`${d.prepared_today} of ${d.daily_limit} today`} to="/prepare" /><Figure label="Submitted" value={d.totals.submitted} note={`${d.tracker.applied_this_week.length} this week`} to="/tracker" />
        <Figure label="Follow-ups due" value={d.tracker.follow_ups_due.length} note={`${d.tracker.upcoming_follow_ups.length} coming up`} to="/tracker" /><Figure label="Interviews" value={d.totals.interviews} note={d.totals.reply_rate === null ? 'No applications yet' : `${d.totals.reply_rate}% got a reply`} to="/analytics" />
      </div>
      <div className="grid gap-5 xl:grid-cols-[3fr_2fr]">
        <Card title="Best open matches" pad={false} action={<Link className="link" to="/jobs">All jobs</Link>}>
          {d.top_jobs.length ? <table className="table"><tbody>{d.top_jobs.map(j => <tr key={j.id}><td className="w-14"><Score value={j.score} /></td><td><Link className="link font-semibold" to={`/jobs/${j.id}`}>{j.title}</Link><div className="text-soft">{j.company}, {j.location || 'city not stated'}</div></td><td className="text-soft">{j.breakdown.gap ? `Missing ${j.breakdown.gap}` : 'No missing skills'}</td></tr>)}</tbody></table> : <Empty>No open job scores 60 or more. {d.setup.confirmed ? 'Run a search to look for new ones.' : ''}</Empty>}
        </Card>
        <div className="space-y-5">
          <Card title="Waiting for you" pad={false}>{d.needs_you.length ? <ul className="divide-y divide-line/70">{d.needs_you.map(a => <li key={a.id} className="flex items-baseline justify-between gap-3 px-4 py-2"><Link className="link min-w-0 truncate" to={a.status === 'NEEDS YOU' ? `/prepare/${a.id}` : `/review/${a.id}`}>{a.title}, {a.company}</Link><Status status={a.status} /></li>)}</ul> : <Empty>Nothing needs an answer or a review.</Empty>}</Card>
          <Card title="Follow-ups" pad={false}><List items={[...d.tracker.follow_ups_due, ...d.tracker.upcoming_follow_ups]} empty="No follow-ups. They’re set 6 working days after you apply." meta={b => (d.tracker.follow_ups_due.some(x => x.id === b.id) ? 'Due now' : day(b.follow_up_at))} /></Card>
          <Card title="Interviews" pad={false}><List items={d.tracker.interviews} empty="None yet." meta={b => `Applied ${day(b.applied_at)}`} /></Card>
        </div>
      </div>
    </Page>
  }}</Loaded>
}
