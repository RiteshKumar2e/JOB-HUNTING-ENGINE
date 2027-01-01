import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import { Link } from 'react-router-dom'
import { api } from '../api'
import { Button, Card, ErrorNote, Labelled, Loaded, Page, Tag } from '../components/ui'
import type { Answer } from '../types'

const FACTS = ['current_ctc', 'expected_ctc', 'notice', 'joining', 'relocation', 'work_auth', 'why_leaving']
export default function Answers() {
  const q = useQuery({ queryKey: ['answers'], queryFn: () => api.get<Answer[]>('/answers') })
  const [fresh, setFresh] = useState({ question: '', answer: '' })
  const client = useQueryClient()
  const save = useMutation({ mutationFn: (v: { key: string; question: string; answer: string }) => api.put<Answer[]>('/answers', v), onSuccess: d => { client.setQueryData(['answers'], d); setFresh({ question: '', answer: '' }) } })
  return <Page title="Answer Bank" lead="Ready answers for questions that forms repeat. The open ones are written again for each job, unless you save your own wording here.">
    <Loaded query={q}>{list => <>
      {([['Facts', list.filter(a => FACTS.includes(a.key))], ['Open answers', list.filter(a => !FACTS.includes(a.key) && !a.key.startsWith('q:'))], ['Questions you’ve answered before', list.filter(a => a.key.startsWith('q:'))]] as const).map(([title, items]) => items.length > 0 && <Card key={title} title={title} action={title === 'Facts' && <Link className="link" to="/profile">Edit in Master Profile</Link>} pad={false}><div className="divide-y divide-line/70">{items.map(a => <Row key={a.key + a.answer} a={a} save={save.mutate} busy={save.isPending} />)}</div></Card>)}
      <Card title="Add a question"><form className="space-y-3" onSubmit={e => { e.preventDefault(); save.mutate({ key: 'new', ...fresh }) }}><Labelled label="Question, as forms write it"><input className="input" value={fresh.question} onChange={e => setFresh({ ...fresh, question: e.target.value })} /></Labelled><Labelled label="Your answer"><textarea className="input" rows={3} value={fresh.answer} onChange={e => setFresh({ ...fresh, answer: e.target.value })} /></Labelled><ErrorNote error={save.error} /><Button type="submit" kind="primary" disabled={!fresh.question.trim() || !fresh.answer.trim() || save.isPending}>Save answer</Button></form></Card>
    </>}</Loaded>
  </Page>
}

function Row({ a, save, busy }: { a: Answer; save: (v: { key: string; question: string; answer: string }) => void; busy: boolean }) {
  const [text, setText] = useState<string | null>(null)
  return <div className="px-4 py-3">
    <div className="flex flex-wrap items-center gap-2"><h3 className="font-semibold">{a.question}</h3>{a.status === 'NEEDS YOU' ? <Tag tone="warn">Needs you</Tag> : a.origin === 'user' && <Tag>Your wording</Tag>}<span className="ml-auto flex gap-1">{text === null && <Button small kind="quiet" onClick={() => setText(a.answer)}>Edit</Button>}{text === null && a.origin === 'user' && <Button small kind="quiet" disabled={busy} onClick={() => save({ ...a, answer: '' })}>{a.key.startsWith('q:') ? 'Delete' : 'Use the generated one'}</Button>}</span></div>
    {text === null ? <p className="mt-1 max-w-[80ch] whitespace-pre-line text-soft">{a.answer || 'No answer yet.'}</p> : <div className="mt-2 space-y-2"><textarea autoFocus aria-label={a.question} className="input" rows={4} value={text} onChange={e => setText(e.target.value)} /><div className="flex items-center gap-2"><Button small kind="primary" disabled={busy || !text.trim()} onClick={() => save({ key: a.key, question: a.question, answer: text })}>Save</Button><Button small kind="quiet" onClick={() => setText(null)}>Cancel</Button><span className="text-sm text-soft">{text.trim() ? text.trim().split(/\s+/).length : 0} words</span></div></div>}
  </div>
}
