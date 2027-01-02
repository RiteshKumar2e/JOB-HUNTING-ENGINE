import { Button } from '@astryxdesign/core/Button'
import { Card } from '@astryxdesign/core/Card'
import { Link } from '@astryxdesign/core/Link'
import { List, ListItem } from '@astryxdesign/core/List'
import { VStack } from '@astryxdesign/core/Stack'
import { Text } from '@astryxdesign/core/Text'
import { useMutation, useQuery } from '@tanstack/react-query'
import { Link as RouterLink } from 'react-router-dom'
import { api } from '../api'
import { CountBars } from '../components/CountBars'
import { city, ago, applicationPath, day, plural, time } from '../components/format'
import { useTasks } from '../components/tasks'
import { Columns, Empty, ErrorNote, Loaded, Note, Page, Panel, Score, Status } from '../components/ui'
import type { Daily, Dashboard as Data, Job } from '../types'
import { describe, type Activity } from './Settings'

export function useRun() {
  const { watch, running } = useTasks()
  const m = useMutation({ mutationFn: () => api.post<{ task_id: number }>('/commands', { text: 'RUN' }), onSuccess: r => watch(r.task_id) })
  return { run: () => m.mutate(), busy: m.isPending || !!running, error: m.error }
}

const Figure = ({ label, value, note, to }: { label: string; value: number; note: string; to: string }) => (
  <RouterLink to={to} className="block bg-card px-4 py-3 transition-colors hover:bg-muted focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-accent">
    <Text display="block" color="secondary">{label}</Text><Text display="block" type="display-3" hasTabularNumbers className="leading-tight">{value.toLocaleString('en-IN')}</Text><Text display="block" type="supporting" color="secondary">{note}</Text>
  </RouterLink>
)

const JobRows = ({ jobs, meta }: { jobs: Job[]; meta: (j: Job) => string }) => <List hasDividers>{jobs.map(j => <ListItem key={j.id} href={`/app/jobs/${j.id}`} startContent={<Score value={j.score} />} label={<Text weight="semibold">{j.title}</Text>} description={`${j.company}, ${city(j.location)}`} endContent={<Text type="supporting" color="secondary">{meta(j)}</Text>} />)}</List>

function DailyPanel() {
  const { watch, running } = useTasks()
  const q = useQuery({ queryKey: ['daily'], queryFn: () => api.get<Daily>('/daily'), refetchInterval: 60_000 })
  const start = useMutation({ mutationFn: () => api.post<{ task_id: number }>('/daily/start', {}), onSuccess: r => watch(r.task_id) })
  return <Panel title="Daily run" action={<Button size="sm" label="Run now" isLoading={start.isPending} isDisabled={!!running || !q.data?.ready} onClick={() => start.mutate()} />}><ErrorNote error={start.error} /><Loaded query={q}>{({ on, ready, next_at, last }) => {
    const r = last?.result
    return <VStack gap={2}>
      <Text>{!on ? 'Switched off.' : !ready ? 'Starts once you confirm your profile.' : last?.status === 'RUNNING' ? 'Running now.' : `Next: ${time(next_at!)}.`} {on && ready && 'It finds jobs, prepares the best ones and fills their forms. You press Submit.'}</Text>
      {last && last.status !== 'RUNNING' && <Text color="secondary">Last run {time(last.started_at)}: {r ? `${plural(r.new, 'new job')}, ${r.prepared.length} prepared, ${plural(r.filled.length, 'form')} filled.` : `${last.error}.`}</Text>}
      {r && r.problems.length > 0 && <List listStyle="disc" density="compact">{r.problems.slice(0, 4).map(p => <ListItem key={p} label={p} />)}</List>}
      <Link href="/app/settings?tab=automation">Change what it does</Link>
    </VStack>
  }}</Loaded></Panel>
}

