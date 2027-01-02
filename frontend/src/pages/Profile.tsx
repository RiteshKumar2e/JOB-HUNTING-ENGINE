import { AlertDialog } from '@astryxdesign/core/AlertDialog'
import { Button } from '@astryxdesign/core/Button'
import { CheckboxInput } from '@astryxdesign/core/CheckboxInput'
import { CheckboxList, CheckboxListItem } from '@astryxdesign/core/CheckboxList'
import { Dialog, DialogHeader } from '@astryxdesign/core/Dialog'
import { FileInput } from '@astryxdesign/core/FileInput'
import { HStack, VStack } from '@astryxdesign/core/Stack'
import { Tab, TabList } from '@astryxdesign/core/TabList'
import { Text } from '@astryxdesign/core/Text'
import { TextArea } from '@astryxdesign/core/TextArea'
import { TextInput } from '@astryxdesign/core/TextInput'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { useSearchParams } from 'react-router-dom'
import { Upload } from 'lucide-react'
import { api } from '../api'
import { SaveFile } from '../components/SaveFile'
import { day } from '../components/format'
import { ErrorNote, Fields, ListField, Loaded, Note, OptionalNumber, Page, Panel, Pick, RemoveIcon, YesNo } from '../components/ui'
import { useTasks } from '../components/tasks'
import { UnsavedGuard } from '../components/unsaved'
import type { Profile, ProfileOut, Track } from '../types'

const NEW_TRACK: Track = { name: '', summary: '', skills: [], experience: [], projects: [] }

export default function ProfilePage() {
  const q = useQuery({ queryKey: ['profile'], queryFn: () => api.get<ProfileOut>('/profile'), staleTime: Infinity })
  return <Loaded query={q} rows={8}>{d => <Editor saved={d} />}</Loaded>
}

