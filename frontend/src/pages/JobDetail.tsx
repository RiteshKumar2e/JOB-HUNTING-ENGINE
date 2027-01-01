import { Button } from '@astryxdesign/core/Button'
import { Link } from '@astryxdesign/core/Link'
import { List, ListItem } from '@astryxdesign/core/List'
import { MetadataList, MetadataListItem } from '@astryxdesign/core/MetadataList'
import { ProgressBar } from '@astryxdesign/core/ProgressBar'
import { HStack, VStack } from '@astryxdesign/core/Stack'
import { Text } from '@astryxdesign/core/Text'
import { TextArea } from '@astryxdesign/core/TextArea'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import { useParams } from 'react-router-dom'
import { api } from '../api'
import { city, ago, applicationPath, day, sentence, SOURCE } from '../components/format'
import { isStarted, usePrepare, useShortlist } from '../components/JobTable'
import { Columns, Empty, ErrorNote, Flag, Loaded, Note, Page, Panel, Pick, Status, Tag } from '../components/ui'
import type { Job } from '../types'

const PARTS = [['skills', 'Skills'], ['experience', 'Experience'], ['location', 'City and work mode'], ['freshness', 'Freshness'], ['salary', 'Salary']] as const

export default function JobDetail() {
  const { id } = useParams()
  const client = useQueryClient()
  const q = useQuery({ queryKey: ['job', id], queryFn: () => api.get<Job>(`/jobs/${id}`) })
  const [track, setTrack] = useState('')
  const [text, setText] = useState<string | null>(null)
  const { prepare, busy, error } = usePrepare()
  const shortlist = useShortlist()
  const save = useMutation({ meta: { done: 'Saved and scored again' }, mutationFn: (description: string) => api.patch<Job>(`/jobs/${id}`, { description }), onSuccess: () => { setText(null); client.invalidateQueries() } })
  return <Loaded query={q} rows={8}>{j => {
    const p = j.breakdown.parts, started = isStarted(j), sent = started && !['PREPARED', 'NEEDS YOU', 'READY FOR REVIEW'].includes(j.application_status!)
    const editing = text !== null || !j.description
    const skills = ([['Required, and in your profile', p.skills.matched, 'good'], ['Required, missing', p.skills.missing, 'bad'], ['Optional, and in your profile', p.skills.nice_matched, 'good'], ['Optional, missing', p.skills.nice_missing, 'plain']] as const).filter(x => x[1]?.length)
    return <Page title={j.title} lead={`${j.company}, ${city(j.location)}`}
      actions={<>{started && <Button label="Open application" href={applicationPath(j.application_id!, j.application_status)} />}{!sent && <Button label={j.shortlisted ? 'Remove from shortlist' : 'Shortlist'} isDisabled={shortlist.isPending} onClick={() => shortlist.mutate(j)} />}{!sent && <Button variant="primary" label={j.resumes?.length ? 'Prepare again' : 'Prepare application'} isDisabled={busy || !j.description || j.flags.includes('SCAM RISK')} onClick={() => prepare([j.id], track)} />}</>}>
      {(started || j.flags.length > 0 || j.state === 'CLOSED') && <HStack gap={2} align="center" wrap="wrap">{started && <Status status={j.application_status!} />}{j.flags.map(f => <Flag key={f} flag={f} />)}{j.state === 'CLOSED' && <Tag tone="bad" label="Closed" />}</HStack>}
      <ErrorNote error={error || shortlist.error} />
      {j.breakdown.scam?.map(s => <Note key={s} tone="bad" title={s} />)}
      <Columns>
        <VStack gap={5}>
          <Panel title="Job description" action={!editing && <Button size="sm" variant="ghost" label="Edit" onClick={() => setText(j.description!)} />}>
            {editing ? <><TextArea label="Paste the full description" description="The score, resume and answers all come from this text." rows={18} value={text ?? ''} onChange={setText} /><ErrorNote error={save.error} /><HStack gap={2}><Button variant="primary" label="Save and score" isLoading={save.isPending} isDisabled={!text?.trim()} onClick={() => save.mutate(text!)} />{j.description && <Button variant="ghost" label="Cancel" onClick={() => setText(null)} />}</HStack></>
              : <Description text={j.description!} />}
          </Panel>
        </VStack>
        <VStack gap={5}>
          <Panel title="Match" action={<Text size="xl" weight="semibold" hasTabularNumbers>{Math.round(j.score)} <Text color="secondary">of 100</Text></Text>}>
            {PARTS.map(([k, label]) => <VStack key={k} gap={1}><ProgressBar label={label} value={p[k].points} max={p[k].max || 1} hasValueLabel formatValueLabel={() => `${p[k].points} of ${p[k].max}`} /><Text type="supporting" color="secondary">{p[k].why}</Text></VStack>)}
          </Panel>
          <Panel title="Qualifications asked for">
            {skills.map(([label, list, tone]) => <VStack key={label} gap={1.5}><Text color="secondary">{label}</Text><HStack gap={1} wrap="wrap">{list!.map(s => <Tag key={s} label={s} tone={tone} />)}</HStack></VStack>)}
            {!skills.length && <Text color="secondary">No skills were recognised in the description.</Text>}
          </Panel>
          <Panel title="About this job"><MetadataList>
            <MetadataListItem label="Company">{j.company}</MetadataListItem><MetadataListItem label="Work mode">{j.work_mode ? sentence(j.work_mode) : 'Not stated'}</MetadataListItem><MetadataListItem label="Salary">{j.salary || 'Not shown'}</MetadataListItem>
            <MetadataListItem label="Posted">{j.posted_at ? `${day(j.posted_at)} (${ago(j.posted_at).toLowerCase()})` : 'Not known'}</MetadataListItem><MetadataListItem label="Source">{SOURCE[j.source]}</MetadataListItem><MetadataListItem label="How to apply">{j.route === 'FORM' ? 'JobHunt can fill the form' : 'You apply on the site'}</MetadataListItem>
          </MetadataList>{j.url && <Link href={j.url} isExternalLink>Original posting</Link>}</Panel>
          {!!j.tracks?.length && !sent && <Panel title="Starting resume"><Pick label="Build from" value={track} onChange={setTrack} hint="Relevant projects and skills from your other resumes are added either way." options={[['', `Best fit (${j.tracks.find(t => t.best)?.name})`], ...j.tracks.map(t => [t.name, t.name] as const)]} /></Panel>}
          <Panel title="Resumes for this job" flush>{j.resumes?.length ? <List hasDividers>{j.resumes.map(r => <ListItem key={r.id} href={`/resumes/${r.id}`} label={`Version ${r.version}`} endContent={<Text color="secondary">{day(r.created_at)}</Text>} />)}</List> : <Empty title="None yet">Preparing the application makes one.</Empty>}</Panel>
        </VStack>
      </Columns>
    </Page>
  }}</Loaded>
}

/** The posting's own lines as paragraphs, lists and short headings. Always plain text, never its HTML. */
function Description({ text }: { text: string }) {
  const lines = text.split('\n').map(l => l.trim()).filter(Boolean)
  const bullet = (l?: string) => !!l && /^[-•*·]\s/.test(l)
  return <div className="max-w-[75ch] leading-relaxed wrap-break-word">{lines.map((l, i) => {
    if (bullet(l)) return <div key={i} className="flex gap-2 pt-1 pl-1"><span aria-hidden className="text-secondary">•</span><span className="min-w-0">{l.slice(1).trim()}</span></div>
    const heading = i + 1 < lines.length && l.length < 64 && !/[.,;!]$/.test(l) && (l.endsWith(':') || l.endsWith('?') || /^\p{Lu}/u.test(l)) && !/^[^:]{2,30}:\s/.test(l)
    return <p key={i} className={heading ? 'pt-5 font-semibold first:pt-0' : 'pt-3 first:pt-0'}>{l}</p>
  })}</div>
}
