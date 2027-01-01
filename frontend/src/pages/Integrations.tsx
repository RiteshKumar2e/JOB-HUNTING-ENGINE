import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { api } from '../api'
import { DraftEditor, useGmail } from '../components/DraftEditor'
import { Button, Card, Empty, ErrorNote, Labelled, Loaded, Note, Page, SOURCE, Tag, time } from '../components/ui'
import type { Draft } from '../types'

interface Company { id: number; name: string; provider: string; slug: string; enabled: boolean; last_checked_at: string | null; last_status: string | null; last_error: string | null }
interface Mail { id: string; kind: string; sender: string; subject: string; snippet: string; received_at: string; jobs_found: number }
const RESULT: Record<string, string> = { BAD_STATE: 'That sign-in link expired. Try again.', SCOPE_MISSING: 'Gmail read access wasn’t ticked on Google’s page. Try again and tick it.', NO_REFRESH_TOKEN: 'Google didn’t give lasting access. Remove JobHunt at myaccount.google.com/permissions, then connect again.', GOOGLE_REFUSED: 'Google refused. Check the client ID, secret and redirect address in backend/.env.' }

export default function Integrations() {
  const [params] = useSearchParams()
  const result = params.get('gmail')
  const gmail = useGmail(), client = useQueryClient()
  const connect = useMutation({ mutationFn: (drafts: boolean) => api.post<{ url: string }>(`/gmail/connect?drafts=${drafts}`), onSuccess: r => { location.href = r.url } })
  const off = useMutation({ mutationFn: () => api.post('/gmail/disconnect'), onSuccess: () => client.invalidateQueries() })
  return <Page title="Integrations" lead="Where jobs come from, and what JobHunt is allowed to read.">
    {result && (result === 'connected' ? <Note tone="good">Gmail is connected.</Note> : <Note tone="bad">{RESULT[result] ?? 'Gmail wasn’t connected.'}</Note>)}
    <ErrorNote error={connect.error || off.error} />
    <Card title="Gmail" action={gmail.data && <Tag tone={gmail.data.connected ? 'good' : 'warn'}>{gmail.data.connected ? 'Connected' : gmail.data.configured ? 'Not connected' : 'Waiting for credentials'}</Tag>}><Loaded query={gmail}>{g => <div className="max-w-[75ch] space-y-3">
      <p>LinkedIn and Naukri don’t allow automation, so their jobs reach you through the alert emails they send. JobHunt reads those emails and recruiter messages. It can’t send mail.</p>
      {!g.configured ? <><p>To switch it on, create a Google OAuth client and put these in <code>backend/.env</code>, then restart the backend. The README has each step.</p><pre className="overflow-x-auto rounded bg-sunk p-3 text-sm">GOOGLE_CLIENT_ID{'\n'}GOOGLE_CLIENT_SECRET{'\n'}TOKEN_ENCRYPTION_KEY{'\n\n'}Redirect address to register: {g.redirect_uri}</pre></>
        : g.connected ? <><p>Signed in as <b>{g.email}</b>. {g.can_draft ? 'It can also save messages to your Drafts folder.' : 'Read-only.'}</p><div className="flex gap-2">{!g.can_draft && <Button disabled={connect.isPending} onClick={() => connect.mutate(true)}>Allow saving drafts</Button>}<Button disabled={off.isPending} onClick={() => off.mutate()}>Disconnect</Button></div></>
          : <div className="flex gap-2"><Button kind="primary" disabled={connect.isPending} onClick={() => connect.mutate(false)}>Connect, read-only</Button><Button disabled={connect.isPending} onClick={() => connect.mutate(true)}>Connect, and allow drafts</Button></div>}
    </div>}</Loaded></Card>
    {gmail.data?.connected && <Inbox />}
    <Companies />
  </Page>
}