function Editor({ saved }: { saved: ProfileOut }) {
  const client = useQueryClient()
  const { watch } = useTasks()
  const [params] = useSearchParams()
  const [p, setP] = useState<Profile>(saved.profile)
  const [tab, setTab] = useState(['basics', 'jobs', 'shared'].includes(params.get('tab') ?? '') ? params.get('tab')! : 'basics')
  const [importing, setImporting] = useState<string | null>(null), [removing, setRemoving] = useState(false), [confirming, setConfirming] = useState(false)
  const [notes, setNotes] = useState<string[]>([])
  const dirty = JSON.stringify(p) !== JSON.stringify(saved.profile)
  useEffect(() => { setP(saved.profile) }, [saved.profile])
  const done = (d: ProfileOut) => { client.setQueryData(['profile'], d); client.invalidateQueries({ predicate: x => x.queryKey[0] !== 'profile' }) }
  const save = useMutation({ meta: { done: 'Profile saved' }, mutationFn: () => api.put<ProfileOut>('/profile', p), onSuccess: d => { setNotes([]); done(d) } })
  const confirm = useMutation({ meta: { done: 'Profile confirmed' }, mutationFn: () => api.post<ProfileOut>('/profile/confirm'), onSettled: () => setConfirming(false), onSuccess: async d => {
    done(d)
    // The first search starts by itself. After that, searching is the user's call.
    if (!(await api.get<unknown[]>('/searches')).length) watch((await api.post<{ task_id: number }>('/commands', { text: 'RUN' })).task_id)
  } })
  const set = <K extends keyof Profile>(k: K, v: Profile[K]) => setP(x => ({ ...x, [k]: v }))
  const part = <K extends 'personal' | 'links' | 'preferences' | 'compensation' | 'notice' | 'relocation'>(k: K, v: Partial<Profile[K]>) => setP(x => ({ ...x, [k]: { ...x[k], ...v } }))
  const track = (i: number, v: Partial<Track>) => setP(x => ({ ...x, tracks: x.tracks.map((t, n) => (n === i ? { ...t, ...v } : t)) }))
  const missing = saved.checklist.filter(c => !c.done)
  const ti = tab.startsWith('track') ? Number(tab.slice(5)) : -1, t = p.tracks[ti]
  return <Page title="Master Profile" lead="The only source of facts for resumes, answers and scores. Anything not written here is never claimed."
    actions={<><SaveFile name="master_profile.md" label="Download" /><Button label="Upload resume" icon={<Upload size={16} aria-hidden />} onClick={() => setImporting('')} /><Button variant={dirty ? 'primary' : 'secondary'} label={dirty ? 'Save changes' : 'Saved'} isDisabled={!dirty} isLoading={save.isPending} onClick={() => save.mutate()} /></>}>
    <UnsavedGuard active={dirty} />
    {notes.length > 0 && <Note title="Imported, but not saved yet. Check it, then save.">{notes.map(n => <Text as="p" display="block" color="inherit" key={n}>{n}</Text>)}</Note>}
    <ErrorNote error={save.error || confirm.error} />
    {saved.confirmed_at ? <Note tone="good" title={`You confirmed this profile on ${day(saved.confirmed_at)}`}>{missing.length ? `Not filled in: ${missing.map(m => m.label).join(', ')}. Forms that ask for these will wait for you.` : 'Any change needs confirming again.'}</Note>
      : <Note title="Is every line true?" action={<Button variant="primary" label="Yes, confirm it" isDisabled={dirty} tooltip={dirty ? 'Save your changes first' : undefined} onClick={() => setConfirming(true)} />}>Read each tab, then confirm. Searching and resumes stay off until you do.{missing.length > 0 && ` Not filled in: ${missing.map(m => m.label + (m.blocking ? ' (needed)' : '')).join(', ')}.`}</Note>}
    <HStack gap={2} align="center"><div className="min-w-0 flex-1"><TabList value={tab} onChange={setTab} hasDivider><Tab value="basics" label="Basics" /><Tab value="jobs" label="Preferences and pay" />{p.tracks.map((x, i) => <Tab key={i} value={`track${i}`} label={`${x.name || 'Untitled'} resume`} />)}<Tab value="shared" label="Education and awards" /></TabList></div>
      <Button size="sm" variant="ghost" label="New resume" isDisabled={p.tracks.length >= 5} onClick={() => { set('tracks', [...p.tracks, NEW_TRACK]); setTab(`track${p.tracks.length}`) }} /></HStack>

    {tab === 'basics' && <Panel title="You"><Fields>
      {([['name', 'Full name'], ['email', 'Email'], ['phone', 'Phone'], ['city', 'City']] as const).map(([k, l]) => <TextInput key={k} label={l} type={k === 'email' ? 'email' : k === 'phone' ? 'tel' : 'text'} value={p.personal[k]} onChange={v => part('personal', { [k]: v })} />)}
      {([['linkedin', 'LinkedIn'], ['github', 'GitHub'], ['portfolio', 'Portfolio']] as const).map(([k, l]) => <TextInput key={k} label={l} value={p.links[k]} onChange={v => part('links', { [k]: v })} />)}
      <ListField label="Other links" hint="Separate with commas" value={p.links.other} onChange={other => part('links', { other })} />
      <OptionalNumber label="Total experience" units="months" hint="Your own count. It decides which jobs fit." value={p.total_experience_months} onChange={v => set('total_experience_months', v)} />
    </Fields></Panel>}

    {tab === 'jobs' && <><Panel title="What you’re looking for"><Fields max={2}>
      <ListField label="Target roles" hint="Up to 3 job titles, separated by commas" value={p.preferences.target_roles} onChange={target_roles => part('preferences', { target_roles })} placeholder="Machine Learning Engineer, Backend Developer" />
      <ListField label="Cities" hint="Separate with commas" value={p.preferences.cities} onChange={cities => part('preferences', { cities })} placeholder="Bengaluru, Pune, Kolkata" />
      <ListField label="Companies to skip" hint="Include your current employer" value={p.preferences.skip_companies} onChange={skip_companies => part('preferences', { skip_companies })} />
      <ListField label="Skip titles containing" hint="For example: senior, manager" value={p.preferences.skip_title_words} onChange={skip_title_words => part('preferences', { skip_title_words })} />
      <CheckboxList label="Work modes" value={p.preferences.work_modes} onChange={work_modes => part('preferences', { work_modes })}><CheckboxListItem value="remote" label="Remote" /><CheckboxListItem value="hybrid" label="Hybrid" /><CheckboxListItem value="office" label="Office" /></CheckboxList>
    </Fields></Panel>
    <Panel title="Pay"><Fields>
      <YesNo label="Are you a fresher, with no current CTC?" value={p.compensation.is_fresher} onChange={is_fresher => part('compensation', { is_fresher })} />
      <OptionalNumber label="Current CTC" units="LPA" step={0.1} value={p.compensation.current_lpa} onChange={current_lpa => part('compensation', { current_lpa })} /><TextInput label="Fixed, variable and ESOP split" value={p.compensation.current_breakup} onChange={current_breakup => part('compensation', { current_breakup })} />
      <OptionalNumber label="Expected CTC" units="LPA" step={0.1} value={p.compensation.expected_lpa} onChange={expected_lpa => part('compensation', { expected_lpa })} /><OptionalNumber label="Lowest you’d accept" units="LPA" step={0.1} hint="For scoring only, never shown to employers" value={p.compensation.minimum_lpa} onChange={minimum_lpa => part('compensation', { minimum_lpa })} />
    </Fields></Panel>
    <Panel title="Notice and moving"><Fields>
      <OptionalNumber label="Notice period" units="days" hint="0 means you can join at once" value={p.notice.days} onChange={days => part('notice', { days })} /><YesNo label="Serving notice now?" value={p.notice.serving} onChange={serving => part('notice', { serving })} /><YesNo label="Is buyout possible?" value={p.notice.buyout} onChange={buyout => part('notice', { buyout })} />
      <TextInput label="Earliest joining date" value={p.notice.earliest_joining} onChange={earliest_joining => part('notice', { earliest_joining })} /><YesNo label="Ready to relocate?" value={p.relocation.willing} onChange={willing => part('relocation', { willing })} /><ListField label="Relocate to" hint="Empty means anywhere in India" value={p.relocation.cities} onChange={cities => part('relocation', { cities })} />
      <TextInput label="Work authorisation" description="In your words, naming the country" value={p.work_authorization} onChange={v => set('work_authorization', v)} placeholder="Indian citizen, no visa needed for India" />
    </Fields><TextArea label="Why are you leaving?" description="About 40 words" value={p.reason_for_leaving} onChange={v => set('reason_for_leaving', v)} /></Panel></>}

    {t && <><Panel title="About this resume" action={<HStack gap={1}><Button size="sm" label="Upload a newer file" onClick={() => setImporting(t.name)} /><Button size="sm" variant="ghost" label="Remove" onClick={() => setRemoving(true)} /></HStack>}><div className="max-w-xs"><TextInput label="Name" description="For example ML or Software" value={t.name} onChange={name => track(ti, { name })} /></div><TextArea label="Summary" rows={4} value={t.summary} onChange={summary => track(ti, { summary })} /></Panel>
      <Rows title="Skills" items={t.skills} blank={{ category: '', items: [] }} onChange={skills => track(ti, { skills })} render={(s, c) => <div className="grid gap-4 sm:grid-cols-[minmax(0,1fr)_minmax(0,3fr)]"><TextInput label="Category" value={s.category} onChange={category => c({ category })} /><ListField label="Skills" value={s.items} onChange={items => c({ items })} /></div>} />
      <Rows title="Jobs, internships and research" items={t.experience} blank={{ kind: 'internship', title: '', company: '', location: '', about: '', start: '', end: '', bullets: [] }} onChange={experience => track(ti, { experience })} render={(x, c) => <><Fields>
        <Pick label="Type" value={x.kind} onChange={kind => c({ kind })} options={[['employment', 'Employment'], ['internship', 'Internship'], ['research', 'Research']]} />
        {([['title', 'Title'], ['company', 'Company or lab'], ['location', 'City'], ['about', 'What the company does'], ['start', 'Start'], ['end', 'End']] as const).map(([k, l]) => <TextInput key={k} label={l} value={x[k]} onChange={v => c({ [k]: v })} />)}</Fields><Lines heading="What you did" label="Point" value={x.bullets} onChange={bullets => c({ bullets })} /></>} />
      <Rows title="Projects" items={t.projects} blank={{ name: '', date: '', tech: [], links: [], bullets: [] }} onChange={projects => track(ti, { projects })} render={(x, c) => <><Fields max={2}><TextInput label="Name" value={x.name} onChange={name => c({ name })} /><TextInput label="Date" value={x.date} onChange={date => c({ date })} /><ListField label="Tools used" value={x.tech} onChange={tech => c({ tech })} /><ProjectLinks value={x.links} onChange={links => c({ links })} /></Fields><Lines heading="What you did" label="Point" value={x.bullets} onChange={bullets => c({ bullets })} /></>} /></>}

    {tab === 'shared' && <>
      <Simple title="Education" items={p.education} fields={{ degree: 'Degree', institution: 'Institution', location: 'City', grade: 'Grade', start: 'Start', end: 'End' }} onChange={v => set('education', v)} />
      <Simple title="Certifications" items={p.certifications} fields={{ name: 'Name', issuer: 'Issued by', date: 'Date' }} onChange={v => set('certifications', v)} />
      <Simple title="Awards and achievements" items={p.achievements} fields={{ title: 'Achievement', detail: 'Detail' }} onChange={v => set('achievements', v)} />
      <Simple title="Leadership" items={p.leadership} fields={{ role: 'Role', organisation: 'Organisation', start: 'Start', end: 'End', detail: 'Detail' }} onChange={v => set('leadership', v)} />
      <Panel title="Publications" action={<Button size="sm" label="Upload resume" onClick={() => setImporting('')} />}><Lines label="Publication" value={p.publications} onChange={v => set('publications', v)} /></Panel></>}

    <AlertDialog isOpen={confirming} onOpenChange={setConfirming} title="Is every line true?" description="Resumes and form answers will be built from this profile and sent to employers in your name. Your first search starts once you confirm." cancelLabel="Keep checking" actionLabel="Yes, every line is true" actionVariant="primary" isActionLoading={confirm.isPending} onAction={() => confirm.mutate()} />
    <AlertDialog isOpen={removing} onOpenChange={setRemoving} title={`Remove the ${t?.name || 'untitled'} resume?`} description="It leaves your profile once you save. Resumes already made for jobs are kept." actionLabel="Remove" onAction={() => { set('tracks', p.tracks.filter((_, n) => n !== ti)); setTab('basics'); setRemoving(false) }} />
    {importing !== null && <Import initial={importing} tracks={p.tracks.map(x => x.name)} dirty={dirty} onClose={() => setImporting(null)} onDone={(profile, warnings, name) => { setP(profile); setNotes(warnings.length ? warnings : ['Everything was recognised.']); setImporting(null); setTab(`track${profile.tracks.findIndex(x => x.name === name)}`) }} />}
  </Page>
}

