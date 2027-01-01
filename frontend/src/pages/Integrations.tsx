import { Button } from '@astryxdesign/core/Button'
import { CodeBlock } from '@astryxdesign/core/CodeBlock'
import { HStack, VStack } from '@astryxdesign/core/Stack'
import { StatusDot } from '@astryxdesign/core/StatusDot'
import { Switch } from '@astryxdesign/core/Switch'
import { Text } from '@astryxdesign/core/Text'
import { TextInput } from '@astryxdesign/core/TextInput'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { api } from '../api'
import { DataTable } from '../components/DataTable'
import { DraftEditor, useGmail } from '../components/DraftEditor'
import { plural, SOURCE, time } from '../components/format'
import { Empty, ErrorNote, Fields, Loaded, Note, Page, Panel, Pick } from '../components/ui'
import type { Draft } from '../types'

interface Company { id: number; name: string; provider: string; slug: string; enabled: boolean; last_checked_at: string | null; last_status: string | null; last_error: string | null }
interface Mail { id: string; kind: string; sender: string; subject: string; snippet: string; received_at: string; jobs_found: number }
const RESULT: Record<string, string> = { BAD_STATE: 'That sign-in link expired. Try again.', SCOPE_MISSING: 'Gmail read access wasn’t ticked on Google’s page. Try again and tick it.', NO_REFRESH_TOKEN: 'Google didn’t give lasting access. Remove JobHunt at myaccount.google.com/permissions, then connect again.', GOOGLE_REFUSED: 'Google refused. Check the client ID, secret and redirect address in backend/.env.' }

export default function Integrations() {
  const [params] = useSearchParams()
  const result = params.get('gmail')
  const gmail = useGmail()
  return <Page title="Integrations" lead="Where jobs come from, and what JobHunt is allowed to read.">
    {result && (result === 'connected' ? <Note tone="good" title="Gmail is connected" /> : <Note tone="bad" title={RESULT[result] ?? 'Gmail wasn’t connected.'} />)}
    <GmailPanel />
    {gmail.data?.connected && <Inbox />}
    <Companies />
  </Page>
}

export function GmailPanel() {
  const gmail = useGmail(), client = useQueryClient()
  const connect = useMutation({ mutationFn: (drafts: boolean) => api.post<{ url: string }>(`/gmail/connect?drafts=${drafts}`), onSuccess: r => { location.href = r.url } })
  const off = useMutation({ meta: { done: 'Gmail disconnected' }, mutationFn: () => api.post('/gmail/disconnect'), onSuccess: () => client.invalidateQueries() })
  const state = gmail.data && (gmail.data.connected ? 'Connected' : gmail.data.configured ? 'Not connected' : 'Needs credentials')
  return <Panel title="Gmail" action={state && <HStack gap={1.5} align="center"><span aria-hidden className="inline-flex"><StatusDot variant={gmail.data!.connected ? 'success' : 'neutral'} label="" /></span><Text>{state}</Text></HStack>}>
    <ErrorNote error={connect.error || off.error} />
    <Loaded query={gmail}>{g => <VStack gap={4} className="max-w-[75ch]">
      <Text as="p">LinkedIn and Naukri don’t allow automation, so their jobs reach you through the alert emails they send. JobHunt reads those emails and recruiter messages. It can’t send mail.</Text>
      {!g.configured ? <><Text as="p">To switch it on, create a Google OAuth client and fill these in backend/.env, then restart the backend. The README has each step.</Text><CodeBlock hasLanguageLabel={false} language="bash" code={`GOOGLE_CLIENT_ID=\nGOOGLE_CLIENT_SECRET=\nTOKEN_ENCRYPTION_KEY=\n\n# Redirect address to register with Google:\n# ${g.redirect_uri}`} /></>
        : g.connected ? <><Text as="p">Signed in as <Text weight="semibold">{g.email}</Text>. {g.can_draft ? 'It can also save messages to your Drafts folder.' : 'Read-only.'}</Text><HStack gap={2} wrap="wrap">{!g.can_draft && <Button label="Allow saving drafts" isDisabled={connect.isPending} onClick={() => connect.mutate(true)} />}<Button label="Disconnect" isLoading={off.isPending} onClick={() => off.mutate()} /></HStack></>
          : <HStack gap={2} wrap="wrap"><Button variant="primary" label="Connect, read-only" isDisabled={connect.isPending} onClick={() => connect.mutate(false)} /><Button label="Connect and allow drafts" isDisabled={connect.isPending} onClick={() => connect.mutate(true)} /></HStack>}
    </VStack>}</Loaded>
  </Panel>
}

