import { Button } from '@astryxdesign/core/Button'
import { CheckboxInput } from '@astryxdesign/core/CheckboxInput'
import { DateInput } from '@astryxdesign/core/DateInput'
import { Link } from '@astryxdesign/core/Link'
import { List, ListItem } from '@astryxdesign/core/List'
import { HStack, VStack } from '@astryxdesign/core/Stack'
import { Text } from '@astryxdesign/core/Text'
import { TextArea } from '@astryxdesign/core/TextArea'
import { TextInput } from '@astryxdesign/core/TextInput'
import type { ISODateString } from '@astryxdesign/core/utils'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import { Navigate, useNavigate, useParams } from 'react-router-dom'
import { api, download } from '../api'
import { copy } from '../components/DraftEditor'
import { plural } from '../components/format'
import { usePrepare } from '../components/JobTable'
import { useTasks } from '../components/tasks'
import { ErrorNote, Loaded, Note, Page, Panel, Pick, Status, Tag } from '../components/ui'
import { UnsavedGuard } from '../components/unsaved'
import type { Application, Field } from '../types'

const SOURCE: Record<string, string> = { greenhouse: 'Questions read from the company’s own form.', form: 'Questions read from the application page.', standard: 'The form couldn’t be read in advance, so these are the questions forms usually ask. New ones may appear when it’s filled.' }
const FROM: Record<string, string> = { you: 'From you', profile: 'From your profile', resume: 'From this job’s resume' }
const GROUPS = [['Needs you', 'NEEDS YOU'], ['Ready', 'READY'], ['You answer these in the form', 'LEFT FOR YOU'], ['Optional, left empty', 'OPTIONAL']] as const

export default function Prepare() {
  const { id = '' } = useParams()
  return <One key={id} id={id} />
}

function One({ id }: { id: string }) {
  const q = useQuery({ queryKey: ['application', id], queryFn: () => api.get<Application>(`/applications/${id}`) })
  const [edits, setEdits] = useState<Record<number, { value: string; remember: boolean }>>({})
  const client = useQueryClient(), navigate = useNavigate()
  const { watch, running } = useTasks()
  const { prepare, busy } = usePrepare()
  const save = useMutation({ meta: { done: 'Answers saved' }, mutationFn: () => api.put(`/applications/${id}/answers`, Object.entries(edits).map(([i, e]) => ({ index: Number(i), ...e }))), onSuccess: () => { setEdits({}); client.invalidateQueries() } })
  const fill = useMutation({ mutationFn: () => api.post<{ task_id: number }>(`/applications/${id}/fill`), onSuccess: r => watch(r.task_id, t => t.status === 'DONE' && navigate(`/app/review/${id}`)) })
  const dirty = Object.keys(edits).length > 0
  return <Loaded query={q} rows={8}>{a => {
    const need = a.fields.filter(f => f.status === 'NEEDS YOU').length, hand = a.route === 'BY_HAND', open = ['PREPARED', 'NEEDS YOU', 'READY FOR REVIEW'].includes(a.status)
    if (!open) return <Navigate replace to={`/app/tracker/${id}`} />
    const set = (i: number, v: Partial<{ value: string; remember: boolean }>) => setEdits(e => ({ ...e, [i]: { ...(e[i] ?? { value: a.fields[i].value, remember: true }), ...v } }))
    const input = (f: Field, i: number) => {
      const common = { label: f.label, value: edits[i]?.value ?? f.value, onChange: (value: string) => set(i, { value }) }
      return f.options.length ? <Pick hideLabel {...common} options={[['', 'Choose'], ...f.options.map(o => [o, o] as const)]} /> : f.type === 'textarea' || f.value.length > 90 ? <TextArea isLabelHidden rows={5} {...common} /> : <TextInput isLabelHidden {...common} />
    }
    const row = (f: Field, i: number) => <div key={i} className="grid gap-x-6 gap-y-2 px-4 py-3 md:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
      <VStack gap={0.5}><Text weight="medium">{f.label}{f.required && <Text color="secondary"> (required)</Text>}</Text><Text type="supporting" color="secondary">{f.status === 'READY' ? FROM[f.source] ?? `From ${f.source}` : f.why}</Text></VStack>
      {f.status === 'LEFT FOR YOU' ? <Text color="secondary">You answer this in the form window.</Text> : f.value === '[resume]' ? <Text>{a.resume_filename}.pdf</Text>
        : <VStack gap={2}>{open ? input(f, i) : <Text>{f.value || 'Empty'}</Text>}{edits[i] && <CheckboxInput size="sm" label="Remember this for other forms" value={edits[i].remember} onChange={remember => set(i, { remember })} />}</VStack>}
    </div>
    return <Page title={a.title} lead={<>{a.company}. <Link href={`/app/jobs/${a.job_id}`}>View the job</Link>{a.resume_id && <> or <Link href={`/app/resumes/${a.resume_id}`}>its resume</Link></>}</>}
      actions={open && <><Button label="Prepare again" isDisabled={busy} onClick={() => prepare([a.job_id])} />{dirty && <Button variant="primary" label="Save answers" isLoading={save.isPending} onClick={() => save.mutate()} />}{!hand && <Button variant={dirty ? 'secondary' : 'primary'} label={a.window_open || a.status === 'READY FOR REVIEW' ? 'Fill again' : 'Fill the form'} isDisabled={dirty || need > 0 || !!running} isLoading={fill.isPending} onClick={() => fill.mutate()} />}</>}>
      <UnsavedGuard active={dirty} />
      <HStack gap={2} align="center"><Status status={a.status} />{hand && <Tag label="Apply by hand" />}</HStack><ErrorNote error={save.error || fill.error} />
      {a.submit_attempted_at && open && <Note title="Submit was clicked, but the result wasn’t clear" action={<Button size="sm" label="Record what happened" href={`/app/review/${id}`} />} />}
      {!hand && open && <Text as="p" color="secondary" className="max-w-[80ch]">{need ? `Answer ${plural(need, 'question')} before filling.` : 'Filling opens a browser window you can watch. It stops before Submit.'} {SOURCE[a.fields_source ?? '']} If it pauses for a sign-in or CAPTCHA, finish that in the window and choose Fill again.</Text>}
      {hand && open && <PastePack id={id} app={a} />}
      {!hand && GROUPS.map(([title, st]) => { const rows = a.fields.map((f, i) => [f, i] as const).filter(([f]) => f.status === st); return rows.length > 0 && <Panel key={st} title={title} flush><div className="divide-y divide-border">{rows.map(([f, i]) => row(f, i))}</div></Panel> })}
    </Page>
  }}</Loaded>
}

