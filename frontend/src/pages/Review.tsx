import { AlertDialog } from '@astryxdesign/core/AlertDialog'
import { Button } from '@astryxdesign/core/Button'
import { CheckboxInput } from '@astryxdesign/core/CheckboxInput'
import { Link } from '@astryxdesign/core/Link'
import { MetadataList, MetadataListItem } from '@astryxdesign/core/MetadataList'
import { HStack, VStack } from '@astryxdesign/core/Stack'
import { Text } from '@astryxdesign/core/Text'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import { useParams } from 'react-router-dom'
import { api } from '../api'
import { DataTable } from '../components/DataTable'
import { city, day } from '../components/format'
import { useTasks } from '../components/tasks'
import { Columns, Empty, ErrorNote, Loaded, Note, Page, Panel, Status, Tag } from '../components/ui'
import type { Application, CardRow } from '../types'

export default function Review() {
  const { id = '' } = useParams()
  return <One key={id} id={id} />
}

const Filled = ({ row }: { row: CardRow }) => <VStack gap={0.5}><Text wordBreak="break-word" color={row.value ? 'primary' : 'secondary'} className="whitespace-pre-line">{row.value || 'Empty'}</Text>{row.problem.startsWith('Different') && <Text type="supporting" color="secondary">Prepared answer: {row.expected}</Text>}</VStack>
const Check = ({ row }: { row: CardRow }) => row.problem ? <Tag tone={row.problem === 'Left for you' ? 'plain' : 'warn'} label={row.problem} /> : <Text color="secondary">Matches</Text>