function Inbox() {
  const client = useQueryClient()
  const q = useQuery({ queryKey: ['emails'], queryFn: () => api.get<Mail[]>('/gmail/emails') })
  const find = useMutation({ mutationFn: () => api.post('/gmail/recruiters'), onSuccess: () => client.invalidateQueries({ queryKey: ['emails'] }) })
  const reply = useMutation({ mutationFn: (id: string) => api.post<Draft>(`/gmail/emails/${id}/draft`) })
  const act = (m: Mail) => m.kind === 'recruiter' ? <Button size="sm" label="Draft a reply" isDisabled={reply.isPending} onClick={() => reply.mutate(m.id)} /> : <Text color="secondary">{plural(m.jobs_found, 'job')}</Text>
  return <Panel title="Emails read" flush action={<Button size="sm" label="Find recruiter emails" isLoading={find.isPending} onClick={() => find.mutate()} />}>
    {(find.error || reply.error || reply.data) && <div className="p-4"><ErrorNote error={find.error || reply.error} />{reply.data && <DraftEditor key={reply.data.id} draft={reply.data} />}</div>}
    <Loaded query={q}>{l => l.length ? <DataTable label="Emails read" rows={l} rowKey={m => m.id} columns={[
      { key: 'when', header: 'Received', width: 150, cell: m => time(m.received_at) }, { key: 'from', header: 'From', width: { grow: 1, min: 150 }, cell: m => m.sender.replace(/<.*>/, '') },
      { key: 'subject', header: 'Subject', width: { grow: 3, min: 240 }, cell: m => <VStack gap={0.5}><Text weight="medium">{m.subject}</Text><Text type="supporting" color="secondary" maxLines={2}>{m.snippet}</Text></VStack> }, { key: 'act', header: 'Found', width: 140, cell: act },
    ]} phone={m => ({ label: m.subject, description: <VStack gap={1}><Text color="secondary">{m.sender.replace(/<.*>/, '')}, {time(m.received_at)}</Text>{act(m)}</VStack> })} /> : <Empty title="No emails read yet">Alert emails are read during each search.</Empty>}</Loaded>
  </Panel>
}

function Companies() {
  const client = useQueryClient()
  const q = useQuery({ queryKey: ['companies'], queryFn: () => api.get<Company[]>('/companies') })
  const [text, setText] = useState(''), [n, setN] = useState({ name: '', provider: 'greenhouse', slug: '' })
  const refresh = () => client.invalidateQueries({ queryKey: ['companies'] })
  const toggle = useMutation({ mutationFn: (c: Company) => api.patch(`/companies/${c.id}`, { enabled: !c.enabled }), onSuccess: refresh })
  const add = useMutation({ mutationFn: () => api.post<{ jobs_listed: number }>('/companies', n), onSuccess: () => { refresh(); setN({ ...n, name: '', slug: '' }) } })
  const result = (c: Company) => c.last_status === 'FAILED' ? <Text color="inherit" className="text-error">{c.last_error}</Text> : <Text color="secondary">{c.last_status ? 'Worked' : 'Not checked yet'}</Text>
  const onOff = (c: Company) => <Switch size="sm" isLabelHidden label={`Search ${c.name}`} value={c.enabled} onChange={() => toggle.mutate(c)} />
  return <>
    <Panel title="Add a company board"><form onSubmit={e => { e.preventDefault(); add.mutate() }}><VStack gap={4}>
      <Fields><TextInput label="Company" value={n.name} onChange={name => setN({ ...n, name })} /><Pick label="Job system" value={n.provider} onChange={provider => setN({ ...n, provider })} options={['greenhouse', 'lever', 'ashby', 'smartrecruiters'].map(p => [p, SOURCE[p]] as const)} /><TextInput label="Name in the web address" placeholder="jobs.lever.co/THIS-PART" value={n.slug} onChange={slug => setN({ ...n, slug: slug.trim() })} /></Fields>
      <ErrorNote error={add.error} />{add.data && <Note tone="good" title={`Added. It lists ${plural(add.data.jobs_listed, 'job')} right now.`} />}
      <HStack><Button type="submit" label="Check and add" isLoading={add.isPending} isDisabled={!n.name.trim() || !n.slug} /></HStack></VStack></form></Panel>
    <Panel title="Company boards" flush action={<TextInput size="sm" width={200} label="Filter companies" isLabelHidden hasClear startIcon="search" placeholder="Filter by name" value={text} onChange={setText} />}><ErrorNote error={toggle.error} /><Loaded query={q}>{all => {
      const l = all.filter(c => c.name.toLowerCase().includes(text.trim().toLowerCase())), failed = all.filter(c => c.last_status === 'FAILED').length
      return <><div className="border-b border-border px-4 py-2"><Text color="secondary">{all.filter(c => c.enabled).length} of {all.length} are searched{failed ? `. ${failed} failed last time` : ''}.</Text></div>
        {l.length ? <div className="max-h-[32rem] overflow-y-auto"><DataTable label="Company boards" rows={l} rowKey={c => c.id} columns={[{ key: 'on', header: 'Search', width: 80, cell: onOff }, { key: 'name', header: 'Company', width: { grow: 2, min: 150 }, cell: c => <Text weight="medium">{c.name}</Text> }, { key: 'system', header: 'Job system', width: { grow: 1, min: 130 }, cell: c => SOURCE[c.provider] }, { key: 'checked', header: 'Last checked', width: { grow: 1, min: 140 }, cell: c => (c.last_checked_at ? time(c.last_checked_at) : 'Never') }, { key: 'result', header: 'Result', width: { grow: 2, min: 150 }, cell: result }]} phone={c => ({ label: c.name, description: <VStack gap={0.5}><Text color="secondary">{SOURCE[c.provider]}</Text>{result(c)}</VStack>, end: onOff(c) })} /></div> : <Empty title="No company has that name" />}</>
    }}</Loaded></Panel>
  </>
}
