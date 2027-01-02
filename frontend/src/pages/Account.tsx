import { Button } from '@astryxdesign/core/Button'
import { Dialog, DialogHeader } from '@astryxdesign/core/Dialog'
import { List, ListItem } from '@astryxdesign/core/List'
import { MetadataList, MetadataListItem } from '@astryxdesign/core/MetadataList'
import { HStack, VStack } from '@astryxdesign/core/Stack'
import { Switch } from '@astryxdesign/core/Switch'
import { Text } from '@astryxdesign/core/Text'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import { deviceName, useMe, type Me } from '../accounts'
import { api, download } from '../api'
import { day, plural, time } from '../components/format'
import { PasswordInput } from '../components/PasswordInput'
import { ErrorNote, Loaded, Note, Page, Panel } from '../components/ui'

/** Settings, Account. Shown only where people have accounts. */
export function Account() {
  const client = useQueryClient(), q = useMe()
  const end = useMutation({ mutationFn: (which: string) => api.delete<Me>(`/account/sessions/${which}`), onSuccess: d => client.setQueryData(['account'], d) })
  const save = useMutation({ meta: { done: 'Saved jobhunt-data.zip' }, mutationFn: () => download('/account/export', 'jobhunt-data.zip') })
  const [deleting, setDeleting] = useState(false)
  return <Loaded query={q}>{me => <>
    <Panel title="Your account"><MetadataList><MetadataListItem label="Name">{me.name}</MetadataListItem><MetadataListItem label="Email">{me.email}</MetadataListItem><MetadataListItem label="Member since">{day(me.created_at)}</MetadataListItem><MetadataListItem label="Plan">{me.plan.label}, up to {plural(me.plan.daily_prepare, 'application')} prepared a day</MetadataListItem></MetadataList></Panel>
    <ChangePassword />
    <Panel title="Where you’re signed in" flush action={me.sessions.length > 1 && <Button size="sm" label="Sign out the others" isLoading={end.isPending} onClick={() => end.mutate('others')} />}><ErrorNote error={end.error} />
      <List hasDividers>{me.sessions.map(s => <ListItem key={s.id} label={deviceName(s.device)} description={`Since ${time(s.created_at)}`} endContent={s.here ? <Text color="secondary">This device</Text> : <Button size="sm" variant="ghost" label="Sign out" isDisabled={end.isPending} onClick={() => end.mutate(s.id)} />} />)}</List></Panel>
    <Panel title="Your data"><Text className="max-w-[75ch]">The download holds your profile, answers, jobs, applications, settings and every resume. Deleting your account removes all of it from JobHunt for good. What you sent to employers stays with them.</Text><ErrorNote error={save.error} />
      <HStack gap={2} wrap="wrap"><Button label="Download my data" isLoading={save.isPending} onClick={() => save.mutate()} /><Button variant="ghost" label="Delete my account" onClick={() => setDeleting(true)} /></HStack></Panel>
    {deleting && <Delete onClose={() => setDeleting(false)} />}
  </>}</Loaded>
}

function ChangePassword() {
  const [old, setOld] = useState(''), [next, setNext] = useState('')
  const save = useMutation({ meta: { done: 'Password changed. Other devices were signed out' }, mutationFn: () => api.post('/account/password', { old, new: next }), onSuccess: () => { setOld(''); setNext('') } })
  return <Panel title="Password"><form onSubmit={e => { e.preventDefault(); save.mutate() }}><VStack gap={4} className="max-w-md">
    <PasswordInput autoComplete="current-password" label="Current password" value={old} onChange={setOld} /><PasswordInput autoComplete="new-password" label="New password" description="10 characters or more" value={next} onChange={setNext} />
    <ErrorNote error={save.error} /><HStack><Button type="submit" label="Change password" isLoading={save.isPending} isDisabled={!old || next.length < 10} /></HStack></VStack></form></Panel>
}

function Delete({ onClose }: { onClose: () => void }) {
  const [password, setPassword] = useState('')
  const remove = useMutation({ mutationFn: () => api.post('/account/delete', { password }), onSuccess: () => location.assign('/') })
  return <Dialog isOpen onOpenChange={open => !open && onClose()} purpose="form" width={480}><DialogHeader title="Delete your account?" onOpenChange={onClose} />
    <form onSubmit={e => { e.preventDefault(); remove.mutate() }}><VStack gap={4} className="p-4"><Text>This can’t be undone. Download your data first if you want to keep it.</Text>
      <PasswordInput autoComplete="current-password" label="Password" value={password} onChange={setPassword} /><ErrorNote error={remove.error} />
      <HStack gap={2} justify="end"><Button variant="ghost" label="Keep my account" onClick={onClose} /><Button type="submit" variant="destructive" label="Delete everything" isLoading={remove.isPending} isDisabled={!password} /></HStack></VStack></form></Dialog>
}

interface Report { accounts: number; verified: number; new_this_week: number; signed_in_this_week: number; failed_sign_ins_today: number; automation_paused: boolean; mail: boolean; provisioning: boolean; gmail: boolean; daily_runs_now: number; at_once: number }
/** For whoever runs the service. Counts only: nobody's profile, resumes or mail can be opened from here. */
export default function Admin() {
  const client = useQueryClient()
  const q = useQuery({ queryKey: ['admin'], queryFn: () => api.get<Report>('/admin'), refetchInterval: 30_000 })
  const pause = useMutation({ mutationFn: (paused: boolean) => api.put<Report>('/admin/automation', { paused }), onSuccess: d => client.setQueryData(['admin'], d) })
  return <Page title="Service" lead="Counts only. Nobody’s profile, resumes, answers or mail can be opened from here."><Loaded query={q}>{r => <>
    {!r.mail && <Note title="Nobody can register yet">Set SMTP_HOST and MAIL_FROM in backend/.env, so that addresses can be verified.</Note>}{!r.provisioning && <Note title="New accounts can’t get a database yet">Set TURSO_API_TOKEN and TURSO_ORG in backend/.env.</Note>}{!r.gmail && <Note title="Gmail isn’t available">Set the Google values in backend/.env.</Note>}
    <Panel title="Accounts"><MetadataList><MetadataListItem label="Registered">{r.accounts}</MetadataListItem><MetadataListItem label="Verified">{r.verified}</MetadataListItem><MetadataListItem label="New in 7 days">{r.new_this_week}</MetadataListItem><MetadataListItem label="Signed in within 7 days">{r.signed_in_this_week}</MetadataListItem><MetadataListItem label="Failed sign-ins in 24 hours">{r.failed_sign_ins_today}</MetadataListItem></MetadataList></Panel>
    <Panel title="Daily runs"><ErrorNote error={pause.error} /><VStack gap={4} className="max-w-[75ch]"><Switch label="Pause daily runs for everyone" description="Stops the ones going on now and starts no more until you switch this off." labelPosition="start" labelSpacing="spread" width="100%" value={r.automation_paused} isDisabled={pause.isPending} onChange={on => pause.mutate(on)} /><Text color="secondary">{r.daily_runs_now} running now, {r.at_once} at most.</Text></VStack></Panel>
  </>}</Loaded></Page>
}
