import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import { api } from '../api'
import type { Draft } from '../types'
import { Button, ErrorNote, Labelled, Note } from './ui'

export interface Gmail { configured: boolean; connected: boolean; email: string | null; can_draft: boolean; redirect_uri: string }
export const useGmail = () => useQuery({ queryKey: ['gmail'], queryFn: () => api.get<Gmail>('/gmail/status') })

/** Edits a message. It can be copied or put in Gmail's Drafts folder; the app never sends anything. */
export function DraftEditor({ draft }: { draft: Draft }) {
  const [d, setD] = useState(draft)
  const [copied, setCopied] = useState(false)
  const client = useQueryClient()
  const gmail = useGmail()
  const put = useMutation({
    mutationFn: async (gmailToo: boolean) => { const saved = await api.put<Draft>(`/drafts/${d.id}`, { recipient: d.recipient, subject: d.subject, body: d.body }); return gmailToo ? api.post<Draft>(`/drafts/${d.id}/to-gmail`) : saved },
    onSuccess: r => { setD(r); client.invalidateQueries({ queryKey: ['drafts'] }) },
  })
  return <div className="space-y-3 rounded border border-line bg-paper p-3">
    <div className="grid gap-3 sm:grid-cols-2"><Labelled label="To"><input className="input" value={d.recipient} onChange={e => setD({ ...d, recipient: e.target.value })} /></Labelled><Labelled label="Subject"><input className="input" value={d.subject} onChange={e => setD({ ...d, subject: e.target.value })} /></Labelled></div>
    <Labelled label="Message" hint={`${d.body.trim().split(/\s+/).length} words`}><textarea className="input" rows={8} value={d.body} onChange={e => setD({ ...d, body: e.target.value })} /></Labelled>
    <ErrorNote error={put.error} />{d.gmail_draft_id && <Note tone="good">It’s in your Gmail Drafts. Send it from there when you’re ready.</Note>}
    <div className="flex flex-wrap gap-2"><Button small disabled={put.isPending} onClick={() => put.mutate(false)}>Save</Button><Button small onClick={() => navigator.clipboard.writeText(d.body).then(() => setCopied(true)).catch(() => setCopied(false))}>{copied ? 'Copied' : 'Copy'}</Button>{gmail.data?.can_draft && !d.gmail_draft_id && <Button small kind="primary" disabled={put.isPending} onClick={() => put.mutate(true)}>Put in Gmail Drafts</Button>}</div>
  </div>
}