function Rows<T>({ title, items, blank, onChange, render }: { title: string; items: T[]; blank: T; onChange: (v: T[]) => void; render: (item: T, change: (v: Partial<T>) => void) => ReactNode }) {
  return <Panel title={title} action={<Button size="sm" label="Add" onClick={() => onChange([...items, blank])} />}>{items.length ? <div className="divide-y divide-border">{items.map((it, i) => <VStack key={i} gap={4} className="py-5 first:pt-0 last:pb-0">{render(it, v => onChange(items.map((x, n) => (n === i ? { ...x, ...v } : x))))}<HStack><Button size="sm" variant="ghost" label="Remove this entry" onClick={() => onChange(items.filter((_, n) => n !== i))} /></HStack></VStack>)}</div> : <Text color="secondary">None added.</Text>}</Panel>
}
function Simple<T extends object>({ title, items, fields, onChange }: { title: string; items: T[]; fields: Record<keyof T & string, string>; onChange: (v: T[]) => void }) {
  const keys = Object.keys(fields) as (keyof T & string)[]
  return <Rows title={title} items={items} blank={Object.fromEntries(keys.map(k => [k, ''])) as T} onChange={onChange} render={(x, c) => <Fields>{keys.map(k => <TextInput key={k} label={fields[k]} value={String(x[k])} onChange={v => c({ [k]: v } as Partial<T>)} />)}</Fields>} />
}
const Lines = ({ heading, value, onChange, label }: { heading?: string; value: string[]; onChange: (v: string[]) => void; label: string }) => <VStack gap={2}>{heading && <Text weight="medium">{heading}</Text>}{value.map((b, i) => <HStack key={i} gap={2} align="start"><TextArea width="100%" isLabelHidden label={`${label} ${i + 1}`} rows={2} value={b} onChange={v => onChange(value.map((x, n) => (n === i ? v : x)))} /><RemoveIcon label={`Remove ${label.toLowerCase()} ${i + 1}`} onClick={() => onChange(value.filter((_, n) => n !== i))} /></HStack>)}<HStack><Button size="sm" label={`Add a ${label.toLowerCase()}`} onClick={() => onChange([...value, ''])} /></HStack></VStack>

