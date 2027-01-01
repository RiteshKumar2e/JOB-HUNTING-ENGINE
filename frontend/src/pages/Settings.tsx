import { Button } from '@astryxdesign/core/Button'
import { Link } from '@astryxdesign/core/Link'
import { List, ListItem } from '@astryxdesign/core/List'
import { MetadataList, MetadataListItem } from '@astryxdesign/core/MetadataList'
import { NumberInput } from '@astryxdesign/core/NumberInput'
import { HStack, VStack } from '@astryxdesign/core/Stack'
import { StatusDot } from '@astryxdesign/core/StatusDot'
import { Switch } from '@astryxdesign/core/Switch'
import { Tab, TabList } from '@astryxdesign/core/TabList'
import { Text } from '@astryxdesign/core/Text'
import { TextInput } from '@astryxdesign/core/TextInput'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useEffect, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { api } from '../api'
import { day, plural, time } from '../components/format'
import { Empty, ErrorNote, Fields, Loaded, Page, Panel } from '../components/ui'
import type { ProfileOut } from '../types'
import { GmailPanel } from './Integrations'
import { useAuth, useSignOut } from '../auth'

export interface Activity { id: number; at: string; action: string; entity: string; entity_id: string; detail: Record<string, unknown> }
const ACTIONS: Record<string, string> = {
  'answer.saved': 'Saved an answer', 'application.prepared': 'Prepared an application', 'application.submit_approved': 'You approved a submission', 'application.submit_unclear': 'A submission had no clear result', 'application.submitted': 'Application submitted',
  'gmail.connected': 'Gmail connected', 'gmail.disconnected': 'Gmail disconnected', 'gmail.draft_created': 'Saved a draft to Gmail', 'profile.confirmed': 'You confirmed your profile', 'profile.saved': 'Profile saved', 'resume.created': 'Made a resume', 'settings.automation': 'Changed what JobHunt may do', 'settings.scoring': 'Changed scoring',
}
export function describe(a: Activity) {
  if (a.action === 'search.finished') return `Search finished: ${plural(Number(a.detail.matches ?? 0), 'match', 'matches')}, ${a.detail.new ?? 0} new`
  if (a.action === 'command') return `Ran ${String(a.detail.text ?? a.detail.command ?? a.entity_id ?? 'a command')}`
  return ACTIONS[a.action] ?? a.action.replace(/[._]/g, ' ')
}

const TABS = { search: 'Job search', automation: 'Automation', connections: 'Connections', account: 'Account', activity: 'Activity' }
export default function Settings() {
  const [params, setParams] = useSearchParams()
  const tab = params.get('tab') ?? 'search'
  return <Page title="Settings">
    <TabList value={tab} onChange={t => setParams({ tab: t }, { replace: true })} hasDivider>{Object.entries(TABS).map(([k, l]) => <Tab key={k} value={k} label={l} />)}</TabList>
    {tab === 'search' && <><Preferences /><Scoring /></>}{tab === 'automation' && <Automation />}{tab === 'connections' && <><Database /><GmailPanel /></>}{tab === 'account' && <Account />}{tab === 'activity' && <Log />}
  </Page>
}

function Preferences() {
  const q = useQuery({ queryKey: ['profile'], queryFn: () => api.get<ProfileOut>('/profile'), staleTime: Infinity })
  return <Panel title="What you’re looking for" action={<Button size="sm" label="Edit in Master Profile" href="/app/profile?tab=jobs" />}><Loaded query={q}>{({ profile: p, confirmed_at }) => <MetadataList>
    <MetadataListItem label="Target roles">{p.preferences.target_roles.join(', ') || 'Not set'}</MetadataListItem><MetadataListItem label="Cities">{p.preferences.cities.join(', ') || 'Not set'}</MetadataListItem><MetadataListItem label="Work modes">{p.preferences.work_modes.join(', ') || 'Any'}</MetadataListItem>
    <MetadataListItem label="Skipped companies">{p.preferences.skip_companies.join(', ') || 'None'}</MetadataListItem><MetadataListItem label="Profile confirmed">{confirmed_at ? day(confirmed_at) : 'Not yet'}</MetadataListItem>
  </MetadataList>}</Loaded></Panel>
}

