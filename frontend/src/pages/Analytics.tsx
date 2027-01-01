import { useQuery } from '@tanstack/react-query'
import { api } from '../api'
import { Columns, Rows } from '../components/charts'
import { Card, Empty, Loaded, Page, SOURCE } from '../components/ui'
import type { Analytics as Data } from '../types'

const week = (v: string) => new Date(v + 'T00:00').toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })
export default function Analytics() {
  const q = useQuery({ queryKey: ['analytics'], queryFn: () => api.get<Data>('/analytics') })
  return <Page title="Analytics" lead="Counted from your tracker. Nothing here is estimated.">
    <Loaded query={q}>{d => { const r = d.honest_report; return <>
      <Card title="Honest report">{r.ready ? <div className="max-w-[70ch] space-y-1"><p>{r.sent} applications, {r.replies} replies.{r.answered?.length ? ` Replies came from: ${r.answered.join(', ')}.` : ''}{r.most_missing ? ` The requirement you were missing most: ${r.most_missing}.` : ''}</p><p><b>Change next week:</b> {r.change}</p></div> : <p>{r.message}</p>}</Card>
      <div className="grid gap-5 lg:grid-cols-2">
        <Card title="From found to offer">{d.totals.jobs ? <Rows data={d.funnel} label="stage" value="count" name="Jobs" /> : <p className="text-soft">No jobs yet.</p>}</Card>
        <Card title="Applications per week">{d.totals.submitted ? <Columns data={d.per_week} x="week" y="applications" name="Applications" format={week} /> : <p className="text-soft">Nothing submitted yet.</p>}</Card>
        <Card title="Jobs by score">{d.totals.jobs ? <Rows data={d.score_bands} label="band" value="count" name="Jobs" /> : <p className="text-soft">No jobs yet.</p>}</Card>
        <Card title="Jobs by source">{d.jobs_by_source.length ? <Rows data={d.jobs_by_source.map(s => ({ ...s, name: SOURCE[s.name] ?? s.name }))} label="name" value="count" name="Jobs" /> : <p className="text-soft">No jobs yet.</p>}</Card>
        <Card title="Replies by source" pad={false}>{d.sent_by_source.length ? <table className="table"><thead><tr><th>Source</th><th>Sent</th><th>Replies</th></tr></thead><tbody>{d.sent_by_source.map(s => <tr key={s.name}><td>{SOURCE[s.name] ?? s.name}</td><td>{s.sent}</td><td>{s.replies}</td></tr>)}</tbody></table> : <Empty>Nothing submitted yet.</Empty>}</Card>
        <Card title="Skills most often missing where you applied">{d.missing_skills.length ? <Rows data={d.missing_skills} label="skill" value="count" name="Applications" /> : <p className="text-soft">Nothing to show yet.</p>}</Card>
      </div></> }}</Loaded>
  </Page>
}