const isGithub = (url: string) => /^(https?:\/\/)?(www\.)?github\.com(\/|$)/i.test(url)
/** The profile keeps one list of links per project; here each kind has its own box. */
function ProjectLinks({ value, onChange }: { value: string[]; onChange: (v: string[]) => void }) {
  const split = (v: string[]) => { const github = v.find(isGithub) ?? '', live = v.find(u => !isGithub(u)) ?? ''; return { github, live, more: v.filter(u => u !== github && u !== live) } }
  const [x, setX] = useState(() => split(value))
  const sent = useRef(value)
  useEffect(() => { if (sent.current !== value) { sent.current = value; setX(split(value)) } }, [value])
  const put = (v: Partial<typeof x>) => { const next = { ...x, ...v }; setX(next); sent.current = [next.live, next.github, ...next.more].map(u => u.trim()).filter(Boolean); onChange(sent.current) }
  return <>
    <TextInput type="url" label="GitHub link" placeholder="https://github.com/you/project" value={x.github} onChange={github => put({ github })} status={x.github && !isGithub(x.github) ? { type: 'error', message: 'This should be a github.com address' } : undefined} />
    <TextInput type="url" label="Live link" placeholder="https://" value={x.live} onChange={live => put({ live })} status={isGithub(x.live) ? { type: 'error', message: 'Put this one under GitHub link' } : undefined} />
    {x.more.length > 0 && <ListField label="Other links" value={x.more} onChange={more => put({ more })} />}
  </>
}

