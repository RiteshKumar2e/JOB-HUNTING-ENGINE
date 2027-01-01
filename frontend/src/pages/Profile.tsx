import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useEffect, useState, type ReactNode } from 'react'
import { useBlocker, useBeforeUnload } from '../components/unsaved'
import { api } from '../api'
import { Button, Card, day, ErrorNote, Labelled, ListInput, Loaded, Modal, Note, Page } from '../components/ui'
import type { Profile, ProfileOut, Track } from '../types'

const NEW_TRACK: Track = { name: '', summary: '', skills: [], experience: [], projects: [] }

export default function ProfilePage() {
  const q = useQuery({ queryKey: ['profile'], queryFn: () => api.get<ProfileOut>('/profile'), staleTime: Infinity })
  return <Loaded query={q}>{d => <Editor key={d.profile.personal.name ? 'p' : 'new'} saved={d} />}</Loaded>
}

function Editor({ saved }: { saved: ProfileOut }) {
  const client = useQueryClient()
  const [p, setP] = useState<Profile>(saved.profile)
  const [tab, setTab] = useState('basics')
  const [importing, setImporting] = useState(false)
  const [notes, setNotes] = useState<string[]>([])
  const dirty = JSON.stringify(p) !== JSON.stringify(saved.profile)
  useBeforeUnload(dirty)
  useBlocker(dirty)
  useEffect(() => { setP(saved.profile) }, [saved.profile])
  const done = (d: ProfileOut) => { client.setQueryData(['profile'], d); client.invalidateQueries({ predicate: x => x.queryKey[0] !== 'profile' }) }
  const save = useMutation({ mutationFn: () => api.put<ProfileOut>('/profile', p), onSuccess: d => { setNotes([]); done(d) } })
  const confirm = useMutation({ mutationFn: () => api.post<ProfileOut>('/profile/confirm'), onSuccess: done })
  const set = <K extends keyof Profile>(k: K, v: Profile[K]) => setP(x => ({ ...x, [k]: v }))
  const part = <K extends 'personal' | 'links' | 'preferences' | 'compensation' | 'notice' | 'relocation'>(k: K, v: Partial<Profile[K]>) => setP(x => ({ ...x, [k]: { ...x[k], ...v } }))
  const track = (i: number, v: Partial<Track>) => set('tracks', p.tracks.map((t, n) => (n === i ? { ...t, ...v } : t)))
  const missing = saved.checklist.filter(c => !c.done)
  const ti = tab.startsWith('track') ? Number(tab.slice(5)) : -1
  const t = p.tracks[ti]
  return <Page title="Master Profile" lead="The only source of facts for resumes, answers and scores. Anything not written here is never claimed."
    actions={<><Button onClick={() => setImporting(true)}>Import a resume</Button><Button kind={dirty ? 'primary' : 'secondary'} disabled={!dirty || save.isPending} onClick={() => save.mutate()}>{save.isPending ? 'Saving…' : dirty ? 'Save changes' : 'Saved'}</Button></>}>
    {notes.length > 0 && <Note>Imported, not saved yet. Check it, then save.<ul className="list-disc pl-5">{notes.map(n => <li key={n}>{n}</li>)}</ul></Note>}
    <ErrorNote error={save.error || confirm.error} />
    <div className="flex flex-wrap items-center justify-between gap-3 rounded-md border border-line bg-card px-4 py-3">
      <div>{saved.confirmed_at ? <p>You confirmed this profile on {day(saved.confirmed_at)}. Any change needs confirming again.</p> : <p><b>Is every line true?</b> Read each tab, then confirm. Searching and resumes stay off until you do.</p>}{missing.length > 0 && <p className="text-sm text-soft">Not filled in: {missing.map(m => m.label + (m.blocking ? ' (needed)' : '')).join(', ')}. Forms that ask for these will wait for you.</p>}</div>
      {!saved.confirmed_at && <Button kind="primary" disabled={dirty || confirm.isPending} title={dirty ? 'Save your changes first' : ''} onClick={() => confirm.mutate()}>Yes, every line is true</Button>}
    </div>
    <div role="tablist" className="flex flex-wrap gap-1 border-b border-line">{[['basics', 'Basics'], ['jobs', 'Job preferences and pay'], ...p.tracks.map((x, i) => [`track${i}`, `${x.name || 'Untitled'} resume`]), ['shared', 'Education and awards']].map(([k, l]) => <button key={k} role="tab" aria-selected={tab === k} onClick={() => setTab(k)} className={`-mb-px border-b-2 px-3 py-2 ${tab === k ? 'border-brand font-semibold text-brand' : 'border-transparent text-soft hover:text-ink'}`}>{l}</button>)}<button onClick={() => { set('tracks', [...p.tracks, NEW_TRACK]); setTab(`track${p.tracks.length}`) }} disabled={p.tracks.length >= 5} className="px-3 py-2 text-brand disabled:opacity-50">Add another</button></div>

    {tab === 'basics' && <Card title="You"><Grid>
      {([['name', 'Full name'], ['email', 'Email'], ['phone', 'Phone'], ['city', 'City']] as const).map(([k, l]) => <Labelled key={k} label={l}><input className="input" value={p.personal[k]} onChange={e => part('personal', { [k]: e.target.value })} /></Labelled>)}
      {([['linkedin', 'LinkedIn'], ['github', 'GitHub'], ['portfolio', 'Portfolio']] as const).map(([k, l]) => <Labelled key={k} label={l}><input className="input" value={p.links[k]} onChange={e => part('links', { [k]: e.target.value })} /></Labelled>)}
      <Labelled label="Other links" hint="Separate with commas"><ListInput value={p.links.other} onChange={v => part('links', { other: v })} /></Labelled>
      <Labelled label="Total experience, in months" hint="Your own count. It decides which jobs fit and is never worked out for you."><Num value={p.total_experience_months} onChange={v => set('total_experience_months', v)} /></Labelled>
    </Grid></Card>}

    {tab === 'jobs' && <div className="space-y-5">
      <Card title="What you’re looking for"><Grid>
        <Labelled label="Target roles" hint="Up to 3 job titles, separated by commas"><ListInput value={p.preferences.target_roles} onChange={v => part('preferences', { target_roles: v })} placeholder="Machine Learning Engineer, Backend Developer" /></Labelled>
        <Labelled label="Cities" hint="Separate with commas"><ListInput value={p.preferences.cities} onChange={v => part('preferences', { cities: v })} placeholder="Bengaluru, Pune, Kolkata" /></Labelled>
        <fieldset><legend className="mb-1 text-sm font-medium">Work modes</legend><div className="flex gap-4 py-1.5">{['remote', 'hybrid', 'office'].map(m => <label key={m} className="flex items-center gap-1.5 capitalize"><input type="checkbox" checked={p.preferences.work_modes.includes(m)} onChange={e => part('preferences', { work_modes: e.target.checked ? [...p.preferences.work_modes, m] : p.preferences.work_modes.filter(x => x !== m) })} />{m}</label>)}</div></fieldset>
        <Labelled label="Companies to skip" hint="Include your current employer"><ListInput value={p.preferences.skip_companies} onChange={v => part('preferences', { skip_companies: v })} /></Labelled>
        <Labelled label="Skip titles containing" hint="For example: senior, manager"><ListInput value={p.preferences.skip_title_words} onChange={v => part('preferences', { skip_title_words: v })} /></Labelled>
      </Grid></Card>
      <Card title="Pay, notice and moving"><Grid>
        <YesNo label="Are you a fresher, with no current CTC?" value={p.compensation.is_fresher} onChange={v => part('compensation', { is_fresher: v })} />
        <Labelled label="Current CTC (LPA)"><Num value={p.compensation.current_lpa} onChange={v => part('compensation', { current_lpa: v })} step={0.1} /></Labelled><Labelled label="Fixed, variable and ESOP split"><input className="input" value={p.compensation.current_breakup} onChange={e => part('compensation', { current_breakup: e.target.value })} /></Labelled>
        <Labelled label="Expected CTC (LPA)"><Num value={p.compensation.expected_lpa} onChange={v => part('compensation', { expected_lpa: v })} step={0.1} /></Labelled><Labelled label="Lowest you’d accept (LPA)" hint="Used for scoring only, never shown to employers"><Num value={p.compensation.minimum_lpa} onChange={v => part('compensation', { minimum_lpa: v })} step={0.1} /></Labelled>
        <Labelled label="Notice period (days)" hint="0 means you can join at once"><Num value={p.notice.days} onChange={v => part('notice', { days: v })} /></Labelled><YesNo label="Serving notice now?" value={p.notice.serving} onChange={v => part('notice', { serving: v })} /><YesNo label="Is buyout possible?" value={p.notice.buyout} onChange={v => part('notice', { buyout: v })} />
        <Labelled label="Earliest joining date"><input className="input" value={p.notice.earliest_joining} onChange={e => part('notice', { earliest_joining: e.target.value })} /></Labelled>
        <YesNo label="Ready to relocate?" value={p.relocation.willing} onChange={v => part('relocation', { willing: v })} /><Labelled label="Relocate to" hint="Empty means anywhere in India"><ListInput value={p.relocation.cities} onChange={v => part('relocation', { cities: v })} /></Labelled>
        <Labelled label="Work authorisation" hint="In your words, naming the country"><input className="input" value={p.work_authorization} onChange={e => set('work_authorization', e.target.value)} placeholder="Indian citizen, no visa needed for India" /></Labelled>
      </Grid><div className="mt-4"><Labelled label="Why are you leaving? (about 40 words)"><textarea className="input" rows={3} value={p.reason_for_leaving} onChange={e => set('reason_for_leaving', e.target.value)} /></Labelled></div></Card>
    </div>}

    {t && <div className="space-y-5">
      <Card title="About this version" action={<Button small kind="quiet" onClick={() => { if (window.confirm(`Remove the ${t.name || 'untitled'} resume from your profile? Nothing is lost until you save.`)) { set('tracks', p.tracks.filter((_, n) => n !== ti)); setTab('basics') } }}>Remove</Button>}><div className="space-y-4"><div className="max-w-xs"><Labelled label="Name" hint="For example ML or Software"><input className="input" value={t.name} onChange={e => track(ti, { name: e.target.value })} /></Labelled></div><Labelled label="Summary"><textarea className="input" rows={4} value={t.summary} onChange={e => track(ti, { summary: e.target.value })} /></Labelled></div></Card>
      <Rows title="Skills" items={t.skills} blank={{ category: '', items: [] }} onChange={v => track(ti, { skills: v })} render={(s, c) => <div className="grid gap-3 sm:grid-cols-[1fr_3fr]"><Labelled label="Category"><input className="input" value={s.category} onChange={e => c({ category: e.target.value })} /></Labelled><Labelled label="Skills"><ListInput value={s.items} onChange={v => c({ items: v })} /></Labelled></div>} />
      <Rows title="Jobs, internships and research" items={t.experience} blank={{ kind: 'internship', title: '', company: '', location: '', about: '', start: '', end: '', bullets: [] }} onChange={v => track(ti, { experience: v })} render={(x, c) => <><Grid>
        <Labelled label="Type"><select className="input" value={x.kind} onChange={e => c({ kind: e.target.value })}><option value="employment">Employment</option><option value="internship">Internship</option><option value="research">Research</option></select></Labelled>
        {([['title', 'Title'], ['company', 'Company or lab'], ['location', 'City'], ['about', 'What the company does'], ['start', 'Start'], ['end', 'End']] as const).map(([k, l]) => <Labelled key={k} label={l}><input className="input" value={x[k]} onChange={e => c({ [k]: e.target.value })} /></Labelled>)}</Grid><Bullets value={x.bullets} onChange={v => c({ bullets: v })} /></>} />
      <Rows title="Projects" items={t.projects} blank={{ name: '', date: '', tech: [], links: [], bullets: [] }} onChange={v => track(ti, { projects: v })} render={(x, c) => <><Grid><Labelled label="Name"><input className="input" value={x.name} onChange={e => c({ name: e.target.value })} /></Labelled><Labelled label="Date"><input className="input" value={x.date} onChange={e => c({ date: e.target.value })} /></Labelled><Labelled label="Tools used"><ListInput value={x.tech} onChange={v => c({ tech: v })} /></Labelled><Labelled label="Links"><ListInput value={x.links} onChange={v => c({ links: v })} /></Labelled></Grid><Bullets value={x.bullets} onChange={v => c({ bullets: v })} /></>} />
    </div>}

    {tab === 'shared' && <div className="space-y-5">
      <Simple title="Education" items={p.education} fields={{ degree: 'Degree', institution: 'Institution', location: 'City', grade: 'Grade', start: 'Start', end: 'End' }} onChange={v => set('education', v)} />
      <Simple title="Certifications" items={p.certifications} fields={{ name: 'Name', issuer: 'Issued by', date: 'Date' }} onChange={v => set('certifications', v)} />
      <Simple title="Awards and achievements" items={p.achievements} fields={{ title: 'Achievement', detail: 'Detail' }} onChange={v => set('achievements', v)} />
      <Simple title="Leadership" items={p.leadership} fields={{ role: 'Role', organisation: 'Organisation', start: 'Start', end: 'End', detail: 'Detail' }} onChange={v => set('leadership', v)} />
      <Card title="Publications"><Lines value={p.publications} onChange={v => set('publications', v)} label="Publication" /></Card>
    </div>}
    {importing && <Import tracks={p.tracks.map(x => x.name)} dirty={dirty} onClose={() => setImporting(false)} onDone={(profile, warnings, name) => { setP(profile); setNotes(warnings.length ? warnings : ['Everything was recognised.']); setImporting(false); setTab(`track${profile.tracks.findIndex(x => x.name === name)}`) }} />}
  </Page>
}

