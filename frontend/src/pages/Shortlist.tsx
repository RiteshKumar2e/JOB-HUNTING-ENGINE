import { Button } from '@astryxdesign/core/Button'
import { useQuery } from '@tanstack/react-query'
import { api } from '../api'
import { isStarted, JobTable, usePrepare } from '../components/JobTable'
import { Empty, ErrorNote, Loaded, Page, Panel } from '../components/ui'
import type { Job } from '../types'

export default function Shortlist() {
  const q = useQuery({ queryKey: ['jobs', 'shortlist'], queryFn: () => api.get<{ jobs: Job[] }>('/jobs?shortlisted=true&show_old=true&limit=200') })
  const { prepare, busy, error } = usePrepare()
  const waiting = q.data?.jobs.filter(j => !isStarted(j) && !j.flags.includes('NEEDS YOU') && !j.flags.includes('SCAM RISK')).slice(0, 5) ?? []
  return <Page title="Shortlisted" lead="Jobs you’ve set aside. Preparing one makes its resume and answers the questions on its form." actions={waiting.length > 1 && <Button variant="primary" label={`Prepare the top ${waiting.length}`} isDisabled={busy} onClick={() => prepare(waiting.map(j => j.id))} />}>
    <ErrorNote error={error} /><Panel flush><Loaded query={q}>{d => <JobTable label="Shortlisted jobs" jobs={d.jobs} empty={<Empty title="Nothing shortlisted" action={<Button label="Discover jobs" href="/app/jobs" />}>Use the bookmark beside any job to keep it here.</Empty>} />}</Loaded></Panel>
  </Page>
}