export default function Dashboard() {
  const q = useQuery({ queryKey: ['dashboard'], queryFn: () => api.get<Data>('/dashboard') })
  const recent = useQuery({ queryKey: ['jobs', 'recent'], queryFn: () => api.get<{ jobs: Job[] }>('/jobs?sort=found&limit=5') })
  const activity = useQuery({ queryKey: ['audit', 8], queryFn: () => api.get<Activity[]>('/audit?limit=8') })
  const { run, busy, error } = useRun()
  const s = q.data?.last_search
  return <Page title="Overview" lead={s ? `Last search ${time(s.started_at)}: ${plural(s.summary.checked ?? 0, 'company', 'companies')} checked, ${plural(s.summary.matches ?? 0, 'match', 'matches')}.` : q.data && 'No search has run yet.'} actions={<Button variant="primary" label="Find new jobs" isDisabled={busy || !q.data?.setup.confirmed} onClick={run} />}>
    <ErrorNote error={error} />
    <Loaded query={q}>{d => {
      const missing = d.setup.checklist.filter(c => !c.done), due = d.tracker.follow_ups_due, follow = [...due, ...d.tracker.upcoming_follow_ups].slice(0, 6)
      return <>
        {!d.setup.confirmed && <Note title="Finish your profile to start searching" action={<Button label="Open Master Profile" href="/app/profile" />}>{missing.length ? `Still missing: ${missing.map(m => m.label + (m.blocking ? ' (needed)' : '')).join(', ')}.` : 'Everything is filled in. Confirm that every line is true.'}</Note>}
        <Card padding={0} className="grid grid-cols-2 gap-px overflow-hidden bg-border! md:grid-cols-3 xl:grid-cols-6">
          <Figure label="New today" value={d.new_today} note={`${plural(d.totals.jobs, 'job')} in all`} to="/app/jobs" /><Figure label="Strong matches" value={d.totals.high_match} note="Score 70 or more" to="/app/jobs?min=70" />
          <Figure label="Prepared" value={d.totals.prepared} note={`${d.prepared_today} of ${d.daily_limit} today`} to="/app/applications" /><Figure label="Submitted" value={d.totals.submitted} note={`${d.tracker.applied_this_week.length} this week`} to="/app/tracker" />
          <Figure label="Follow-ups due" value={due.length} note={`${d.tracker.upcoming_follow_ups.length} coming up`} to="/app/tracker" /><Figure label="Interviews" value={d.totals.interviews} note={d.totals.reply_rate === null ? 'No applications yet' : `${d.totals.reply_rate}% got a reply`} to="/app/analytics" />
        </Card>
        <Columns>
          <VStack gap={5}>
            <Panel title="Best matches" flush action={<Link href="/app/jobs">All jobs</Link>}>{d.top_jobs.length ? <JobRows jobs={d.top_jobs} meta={j => (j.breakdown.gap ? `Missing ${j.breakdown.gap}` : 'No missing skills')} /> : <Empty title="No open job scores 60 or more">{d.setup.confirmed ? 'Run a search to look for new ones.' : 'Confirm your profile, then run a search.'}</Empty>}</Panel>
            <Panel title="Recently found" flush><Loaded query={recent}>{r => r.jobs.length ? <JobRows jobs={r.jobs} meta={j => (j.posted_at ? `Posted ${ago(j.posted_at).toLowerCase()}` : 'Date not known')} /> : <Empty title="No jobs yet">Your searches and Gmail alerts fill this list.</Empty>}</Loaded></Panel>
          </VStack>
          <VStack gap={5}>
            <DailyPanel />
            <Panel title="Waiting for you" flush>{d.needs_you.length ? <List hasDividers>{d.needs_you.map(a => <ListItem key={a.id} href={applicationPath(a.id, a.status)} label={a.title} description={a.company} endContent={<Status status={a.status} />} />)}</List> : <Empty title="Nothing needs you right now">Questions and filled forms appear here.</Empty>}</Panel>
            <Panel title="Application pipeline">{d.totals.jobs ? <CountBars label="Jobs at each stage" data={d.funnel.map(f => ({ name: f.stage, count: f.count }))} /> : <Text color="secondary">It fills in after your first search.</Text>}</Panel>
            <Panel title="Follow-ups" flush>{follow.length ? <List hasDividers>{follow.map(b => <ListItem key={b.id} href={`/app/tracker/${b.id}`} label={b.title} description={b.company} endContent={due.some(x => x.id === b.id) ? <Text weight="medium" color="accent">Due now</Text> : <Text color="secondary">{day(b.follow_up_at)}</Text>} />)}</List> : <Empty title="No follow-ups yet">Each one is set 6 working days after you apply.</Empty>}</Panel>
            <Panel title="Recent activity" flush><Loaded query={activity}>{l => l.length ? <List density="compact">{l.map(a => <ListItem key={a.id} label={describe(a)} endContent={<Text type="supporting" color="secondary">{time(a.at)}</Text>} />)}</List> : <Empty title="Nothing has happened yet" />}</Loaded></Panel>
          </VStack>
        </Columns>
      </>
    }}</Loaded>
  </Page>
}
