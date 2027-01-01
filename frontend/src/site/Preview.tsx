import { List, ListItem } from '@astryxdesign/core/List'
import { Icon } from '@astryxdesign/core/Icon'
import { HStack } from '@astryxdesign/core/Stack'
import { Tab, TabList } from '@astryxdesign/core/TabList'
import { Text } from '@astryxdesign/core/Text'
import { useState, type ReactNode } from 'react'
import { Symbol } from '../brand/Logo'
import { DataTable } from '../components/DataTable'
import { JobList } from '../components/JobTable'
import { KeywordTable } from '../components/KeywordTable'
import { MatchParts, SkillGroups } from '../components/Match'
import { Panel, Score, Status, Tag } from '../components/ui'
import type { Job } from '../types'
import { demoApplications, demoChecks, demoJobs, demoKeywords } from './demo'

/** A window around the product's own components, labelled so nobody takes the examples for real jobs. */
const Frame = ({ title, children }: { title: string; children: ReactNode }) => <div className="overflow-hidden rounded-lg border border-border-strong bg-body shadow-md">
  <div className="flex items-center justify-between gap-3 border-b border-border bg-surface px-4 py-2.5"><HStack gap={2} align="center"><Symbol size={20} /><Text weight="medium">{title}</Text></HStack><Tag label="Demo data" /></div>
  {children}
</div>

/** Beside the headline: choose a job, see why it scores what it does. */
export function HeroPreview() {
  const [job, setJob] = useState(demoJobs[0])
  return <Frame title="Today’s matches"><div className="space-y-4 p-4">
    <Panel flush><List hasDividers aria-label="Demo jobs">{demoJobs.map(j => <ListItem key={j.id} onClick={() => setJob(j)} isSelected={j.id === job.id} startContent={<Score value={j.score} />} label={<Text weight="semibold">{j.title}</Text>} description={`${j.company}, ${j.location}`} />)}</List></Panel>
    <Panel title={`Why ${Math.round(job.score)}?`}><MatchParts parts={job.breakdown.parts} /></Panel>
  </div></Frame>
}

export const ApplicationList = () => <DataTable label="Demo applications" stacked rows={demoApplications} rowKey={a => a.id} columns={[]} phone={a => ({ label: <Text weight="semibold">{a.title}</Text>, description: <Text color="secondary">{a.company}. {a.next}</Text>, end: <Status status={a.status} /> })} />
export const Checks = () => <List hasDividers>{demoChecks.map(c => <ListItem key={c} startContent={<Icon icon="success" size="sm" color="success" aria-label="Passed" />} label={c} />)}</List>

export function ProductPreview() {
  const [tab, setTab] = useState('jobs'), [jobs, setJobs] = useState(demoJobs), [id, setId] = useState(1)
  const job = jobs.find(j => j.id === id)!
  const see = (to: string) => (j: Job) => { setId(j.id); setTab(to) }
  return <Frame title="JobHunt"><div className="space-y-4 p-4 md:p-6">
    <TabList value={tab} onChange={setTab} hasDivider><Tab value="jobs" label="Discover" /><Tab value="match" label="Match" /><Tab value="resume" label="Resume" /><Tab value="tracker" label="Tracker" /></TabList>
    <div className="min-h-[26rem]">
      {tab === 'jobs' && <Panel flush><JobList label="Demo jobs" jobs={jobs} numbered onOpen={see('match')} onPrepare={see('resume')} onShortlist={j => setJobs(jobs.map(x => (x.id === j.id ? { ...x, shortlisted: !x.shortlisted } : x)))} /></Panel>}
      {tab === 'match' && <div className="grid items-start gap-4 lg:grid-cols-2"><Panel title={job.title} action={<Text color="secondary">{Math.round(job.score)} of 100</Text>}><MatchParts parts={job.breakdown.parts} /></Panel><Panel title="Skills asked for"><SkillGroups parts={job.breakdown.parts} /></Panel></div>}
      {tab === 'resume' && <div className="grid items-start gap-4 lg:grid-cols-[3fr_2fr]"><Panel title="Keywords for Backend Engineer" flush><KeywordTable keywords={demoKeywords} /></Panel><Panel title="Checks" flush><Checks /></Panel></div>}
      {tab === 'tracker' && <Panel title="Applications" flush><ApplicationList /></Panel>}
    </div>
  </div></Frame>
}