function Inbox() {
  const client = useQueryClient()
  const q = useQuery({ queryKey: ['emails'], queryFn: () => api.get<Mail[]>('/gmail/emails') })
  const find = useMutation({ mutationFn: () => api.post('/gmail/recruiters'), onSuccess: () => client.invalidateQueries({ queryKey: ['emails'] }) })
  const reply = useMutation({ mutationFn: (id: string) => api.post<Draft>(`/gmail/emails/${id}/draft`) })
  return <Card title="Emails read" pad={false} action={<Button small disabled={find.isPending} onClick={() => find.mutate()}>{find.isPending ? 'Looking…' : 'Find recruiter emails'}</Button>}>
    <ErrorNote error={find.error || reply.error} />{reply.data && <div className="p-3"><DraftEditor key={reply.data.id} draft={reply.data} /></div>}
    <Loaded query={q}>{l => l.length ? <table className="table"><thead><tr><th>Received</th><th>From</th><th>Subject</th><th>Found</th><th><span className="sr-only">Action</span></th></tr></thead><tbody>{l.map(m => <tr key={m.id}><td className="whitespace-nowrap">{time(m.received_at)}</td><td>{m.sender.replace(/<.*>/, '')}</td><td><b className="font-medium">{m.subject}</b><div className="text-sm text-soft">{m.snippet.slice(0, 160)}</div></td><td>{m.kind === 'recruiter' ? 'Recruiter' : `${m.jobs_found} jobs`}</td><td>{m.kind === 'recruiter' && <Button small disabled={reply.isPending} onClick={() => reply.mutate(m.id)}>Draft a reply</Button>}</td></tr>)}</tbody></table> : <Empty>None yet. Alert emails are read during each search.</Empty>}</Loaded>
  </Card>
}

function Companies() {
  const client = useQueryClient()
  const q = useQuery({ queryKey: ['companies'], queryFn: () => api.get<Company[]>('/companies') })
  const [text, setText] = useState(''), [n, setN] = useState({ name: '', provider: 'greenhouse', slug: '' })
  const toggle = useMutation({ mutationFn: (c: Company) => api.patch(`/companies/${c.id}`, { enabled: !c.enabled }), onSuccess: () => client.invalidateQueries({ queryKey: ['companies'] }) })
  const add = useMutation({ mutationFn: () => api.post<{ jobs_listed: number }>('/companies', n), onSuccess: () => { client.invalidateQueries({ queryKey: ['companies'] }); setN({ ...n, name: '', slug: '' }) } })
  return <Loaded query={q}>{all => { const l = all.filter(c => c.name.toLowerCase().includes(text.toLowerCase())), failed = all.filter(c => c.last_status === 'FAILED').length; return <>
    <Card title="Add a company"><form className="grid items-end gap-3 sm:grid-cols-[2fr_1.3fr_2fr_auto]" onSubmit={e => { e.preventDefault(); add.mutate() }}><Labelled label="Company"><input required className="input" value={n.name} onChange={e => setN({ ...n, name: e.target.value })} /></Labelled><Labelled label="System"><select className="input" value={n.provider} onChange={e => setN({ ...n, provider: e.target.value })}>{['greenhouse', 'lever', 'ashby', 'smartrecruiters'].map(p => <option key={p} value={p}>{SOURCE[p]}</option>)}</select></Labelled><Labelled label="Name in the web address"><input required className="input" placeholder="jobs.lever.co/THIS-PART" value={n.slug} onChange={e => setN({ ...n, slug: e.target.value.trim() })} /></Labelled><Button type="submit" kind="primary" disabled={add.isPending}>{add.isPending ? 'Checking…' : 'Check and add'}</Button></form><div className="mt-3"><ErrorNote error={add.error} />{add.data && <Note tone="good">Added. It lists {add.data.jobs_listed} jobs right now.</Note>}</div></Card>
    <Card title={`Company boards (${all.filter(c => c.enabled).length} of ${all.length} on${failed ? `, ${failed} failed last time` : ''})`} pad={false} action={<input className="input w-52" aria-label="Filter companies" placeholder="Filter by name" value={text} onChange={e => setText(e.target.value)} />}><ErrorNote error={toggle.error} /><div className="max-h-[480px] overflow-y-auto"><table className="table"><thead><tr><th>Search it</th><th>Company</th><th>System</th><th>Last checked</th><th>Result</th></tr></thead><tbody>{l.map(c => <tr key={c.id}><td><input type="checkbox" aria-label={`Search ${c.name}`} checked={c.enabled} onChange={() => toggle.mutate(c)} /></td><td className="font-medium">{c.name}</td><td>{SOURCE[c.provider]}</td><td>{c.last_checked_at ? time(c.last_checked_at) : 'Never'}</td><td>{c.last_status === 'FAILED' ? <span className="text-bad">{c.last_error}</span> : c.last_status ? 'Worked' : ''}</td></tr>)}</tbody></table></div></Card>
  </> }}</Loaded>
}