const Grid = ({ children }: { children: ReactNode }) => <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">{children}</div>
const Num = ({ value, onChange, step = 1 }: { value: number | null; onChange: (v: number | null) => void; step?: number }) => <input className="input" type="number" min={0} step={step} value={value ?? ''} placeholder="Not given" onChange={e => onChange(e.target.value === '' ? null : Number(e.target.value))} />
const YesNo = ({ label, value, onChange }: { label: string; value: boolean | null; onChange: (v: boolean | null) => void }) => <Labelled label={label}><select className="input" value={value === null ? '' : String(value)} onChange={e => onChange(e.target.value === '' ? null : e.target.value === 'true')}><option value="">Not given</option><option value="true">Yes</option><option value="false">No</option></select></Labelled>

function Rows<T>({ title, items, blank, onChange, render }: { title: string; items: T[]; blank: T; onChange: (v: T[]) => void; render: (item: T, change: (v: Partial<T>) => void) => ReactNode }) {
  return <Card title={title} action={<Button small onClick={() => onChange([...items, blank])}>Add</Button>}>{items.length ? <div className="divide-y divide-line [&>*]:py-4 [&>*:first-child]:pt-0 [&>*:last-child]:pb-0">{items.map((it, i) => <div key={i} className="space-y-3">{render(it, v => onChange(items.map((x, n) => (n === i ? { ...x, ...v } : x))))}<Button small kind="quiet" onClick={() => onChange(items.filter((_, n) => n !== i))}>Remove this</Button></div>)}</div> : <p className="text-soft">None added.</p>}</Card>
}
function Simple<T extends object>({ title, items, fields, onChange }: { title: string; items: T[]; fields: Record<keyof T & string, string>; onChange: (v: T[]) => void }) {
  const keys = Object.keys(fields) as (keyof T & string)[]
  return <Rows title={title} items={items} blank={Object.fromEntries(keys.map(k => [k, ''])) as T} onChange={onChange} render={(x, c) => <Grid>{keys.map(k => <Labelled key={k} label={fields[k]}><input className="input" value={String(x[k])} onChange={e => c({ [k]: e.target.value } as Partial<T>)} /></Labelled>)}</Grid>} />
}
const Lines = ({ value, onChange, label }: { value: string[]; onChange: (v: string[]) => void; label: string }) => <div className="space-y-2">{value.map((b, i) => <div key={i} className="flex gap-2"><textarea aria-label={`${label} ${i + 1}`} className="input" rows={2} value={b} onChange={e => onChange(value.map((x, n) => (n === i ? e.target.value : x)))} /><Button small kind="quiet" onClick={() => onChange(value.filter((_, n) => n !== i))}>Remove</Button></div>)}<Button small onClick={() => onChange([...value, ''])}>Add {label.toLowerCase()}</Button></div>
const Bullets = (p: { value: string[]; onChange: (v: string[]) => void }) => <div><p className="mb-1 text-sm font-medium">What you did</p><Lines {...p} label="Point" /></div>

