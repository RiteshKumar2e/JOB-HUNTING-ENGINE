import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { api } from '../api'
import { useTasks } from '../components/tasks'
import { Button, Card, day, ErrorNote, Loaded, Note, Page, Status, Tag } from '../components/ui'
import type { Application } from '../types'
import { List } from './Prepare'

export default function Review() {
  const { id } = useParams()
  return id ? <One key={id} id={id} /> : <List statuses={['READY FOR REVIEW']} to="/review" title="Application Review" lead="Forms that are filled and waiting for your decision. Nothing is sent until you submit it." empty="No form is waiting for review. Fill one from Preparation." />
}

function One({ id }: { id: string }) {
  const client = useQueryClient()
  const { watch, running } = useTasks()
  const q = useQuery({ queryKey: ['review', id], queryFn: () => api.get<Application>(`/applications/${id}/review`), staleTime: 0 })
  const [read, setRead] = useState('')
  const submit = useMutation({ mutationFn: (token: string) => api.post<{ task_id: number }>(`/applications/${id}/submit`, { review_token: token, confirm: 'SUBMIT' }), onSuccess: r => watch(r.task_id) })
  const fill = useMutation({ mutationFn: () => api.post<{ task_id: number }>(`/applications/${id}/fill`), onSuccess: r => watch(r.task_id) })
  const resolve = useMutation({ mutationFn: (submitted: boolean) => api.post(`/applications/${id}/resolve`, { submitted }), onSuccess: () => client.invalidateQueries() })
  const mark = useMutation({ mutationFn: () => api.post(`/applications/${id}/mark-submitted`, {}), onSuccess: () => client.invalidateQueries() })
  return <Loaded query={q}>{a => {
    const r = a.review, unclear = a.submit_attempted_at && a.status === 'READY FOR REVIEW', waiting = a.status === 'READY FOR REVIEW' && !unclear
    return <Page title={`Review: ${a.title}`} lead={<>{a.company}{a.location && `, ${a.location}`}. {r && <a className="link" href={r.url} target="_blank" rel="noreferrer">Form address</a>}</>} actions={waiting && a.window_open && <Button disabled={q.isFetching} onClick={() => q.refetch()}>{q.isFetching ? 'Reading the form…' : 'Refresh from the form'}</Button>}>
      <Status status={a.status} /><ErrorNote error={q.error || submit.error || fill.error || resolve.error || mark.error} />
      {a.applied_at && <Note tone="good">Submitted on {day(a.applied_at)}. {a.submitted_via === 'engine' ? <>The site said: “{a.confirmation}”</> : 'Recorded by you.'} Follow up on {day(a.follow_up_at)}.</Note>}
      {unclear && <Card title="Did it go through?"><p className="mb-3">Submit was clicked once, but the site didn’t show a clear confirmation. Check the form window and your email. It won’t be clicked again.</p><div className="flex flex-wrap gap-2"><Button kind="primary" disabled={resolve.isPending} onClick={() => resolve.mutate(true)}>Yes, it was submitted</Button><Button disabled={resolve.isPending} onClick={() => resolve.mutate(false)}>No, it wasn’t</Button></div></Card>}
      {!r && !a.applied_at && <Card><p className="mb-3">This form hasn’t been filled since its answers last changed.</p><Link className="link" to={`/prepare/${id}`}>Go to Preparation</Link></Card>}
      {r && <>
        {waiting && !a.window_open && <Note>The form window has closed, so this is the last reading. Fill the form again to submit it. <Button small className="ml-2" disabled={fill.isPending || !!running} onClick={() => fill.mutate()}>Fill again</Button></Note>}
        {r.notes?.map(n => <Note key={n}>{n}</Note>)}{r.captcha && waiting && <Note>The form has a CAPTCHA. Solve it in the window before submitting.</Note>}
        <Card title="What’s in the form" pad={false}><table className="table"><thead><tr><th>Field</th><th>What’s filled in</th><th>Check</th></tr></thead><tbody>{r.rows.map((x, i) => <tr key={i} className={x.problem && x.problem !== 'Left for you' ? 'bg-warn-wash/50' : ''}><td className="w-1/3 font-medium">{x.label}{x.required && <span className="font-normal text-soft"> (required)</span>}</td><td className="whitespace-pre-line [overflow-wrap:anywhere]">{x.value || <span className="text-soft">Empty</span>}{x.problem.startsWith('Different') && <div className="text-sm text-soft">Prepared answer: {x.expected}</div>}</td><td className="w-52">{x.problem && <Tag tone={x.problem === 'Left for you' ? 'brand' : 'warn'}>{x.problem}</Tag>}</td></tr>)}</tbody></table></Card>
        {waiting && <Card title="Your decision"><div className="space-y-3">
          <p>Check your CTC, notice period and open answers above. Tick consent boxes and answer personal questions in the form window, then refresh this card.</p>
          {!!a.blocking?.length && <Note>Still empty and required: {a.blocking.join('; ')}</Note>}
          <p><b>Nothing has been submitted.</b></p>
          <label className="flex items-center gap-2"><input type="checkbox" disabled={!a.can_submit} checked={!!a.review_token && read === a.review_token} onChange={e => setRead(e.target.checked ? a.review_token! : '')} />I’ve read every field and it’s all correct</label>
          <div className="flex flex-wrap gap-2"><Button kind="primary" disabled={!a.can_submit || read !== a.review_token || submit.isPending || !!running} onClick={() => submit.mutate(a.review_token!)}>Submit to {a.company}</Button><Button disabled={mark.isPending} onClick={() => mark.mutate()}>I submitted it myself</Button></div>
        </div></Card>}
      </>}
    </Page>
  }}</Loaded>
}