type Prefs = Record<'skills' | 'experience' | 'location' | 'freshness' | 'salary' | 'max_age_days' | 'experience_tolerance_years' | 'daily_prepare_limit', number>
const WEIGHTS = [['skills', 'Skills', 40], ['experience', 'Experience', 20], ['location', 'City and work mode', 15], ['freshness', 'Freshness', 15], ['salary', 'Salary', 10]] as const
const RULES = [['max_age_days', 'Oldest posting to show, in days', 'Older jobs are dropped and counted'], ['experience_tolerance_years', 'Extra years to allow', 'How far above your experience a job may ask'], ['daily_prepare_limit', 'Applications to prepare each day', 'A few careful ones beat many quick ones']] as const
const pick = (x: Prefs) => Object.fromEntries([...WEIGHTS, ...RULES].map(([k]) => [k, x[k]])) as Prefs

function Scoring() {
  const q = useQuery({ queryKey: ['scoring'], queryFn: () => api.get<Prefs>('/settings/scoring') })
  return <Panel title="Scoring and limits"><Loaded query={q}>{p => <ScoringForm saved={p} />}</Loaded></Panel>
}
function ScoringForm({ saved }: { saved: Prefs }) {
  const client = useQueryClient()
  const [p, setP] = useState(pick(saved))
  useEffect(() => setP(pick(saved)), [saved])
  const save = useMutation({ meta: { done: 'Saved. Every job was scored again' }, mutationFn: () => api.put<Prefs>('/settings/scoring', p), onSuccess: () => client.invalidateQueries() })
  const total = WEIGHTS.reduce((n, [k]) => n + p[k], 0)
  const field = (k: keyof Prefs, label: string, hint?: string) => <NumberInput key={k} label={label} description={hint} min={0} max={k === 'max_age_days' ? 365 : 100} value={p[k]} onChange={v => setP(x => ({ ...x, [k]: v }))} />
  return <VStack gap={5}>
    <VStack gap={2}><Fields max={5}>{WEIGHTS.map(([k, l]) => field(k, l))}</Fields><Text color="secondary">Points for each part. {total === 100 ? 'They add up to 100.' : `They add up to ${total}, so scores are scaled to 100.`}</Text></VStack>
    <Fields>{RULES.map(([k, l, h]) => field(k, l, h))}</Fields><ErrorNote error={save.error} />
    <HStack gap={2} wrap="wrap"><Button variant="primary" label="Save and score again" isLoading={save.isPending} isDisabled={!total} onClick={() => save.mutate()} /><Button variant="ghost" label="Reset the points" onClick={() => setP({ ...p, ...Object.fromEntries(WEIGHTS.map(([k, , d]) => [k, d])) })} /></HStack>
  </VStack>
}

interface Permissions { read_gmail: boolean; fill_forms: boolean; submit_approved: boolean; browser: string; headless: boolean }
const PERMISSIONS = [['read_gmail', 'Read Gmail during searches', 'Job alerts from LinkedIn and Naukri, once Gmail is connected.'], ['fill_forms', 'Fill application forms', 'Opens the employer’s form in a browser window and stops before Submit.'], ['submit_approved', 'Submit forms I approve', 'Clicks Submit once, only after you’ve read the review and confirmed it.']] as const
const NEVER = ['Submit without your approval', 'Accept legal declarations or consent boxes', 'Solve a CAPTCHA, or enter a password or OTP', 'Give bank or government ID details, or pay a fee', 'Send an email or message']

function Automation() {
  const client = useQueryClient()
  const q = useQuery({ queryKey: ['automation'], queryFn: () => api.get<Permissions>('/settings/automation') })
  const save = useMutation({ meta: { done: 'Saved' }, mutationFn: ({ read_gmail, fill_forms, submit_approved }: Permissions) => api.put<Permissions>('/settings/automation', { read_gmail, fill_forms, submit_approved }), onSuccess: d => client.setQueryData(['automation'], d) })
  return <><Panel title="What JobHunt may do"><ErrorNote error={save.error} /><Loaded query={q}>{p => <VStack gap={5} className="max-w-[75ch]">{PERMISSIONS.map(([k, l, d]) => <Switch key={k} label={l} description={d} labelPosition="start" labelSpacing="spread" width="100%" value={p[k]} isDisabled={save.isPending} onChange={on => save.mutate({ ...p, [k]: on })} />)}<Text color="secondary">Forms open in {p.browser === 'chrome' ? 'Chrome' : p.browser}{p.headless ? ', without a visible window' : ', in a window you can watch'}.</Text></VStack>}</Loaded></Panel>
    <Panel title="What it never does"><List listStyle="disc" density="compact">{NEVER.map(n => <ListItem key={n} label={n} />)}</List></Panel></>
}