function Import({ initial, tracks, dirty, onClose, onDone }: { initial: string; tracks: string[]; dirty: boolean; onClose: () => void; onDone: (p: Profile, warnings: string[], name: string) => void }) {
  const [name, setName] = useState(initial), [understood, setUnderstood] = useState(false)
  const [file, setFile] = useState<File | null>(null)
  const same = tracks.find(t => t.toLowerCase() === name.trim().toLowerCase())
  const go = useMutation({ mutationFn: () => api.upload<{ profile: Profile; warnings: string[] }>(`/profile/import?track=${encodeURIComponent(name.trim())}`, file!), onSuccess: r => onDone(r.profile, r.warnings, same ?? name.trim()) })
  return <Dialog isOpen onOpenChange={open => !open && onClose()} purpose="form" width={520}>
    <DialogHeader title="Upload your resume" subtitle="You check everything before it’s saved." onOpenChange={onClose} />
    <VStack gap={4}>
      <FileInput label="Resume" description="PDF or Word, up to 5 MB" accept=".pdf,.docx" maxSize={5 * 1024 * 1024} value={file} onChange={v => setFile(Array.isArray(v) ? v[0] : v)} />
      <TextInput label="What kind of resume is it?" description={same ? `This replaces your current ${same} resume.` : 'A new name adds another resume. An existing name replaces it.'} value={name} onChange={setName} placeholder="ML, Software, Data…" />
      {dirty && <CheckboxInput label="Replace my unsaved changes" description="Close this and save them first if you need them." value={understood} onChange={setUnderstood} />}
      <ErrorNote error={go.error} /><HStack><Button variant="primary" label="Read it" isLoading={go.isPending} isDisabled={!file || !name.trim() || (dirty && !understood)} onClick={() => go.mutate()} /></HStack>
    </VStack>
  </Dialog>
}