function Import({ tracks, dirty, onClose, onDone }: { tracks: string[]; dirty: boolean; onClose: () => void; onDone: (p: Profile, warnings: string[], name: string) => void }) {
  const [name, setName] = useState('')
  const [file, setFile] = useState<File | null>(null)
  const go = useMutation({ mutationFn: () => api.upload<{ profile: Profile; warnings: string[] }>(`/profile/import?track=${encodeURIComponent(name.trim())}`, file!), onSuccess: r => onDone(r.profile, r.warnings, tracks.find(t => t.toLowerCase() === name.trim().toLowerCase()) ?? name.trim()) })
  const replaces = tracks.some(t => t.toLowerCase() === name.trim().toLowerCase())
  return <Modal title="Import a resume" onClose={onClose}>
    {dirty && <Note>Your unsaved changes will be replaced. Close this and save them first if you need them.</Note>}
    <Labelled label="Resume (PDF or Word, up to 5 MB)"><input className="input" type="file" accept=".pdf,.docx" onChange={e => setFile(e.target.files?.[0] ?? null)} /></Labelled>
    <Labelled label="What kind of resume is it?" hint={replaces ? `This replaces your current ${name.trim()} resume.` : 'A new name adds another version. An existing name replaces it.'}><input className="input" list="tracks" value={name} onChange={e => setName(e.target.value)} placeholder="ML, Software, Data…" /></Labelled><datalist id="tracks">{tracks.map(t => <option key={t} value={t} />)}</datalist>
    <ErrorNote error={go.error} /><Button kind="primary" disabled={!file || !name.trim() || go.isPending} onClick={() => go.mutate()}>{go.isPending ? 'Reading…' : 'Read it'}</Button>
  </Modal>
}
