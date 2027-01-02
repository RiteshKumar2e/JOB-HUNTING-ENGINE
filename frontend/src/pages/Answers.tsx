import { Button } from '@astryxdesign/core/Button'
import { HStack, VStack } from '@astryxdesign/core/Stack'
import { Text } from '@astryxdesign/core/Text'
import { TextArea } from '@astryxdesign/core/TextArea'
import { TextInput } from '@astryxdesign/core/TextInput'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import { api } from '../api'
import { SaveFile } from '../components/SaveFile'
import { plural } from '../components/format'
import { ErrorNote, Loaded, Page, Panel, Tag } from '../components/ui'
import type { Answer } from '../types'

const FACTS = ['current_ctc', 'expected_ctc', 'notice', 'joining', 'relocation', 'work_auth', 'why_leaving']
interface Saved { key: string; question: string; answer: string }

export default function Answers() {
  const q = useQuery({ queryKey: ['answers'], queryFn: () => api.get<Answer[]>('/answers') })
  const [fresh, setFresh] = useState({ question: '', answer: '' })
  const client = useQueryClient()
  const save = useMutation({ meta: { done: 'Answer saved' }, mutationFn: (v: Saved) => api.put<Answer[]>('/answers', v), onSuccess: (d, v) => { client.setQueryData(['answers'], d); if (v.key === 'new') setFresh({ question: '', answer: '' }) } })
  return <Page title="Answer Bank" lead="Ready answers for questions that forms repeat. The open ones are written again for each job, unless you save your own wording here." actions={<SaveFile name="answer_bank.md" label="Download" />}>
    <ErrorNote error={save.error} />
    <Loaded query={q}>{list => <>
      {([['Facts', list.filter(a => FACTS.includes(a.key))], ['Open answers', list.filter(a => !FACTS.includes(a.key) && !a.key.startsWith('q:'))], ['Questions you’ve answered before', list.filter(a => a.key.startsWith('q:'))]] as const).map(([title, items]) => items.length > 0 && <Panel key={title} title={title} flush action={title === 'Facts' && <Button size="sm" label="Edit in Master Profile" href="/app/profile" />}><div className="divide-y divide-border">{items.map(a => <Row key={a.key + a.answer} a={a} save={save.mutate} busy={save.isPending} />)}</div></Panel>)}
      <Panel title="Add a question"><form onSubmit={e => { e.preventDefault(); save.mutate({ key: 'new', ...fresh }) }}><VStack gap={4}><TextInput label="Question, as forms write it" value={fresh.question} onChange={question => setFresh({ ...fresh, question })} /><TextArea label="Your answer" value={fresh.answer} onChange={answer => setFresh({ ...fresh, answer })} /><HStack><Button type="submit" variant="primary" label="Save answer" isLoading={save.isPending} isDisabled={!fresh.question.trim() || !fresh.answer.trim()} /></HStack></VStack></form></Panel>
    </>}</Loaded>
  </Page>
}

function Row({ a, save, busy }: { a: Answer; save: (v: Saved) => void; busy: boolean }) {
  const [text, setText] = useState<string | null>(null)
  const words = text?.trim() ? text.trim().split(/\s+/).length : 0
  return <VStack gap={2} className="px-4 py-3">
    <HStack gap={2} align="center" wrap="wrap"><Text weight="semibold">{a.question}</Text>{a.status === 'NEEDS YOU' ? <Tag tone="warn" label="Needs you" /> : a.origin === 'user' && <Tag label="Your wording" />}
      {text === null && <HStack gap={1} className="ml-auto"><Button size="sm" variant="ghost" label="Edit" onClick={() => setText(a.answer)} />{a.origin === 'user' && <Button size="sm" variant="ghost" label={a.key.startsWith('q:') ? 'Delete' : 'Use the generated one'} isDisabled={busy} onClick={() => save({ key: a.key, question: a.question, answer: '' })} />}</HStack>}</HStack>
    {text === null ? <Text as="p" color="secondary" className="max-w-[80ch] whitespace-pre-line">{a.answer || 'No answer yet.'}</Text>
      : <><TextArea hasAutoFocus label={a.question} isLabelHidden rows={4} value={text} onChange={setText} /><HStack gap={2} align="center"><Button size="sm" variant="primary" label="Save" isDisabled={!text.trim()} isLoading={busy} onClick={() => save({ key: a.key, question: a.question, answer: text })} /><Button size="sm" variant="ghost" label="Cancel" onClick={() => setText(null)} /><Text type="supporting" color="secondary">{plural(words, 'word')}</Text></HStack></>}
  </VStack>
}
