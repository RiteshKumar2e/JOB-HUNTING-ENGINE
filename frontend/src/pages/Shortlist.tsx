import { useQuery } from '@tanstack/react-query'
import { api } from '../api'
import { JobTable, usePrepare } from '../components/JobTable'
import { Button, Card, ErrorNote, Loaded, Page } from '../components/ui'
import type { Job } from '../types'

export default function Shortlist() {
  const q = useQuery({ queryKey: ['jobs', 'shortlist'], queryFn: () => api.get<{ jobs: Job[] }>('/jobs?shortlisted=true&show_old=true&limit=200') })
  const { prepare, busy, error } = usePrepare()
  const waiting = q.data?.jobs.filter(j => (!j.application_status || j.application_status === 'SHORTLISTED') && !j.flags.includes('NEEDS YOU') && !j.flags.includes('SCAM RISK')).slice(0, 5) ?? []
  return <Page title="Shortlisted Jobs" lead="Jobs you’ve set aside. Preparing one makes its resume and answers every question on its form." actions={waiting.length > 1 && <Button kind="primary" disabled={busy} onClick={() => prepare(waiting.map(j => j.id))}>Prepare the top {waiting.length}</Button>}>
    <ErrorNote error={error} /><Card pad={false}><Loaded query={q}>{d => <JobTable jobs={d.jobs} empty="Nothing shortlisted. Use Shortlist next to any job in Job Discovery." />}</Loaded></Card>
  </Page>
}
