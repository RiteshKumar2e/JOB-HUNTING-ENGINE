import { Button } from '@astryxdesign/core/Button'
import { Link } from '@astryxdesign/core/Link'
import { VStack } from '@astryxdesign/core/Stack'
import { Tab, TabList } from '@astryxdesign/core/TabList'
import { Text } from '@astryxdesign/core/Text'
import { useQuery } from '@tanstack/react-query'
import { useSearchParams } from 'react-router-dom'
import { api } from '../api'
import { DataTable } from '../components/DataTable'
import { ago, applicationPath, plural } from '../components/format'
import { Empty, Loaded, Page, Panel, Status } from '../components/ui'
import type { Application } from '../types'

const TABS = { preparing: ['NEEDS YOU', 'PREPARED'], review: ['READY FOR REVIEW'] }

/** Applications in progress: being prepared, or filled and waiting for approval. Sent ones live in the tracker. */
export default function Applications() {
  const [params, setParams] = useSearchParams()
  const tab = params.get('tab') === 'review' ? 'review' : 'preparing'
  const q = useQuery({ queryKey: ['applications'], queryFn: () => api.get<Application[]>('/applications') })
  const count = (t: keyof typeof TABS) => q.data?.filter(a => TABS[t].includes(a.status)).length
  return <Page title="Applications" lead="Prepare your answers, let JobHunt fill the form, then review it. Nothing is sent until you approve it.">
    <TabList value={tab} onChange={t => setParams(t === 'review' ? { tab: 'review' } : {}, { replace: true })} hasDivider><Tab value="preparing" label={`Preparing${count('preparing') ? ` (${count('preparing')})` : ''}`} /><Tab value="review" label={`Ready for review${count('review') ? ` (${count('review')})` : ''}`} /></TabList>
    <Panel flush><Loaded query={q}>{all => {
      const rows = all.filter(a => TABS[tab].includes(a.status)), need = (a: Application) => a.fields.filter(f => f.status === 'NEEDS YOU').length
      const waiting = (a: Application) => (a.status === 'READY FOR REVIEW' ? 'Your approval' : need(a) ? plural(need(a), 'question') : 'Nothing')
      const role = (a: Application) => <Link href={applicationPath(a.id, a.status)} weight="semibold">{a.title}</Link>
      if (!rows.length) return tab === 'review' ? <Empty title="No form is waiting for review">Fill one from Preparing and it appears here.</Empty> : <Empty title="Nothing in preparation" action={<Button label="Discover jobs" href="/app/jobs" />}>Open a job and choose Prepare application.</Empty>
      return <DataTable label="Applications in progress" rows={rows} rowKey={a => a.id} columns={[
        { key: 'role', header: 'Role', width: { grow: 3, min: 220 }, cell: a => <VStack gap={0.5}>{role(a)}<Text color="secondary">{a.company}</Text></VStack> },
        { key: 'status', header: 'Status', width: { grow: 1, min: 150 }, cell: a => <Status status={a.status} /> },
        { key: 'waiting', header: 'Waiting on', width: { grow: 1, min: 120 }, cell: waiting },
        { key: 'route', header: 'How', width: { grow: 1, min: 130 }, cell: a => (a.route === 'FORM' ? 'Form filling' : 'Apply by hand') },
        { key: 'resume', header: 'Resume', width: 110, cell: a => a.resume_id ? <Link href={`/app/resumes/${a.resume_id}`}>Version {a.resume_version}</Link> : 'None' },
        { key: 'updated', header: 'Updated', width: 120, cell: a => ago(a.updated_at) },
      ]} phone={a => ({ label: role(a), description: <VStack gap={1}><Text color="secondary">{a.company}. Waiting on: {waiting(a).toLowerCase()}</Text><Status status={a.status} /></VStack> })} />
    }}</Loaded></Panel>
  </Page>
}
