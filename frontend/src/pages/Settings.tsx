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
import { TimeInput, type TimeInputProps } from '@astryxdesign/core/TimeInput'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useEffect, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { useHealth } from '../accounts'
import { api } from '../api'
import { day, plural, time } from '../components/format'
import { Empty, ErrorNote, Fields, Loaded, Page, Panel } from '../components/ui'
import type { ProfileOut } from '../types'
import { Account } from './Account'
import { Phone } from './Phone'
import { GmailPanel } from './Integrations'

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

const TABS = { search: 'Job search', automation: 'Automation', connections: 'Connections', phone: 'Phone', activity: 'Activity' }
export default function Settings() {
  const [params, setParams] = useSearchParams()
  const tab = params.get('tab') ?? 'search', accounts = useHealth().data?.accounts
  return <Page title="Settings">
    <TabList value={tab} onChange={t => setParams({ tab: t }, { replace: true })} hasDivider>{Object.entries(TABS).map(([k, l]) => <Tab key={k} value={k} label={l} />)}{accounts && <Tab value="account" label="Account" />}</TabList>
    {tab === 'search' && <><Preferences /><Scoring /></>}{tab === 'automation' && <Automation />}{tab === 'connections' && <><Database /><GmailPanel /></>}{tab === 'phone' && <Phone />}{tab === 'activity' && <Log />}{tab === 'account' && accounts && <Account />}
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

type ISOTimeString = NonNullable<TimeInputProps['value']>
interface Rules { read_gmail: boolean; fill_forms: boolean; submit_approved: boolean; daily_run: boolean; daily_time: string; auto_prepare: boolean; auto_min_score: number; auto_fill: boolean }
interface Permissions extends Rules { browser: string; headless: boolean }
const PERMISSIONS = [['read_gmail', 'Read Gmail during searches', 'Job alerts from LinkedIn and Naukri, once Gmail is connected.'], ['fill_forms', 'Fill application forms', 'Opens the employer’s form in a browser window and stops before Submit.'], ['submit_approved', 'Submit forms I approve', 'Clicks Submit once, only after you’ve read the review and confirmed it.']] as const
const NEVER = ['Submit without your approval', 'Accept legal declarations or consent boxes', 'Solve a CAPTCHA, or enter a password or OTP', 'Give bank or government ID details, or pay a fee', 'Send an email or message']

function Automation() {
  const client = useQueryClient()
  const q = useQuery({ queryKey: ['automation'], queryFn: () => api.get<Permissions>('/settings/automation') })
  const save = useMutation({ meta: { done: 'Saved' }, mutationFn: ({ browser: _b, headless: _h, ...rules }: Permissions) => api.put<Permissions>('/settings/automation', rules), onSuccess: d => { client.setQueryData(['automation'], d); client.invalidateQueries({ queryKey: ['daily'] }) } })
  return <><Loaded query={q}>{p => <DailyRules key={`${p.daily_time}${p.auto_min_score}`} saved={p} busy={save.isPending} onSave={save.mutate} />}</Loaded>
    <Panel title="What JobHunt may do"><ErrorNote error={save.error} /><Loaded query={q}>{p => <VStack gap={5} className="max-w-[75ch]">{PERMISSIONS.map(([k, l, d]) => <Switch key={k} label={l} description={d} labelPosition="start" labelSpacing="spread" width="100%" value={p[k]} isDisabled={save.isPending} onChange={on => save.mutate({ ...p, [k]: on })} />)}<Text color="secondary">Forms open in {p.browser === 'chrome' ? 'Chrome' : p.browser}{p.headless ? ', without a visible window' : ', in a window you can watch'}.</Text></VStack>}</Loaded></Panel>
    <Panel title="What it never does"><List listStyle="disc" density="compact">{NEVER.map(n => <ListItem key={n} label={n} />)}</List></Panel></>
}

const STEPS = [['auto_prepare', 'Prepare the best matches', 'Makes a resume and answers for each, up to your daily number.'], ['auto_fill', 'Fill their forms', 'Opens each form, fills it and stops. You read it and press Submit.']] as const
function DailyRules({ saved, busy, onSave }: { saved: Permissions; busy: boolean; onSave: (p: Permissions) => void }) {
  const [at, setAt] = useState(saved.daily_time), [score, setScore] = useState(saved.auto_min_score)
  const off = busy || !saved.daily_run
  return <Panel title="Every day, by itself">
    <VStack gap={5} className="max-w-[75ch]">
      <Switch label="Look for jobs every day" description="Runs once a day while JobHunt is open on this computer. If the computer was off at that time, it runs when JobHunt next starts." labelPosition="start" labelSpacing="spread" width="100%" value={saved.daily_run} isDisabled={busy} onChange={daily_run => onSave({ ...saved, daily_run })} />
      {STEPS.map(([k, l, d]) => <Switch key={k} label={l} description={d} labelPosition="start" labelSpacing="spread" width="100%" value={saved[k]} isDisabled={off || (k === 'auto_fill' && !saved.fill_forms)} onChange={on => onSave({ ...saved, [k]: on })} />)}
      <Fields max={2}><TimeInput label="Start at" value={at as ISOTimeString} isDisabled={off} onChange={v => v && setAt(v.slice(0, 5))} /><NumberInput label="Lowest score to prepare" min={0} max={100} value={score} isDisabled={off || !saved.auto_prepare} onChange={setScore} /></Fields>
      <HStack><Button label="Save time and score" isLoading={busy} isDisabled={off || (at === saved.daily_time && score === saved.auto_min_score)} onClick={() => onSave({ ...saved, daily_time: at, auto_min_score: score })} /></HStack>
    </VStack>
  </Panel>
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