function One({ id }: { id: string }) {
  const client = useQueryClient()
  const { watch, running } = useTasks()
  const q = useQuery({ queryKey: ['review', id], queryFn: () => api.get<Application>(`/applications/${id}/review`), staleTime: 0 })
  const [read, setRead] = useState('')
  const [asking, setAsking] = useState(false)
  const submit = useMutation({ mutationFn: (token: string) => api.post<{ task_id: number }>(`/applications/${id}/submit`, { review_token: token, confirm: 'SUBMIT' }), onSuccess: r => watch(r.task_id), onSettled: () => setAsking(false) })
  const fill = useMutation({ mutationFn: () => api.post<{ task_id: number }>(`/applications/${id}/fill`), onSuccess: r => watch(r.task_id) })
  const resolve = useMutation({ mutationFn: (submitted: boolean) => api.post(`/applications/${id}/resolve`, { submitted }), onSuccess: () => client.invalidateQueries() })
  const mark = useMutation({ mutationFn: () => api.post(`/applications/${id}/mark-submitted`, {}), onSuccess: () => client.invalidateQueries() })
  return <Loaded query={q} rows={8}>{a => {
    const r = a.review, unclear = a.submit_attempted_at && a.status === 'READY FOR REVIEW', waiting = a.status === 'READY FOR REVIEW' && !unclear
    const problems = r?.rows.filter(x => x.problem && x.problem !== 'Left for you').length ?? 0, approved = !!a.review_token && read === a.review_token
    return <Page title={a.title} lead={`Review for ${a.company}${a.location ? `, ${city(a.location)}` : ''}`} actions={waiting && a.window_open && <Button label="Refresh from the form" isLoading={q.isFetching} onClick={() => q.refetch()} />}>
      <HStack><Status status={a.status} /></HStack><ErrorNote error={q.error || submit.error || fill.error || resolve.error || mark.error} />
      {a.applied_at && <Note tone="good" title={`Submitted on ${day(a.applied_at)}`}>{a.submitted_via === 'engine' ? `The site said: “${a.confirmation}”` : 'Recorded by you.'} Follow up on {day(a.follow_up_at)}.</Note>}
      {unclear && <Panel title="Did it go through?"><Text as="p">Submit was clicked once, but the site didn’t show a clear confirmation. Check the form window and your email. It won’t be clicked again.</Text><HStack gap={2} wrap="wrap"><Button variant="primary" label="Yes, it was submitted" isDisabled={resolve.isPending} onClick={() => resolve.mutate(true)} /><Button label="No, it wasn’t" isDisabled={resolve.isPending} onClick={() => resolve.mutate(false)} /></HStack></Panel>}
      {!r && !a.applied_at && <Panel flush><Empty title="This form hasn’t been filled yet" action={<Button label="Go to preparation" href={`/app/prepare/${id}`} />}>Its answers may have changed since the last time.</Empty></Panel>}
      {r && <>
        {waiting && !a.window_open && <Note title="The form window has closed" action={<Button size="sm" label="Fill again" isDisabled={!!running} isLoading={fill.isPending} onClick={() => fill.mutate()} />}>This is the last reading. Fill the form again to submit it.</Note>}
        {r.notes?.map(n => <Note key={n} title={n} />)}{r.captcha && waiting && <Note title="The form has a CAPTCHA">Solve it in the form window before submitting.</Note>}
        <Columns>
          <Panel title="What’s in the form" flush action={<Text color="secondary">{problems ? `${problems} to check` : 'No differences'}</Text>}>
            <DataTable label="Form fields" rows={r.rows.map((x, i) => ({ ...x, i }))} rowKey={x => x.i} columns={[
              { key: 'label', header: 'Field', width: { grow: 2, min: 150 }, cell: x => <Text weight="medium">{x.label}{x.required && <Text color="secondary"> (required)</Text>}</Text> },
              { key: 'value', header: 'Filled in', width: { grow: 3, min: 200 }, cell: x => <Filled row={x} /> },
              { key: 'check', header: 'Check', width: { grow: 1.2, min: 140 }, cell: x => <Check row={x} /> },
            ]} phone={x => ({ label: <Text color="secondary">{x.label}{x.required && ' (required)'}</Text>, description: <VStack gap={1}><Filled row={x} />{x.problem && <Check row={x} />}</VStack> })} />
          </Panel>
          <VStack gap={5}>
            <Panel title="Attached resume"><MetadataList><MetadataListItem label="File">{a.resume_filename ? `${a.resume_filename}.pdf` : 'None'}</MetadataListItem><MetadataListItem label="Version">{a.resume_version ?? 'None'}</MetadataListItem></MetadataList><HStack gap={4}>{a.resume_id && <Link href={`/app/resumes/${a.resume_id}`}>Read the resume</Link>}<Link href={r.url} isExternalLink>Form address</Link></HStack></Panel>
            {waiting && <Panel title="Your decision">
              <Text as="p">Check your CTC, notice period and open answers. Tick consent boxes and answer personal questions in the form window, then refresh this page.</Text>
              {!!a.blocking?.length && <Note title="Still empty and required">{a.blocking.join(', ')}</Note>}
              <CheckboxInput label="I’ve read every field and it’s all correct" isDisabled={!a.can_submit} value={approved} onChange={on => setRead(on ? a.review_token! : '')} />
              <HStack gap={2} wrap="wrap"><Button variant="primary" label={`Submit to ${a.company}`} isDisabled={!a.can_submit || !approved || !!running} onClick={() => setAsking(true)} /><Button label="I submitted it myself" isLoading={mark.isPending} onClick={() => mark.mutate()} /></HStack>
              <Text type="supporting" color="secondary">Nothing has been submitted yet.</Text>
            </Panel>}
          </VStack>
        </Columns>
        <AlertDialog isOpen={asking} onOpenChange={setAsking} title={`Submit to ${a.company}?`} description={`JobHunt will click Submit once, with ${a.resume_filename}.pdf attached. This can’t be undone.`} actionLabel="Submit application" actionVariant="primary" isActionLoading={submit.isPending} onAction={() => submit.mutate(a.review_token!)} />
      </>}
    </Page>
  }}</Loaded>
}