interface Pack { job: { url: string }; resume_id: number; items: { label: string; text: string; status: string }[] }
/** Everything needed to apply by hand on a site that doesn't allow automation. */
function PastePack({ id, app }: { id: string; app: Application }) {
  const q = useQuery({ queryKey: ['paste-pack', id], queryFn: () => api.get<Pack>(`/applications/${id}/paste-pack`) })
  const client = useQueryClient()
  const [failed, setFailed] = useState<unknown>(null)
  const [on, setOn] = useState<ISODateString | undefined>()
  const mark = useMutation({ meta: { done: 'Recorded. A follow-up date is set' }, mutationFn: () => api.post(`/applications/${id}/mark-submitted`, { applied_on: on || null }), onSuccess: () => client.invalidateQueries() })
  return <Loaded query={q}>{p => <>
    <ErrorNote error={failed || mark.error} />
    <Panel title="Answers to paste" flush action={<><Button size="sm" label="Download resume" onClick={() => download(`/resumes/${p.resume_id}/file/pdf`, app.resume_filename + '.pdf').catch(setFailed)} />{p.job.url && <Link href={p.job.url} isExternalLink>Open the job</Link>}</>}>
      <List hasDividers>{p.items.map(i => <ListItem key={i.label} align="start" label={<HStack gap={2} align="center"><Text weight="medium">{i.label}</Text>{i.status === 'NEEDS YOU' && <Tag tone="warn" label="Needs you" />}</HStack>} description={<Text color="secondary" wordBreak="break-word" className="max-w-[80ch]">{i.text || <>Not in your profile. <Link href="/app/profile">Add it</Link></>}</Text>} endContent={i.text && <Button size="sm" label="Copy" onClick={() => copy(i.text)} />} />)}</List></Panel>
    <Panel title="Have you applied?"><HStack gap={3} align="end" wrap="wrap"><DateInput label="Applied on" description="Empty means today" hasClear value={on} onChange={setOn} max={new Date().toLocaleDateString('en-CA') as ISODateString} /><Button variant="primary" label="I submitted it myself" isLoading={mark.isPending} onClick={() => mark.mutate()} /></HStack></Panel>
  </>}</Loaded>
}