interface DatabaseInfo { host: string; latency_ms: number; migrations: { name: string; applied_at: string }[]; counts: Record<string, number> }
function Database() {
  const q = useQuery({ queryKey: ['database'], queryFn: () => api.get<DatabaseInfo>('/settings/database'), staleTime: 0 })
  return <Panel title="Turso database" action={q.data && <HStack gap={1.5} align="center"><span aria-hidden className="inline-flex"><StatusDot variant="success" label="" /></span><Text>Connected</Text></HStack>}><Loaded query={q}>{d => <><MetadataList>
    <MetadataListItem label="Host">{d.host}</MetadataListItem><MetadataListItem label="Response time">{d.latency_ms} ms</MetadataListItem><MetadataListItem label="Schema">{plural(d.migrations.length, 'migration')}, last applied {day(d.migrations.at(-1)?.applied_at)}</MetadataListItem>
    <MetadataListItem label="Stored">{Object.entries(d.counts).map(([k, n]) => `${n.toLocaleString('en-IN')} ${k}`).join(', ')}</MetadataListItem>
  </MetadataList><HStack><Button size="sm" label="Check again" isLoading={q.isFetching} onClick={() => q.refetch()} /></HStack></>}</Loaded></Panel>
}

function Log() {
  const q = useQuery({ queryKey: ['audit', 100], queryFn: () => api.get<Activity[]>('/audit?limit=100') })
  const where: Record<string, string> = { application: '/app/tracker/', resume: '/app/resumes/', job: '/app/jobs/' }
  return <Panel title="Activity" flush><Loaded query={q}>{l => l.length ? <List hasDividers density="compact">{l.map(a => <ListItem key={a.id} label={where[a.entity] && a.entity_id ? <Link href={where[a.entity] + a.entity_id}>{describe(a)}</Link> : describe(a)} endContent={<Text type="supporting" color="secondary">{time(a.at)}</Text>} />)}</List> : <Empty title="Nothing has happened yet" />}</Loaded></Panel>
}

function Account() {
  const auth = useAuth(), signOut = useSignOut()
  const [f, setF] = useState({ current: '', new: '', again: '' }), [tried, setTried] = useState(false)
  const save = useMutation({ meta: { done: 'Password changed. Other devices are signed out' }, mutationFn: () => api.post('/auth/password', { current: f.current, new: f.new }), onSuccess: () => { setF({ current: '', new: '', again: '' }); setTried(false) } })
  const bad = { current: !f.current && 'Enter your current password', new: f.new.length < 10 && 'Use 10 characters or more', again: f.again !== f.new && 'The passwords don’t match' }
  const field = (k: keyof typeof f, label: string, autoComplete: 'current-password' | 'new-password') => <TextInput type="password" label={label} autoComplete={autoComplete} value={f[k]} onChange={v => setF({ ...f, [k]: v })} status={tried && bad[k] ? { type: 'error', message: bad[k] } : undefined} />
  return <><Panel title="Signed in as" action={<Button size="sm" label="Sign out" onClick={signOut} />}><MetadataList><MetadataListItem label="Name">{auth.data?.name}</MetadataListItem><MetadataListItem label="Email">{auth.data?.email}</MetadataListItem></MetadataList></Panel>
    <Panel title="Change password"><form noValidate onSubmit={e => { e.preventDefault(); setTried(true); if (!Object.values(bad).some(Boolean)) save.mutate() }}><VStack gap={4}><Fields>{field('current', 'Current password', 'current-password')}{field('new', 'New password', 'new-password')}{field('again', 'New password again', 'new-password')}</Fields><ErrorNote error={save.error} /><HStack><Button type="submit" variant="primary" label="Change password" isLoading={save.isPending} /></HStack></VStack></form></Panel></>
}
