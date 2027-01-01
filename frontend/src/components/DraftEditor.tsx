import { Button } from '@astryxdesign/core/Button'
import { HStack, VStack } from '@astryxdesign/core/Stack'
import { TextArea } from '@astryxdesign/core/TextArea'
import { TextInput } from '@astryxdesign/core/TextInput'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import { api } from '../api'
import type { Draft } from '../types'
import { notify } from './notify'
import { ErrorNote, Fields, Note } from './ui'

export interface Gmail { configured: boolean; connected: boolean; email: string | null; can_draft: boolean; redirect_uri: string }
export const useGmail = () => useQuery({ queryKey: ['gmail'], queryFn: () => api.get<Gmail>('/gmail/status') })

export const copy = (text: string) => navigator.clipboard.writeText(text).then(() => notify('Copied')).catch(() => notify('This browser blocked copying. Select the text instead.'))

/** Edits a message. It can be copied or put in Gmail's Drafts folder. The app never sends anything. */
export function DraftEditor({ draft }: { draft: Draft }) {
  const [d, setD] = useState(draft)
  const client = useQueryClient()
  const gmail = useGmail()
  const put = useMutation({
    mutationFn: async (gmailToo: boolean) => { const saved = await api.put<Draft>(`/drafts/${d.id}`, { recipient: d.recipient, subject: d.subject, body: d.body }); return gmailToo ? api.post<Draft>(`/drafts/${d.id}/to-gmail`) : saved },
    onSuccess: (r, gmailToo) => { setD(r); notify(gmailToo ? 'Saved to Gmail Drafts' : 'Draft saved'); client.invalidateQueries({ queryKey: ['drafts'] }) },
  })
  return <VStack gap={4} className="rounded-lg border border-border bg-body p-4">
    <Fields max={2}><TextInput label="To" type="email" value={d.recipient} onChange={recipient => setD({ ...d, recipient })} /><TextInput label="Subject" value={d.subject} onChange={subject => setD({ ...d, subject })} /></Fields>
    <TextArea label="Message" description={`${d.body.trim().split(/\s+/).length} words`} rows={8} value={d.body} onChange={body => setD({ ...d, body })} />
    <ErrorNote error={put.error} />{d.gmail_draft_id && <Note tone="good" title="It’s in your Gmail Drafts. Send it from there when you’re ready." />}
    <HStack gap={2} wrap="wrap"><Button label="Save" isLoading={put.isPending} onClick={() => put.mutate(false)} /><Button label="Copy" onClick={() => copy(d.body)} />{gmail.data?.can_draft && !d.gmail_draft_id && <Button variant="primary" label="Put in Gmail Drafts" isDisabled={put.isPending} onClick={() => put.mutate(true)} />}</HStack>
  </VStack>
}
