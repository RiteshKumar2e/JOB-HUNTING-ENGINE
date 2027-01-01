import { Grid } from '@astryxdesign/core/Grid'
import { Text } from '@astryxdesign/core/Text'
import { useQuery } from '@tanstack/react-query'
import type { ReactNode } from 'react'
import { api } from '../api'
import { CountBars } from '../components/CountBars'
import { TimeColumns } from '../components/TimeColumns'
import { DataTable } from '../components/DataTable'
import { plural, SOURCE } from '../components/format'
import { Empty, Loaded, Page, Panel } from '../components/ui'
import type { Analytics as Data } from '../types'

const week = (v: string) => new Date(v + 'T00:00').toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })
const Chart = ({ title, show, empty, children }: { title: string; show: boolean; empty: string; children: ReactNode }) => <Panel title={title} flush={!show}>{show ? children : <Empty title={empty} />}</Panel>

export default function Analytics() {
  const q = useQuery({ queryKey: ['analytics'], queryFn: () => api.get<Data>('/analytics') })
  return <Page title="Analytics" lead="Counted from your tracker. Nothing here is estimated.">
    <Loaded query={q}>{d => { const r = d.honest_report; return <>
      <Panel title="What’s working">{r.ready ? <><Text as="p" className="max-w-[75ch]">{plural(r.sent ?? 0, 'application')}, {plural(r.replies ?? 0, 'reply', 'replies')}.{r.answered?.length ? ` Replies came from ${r.answered.join(', ')}.` : ''}{r.most_missing ? ` The requirement you were missing most: ${r.most_missing}.` : ''}</Text><Text as="p" weight="medium">Change next week: {r.change}</Text></> : <Text as="p" color="secondary">{r.message}</Text>}</Panel>
      <Grid columns={{ minWidth: 340, max: 2 }} gap={5} align="start">
        <Chart title="From found to offer" show={d.totals.jobs > 0} empty="No jobs yet"><CountBars label="Jobs at each stage" data={d.funnel.map(f => ({ name: f.stage, count: f.count }))} /></Chart>
        <Chart title="Applications each week" show={d.totals.submitted > 0} empty="Nothing submitted yet"><TimeColumns data={d.per_week} x="week" y="applications" name="Applications" format={week} /></Chart>
        <Chart title="Jobs by match score" show={d.totals.jobs > 0} empty="No jobs yet"><CountBars label="Jobs in each score range" data={d.score_bands.map(b => ({ name: b.band, count: b.count }))} /></Chart>
        <Chart title="Jobs by source" show={d.jobs_by_source.length > 0} empty="No jobs yet"><CountBars label="Jobs from each source" data={d.jobs_by_source.map(s => ({ name: SOURCE[s.name] ?? s.name, count: s.count }))} /></Chart>
        <Panel title="Replies by source" flush>{d.sent_by_source.length ? <DataTable label="Replies by source" rows={d.sent_by_source} rowKey={s => s.name} columns={[{ key: 'name', header: 'Source', width: { grow: 2, min: 120 }, cell: s => SOURCE[s.name] ?? s.name }, { key: 'sent', header: 'Sent', align: 'end', width: 80, cell: s => s.sent }, { key: 'replies', header: 'Replies', align: 'end', width: 90, cell: s => s.replies }]} /> : <Empty title="Nothing submitted yet" />}</Panel>
        <Chart title="Skills you were missing where you applied" show={d.missing_skills.length > 0} empty="Nothing to show yet"><CountBars label="Missing skills" data={d.missing_skills.map(s => ({ name: s.skill, count: s.count }))} /></Chart>
      </Grid></> }}</Loaded>
  </Page>
}
