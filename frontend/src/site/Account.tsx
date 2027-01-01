import { Banner } from '@astryxdesign/core/Banner'
import { Button } from '@astryxdesign/core/Button'
import { Card } from '@astryxdesign/core/Card'
import { Heading } from '@astryxdesign/core/Heading'
import { Link } from '@astryxdesign/core/Link'
import { VStack } from '@astryxdesign/core/Stack'
import { Text } from '@astryxdesign/core/Text'
import { TextInput } from '@astryxdesign/core/TextInput'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useState, type ReactNode } from 'react'
import { Navigate, useSearchParams } from 'react-router-dom'
import { api, ApiError } from '../api'
import { safeNext, useAuth } from '../auth'
import { usePageMeta } from './meta'
import { Site } from './Site'

const validEmail = (v: string) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v.trim())
const error = (message: string | false | undefined) => (message ? { type: 'error' as const, message } : undefined)

function Frame({ title, lead, children }: { title: string; lead: string; children: ReactNode }) {
  const auth = useAuth()
  const [params] = useSearchParams()
  if (auth.data?.signed_in) return <Navigate replace to={safeNext(params.get('next'))} />
  return <Site><div className="mx-auto max-w-[460px] px-5 py-12 md:py-20"><Card padding={6}><VStack gap={5}>
    <VStack gap={1}><Heading level={1}>{title}</Heading><Text as="p" color="secondary">{lead}</Text></VStack>
    {auth.error && <Banner status="error" title="JobHunt can’t be reached" description={auth.error.message} endContent={<Button label="Try again" isLoading={auth.isFetching} onClick={() => auth.refetch()} />} />}
    {children}
  </VStack></Card></div></Site>
}

/** Sends the form, then lets the sign-in state decide where to go. */
function useEnter(path: string) {
  const client = useQueryClient()
  return useMutation({ mutationFn: (body: object) => api.post(path, body), onSuccess: () => client.invalidateQueries({ queryKey: ['auth'] }) })
}

export function Login() {
  usePageMeta('Sign in | JobHunt', 'Sign in to your JobHunt dashboard.', true)
  const auth = useAuth(), enter = useEnter('/auth/login')
  const [params] = useSearchParams()
  const [email, setEmail] = useState(''), [password, setPassword] = useState(''), [tried, setTried] = useState(false)
  const bad = { email: !validEmail(email) && 'Enter your email address', password: !password && 'Enter your password' }
  return <Frame title="Sign in" lead={params.get('next') ? 'Sign in to open that page.' : 'Welcome back.'}>
    <form noValidate onSubmit={e => { e.preventDefault(); setTried(true); if (!bad.email && !bad.password) enter.mutate({ email, password }) }}><VStack gap={4}>
      <TextInput type="email" autoComplete="username" label="Email" value={email} onChange={setEmail} status={error(tried && bad.email)} />
      <TextInput type="password" autoComplete="current-password" label="Password" value={password} onChange={setPassword} status={error(tried && bad.password)} />
      {enter.error && <Banner status="error" title={enter.error.message} />}
      <Button type="submit" variant="primary" size="lg" className="min-h-11" label="Sign in" isLoading={enter.isPending} />
    </VStack></form>
    {auth.data?.registered === false ? <Text as="p">No account has been made here yet. <Link href="/register">Create it</Link></Text> : <Text as="p" color="secondary">Forgot your password? The <Link href="/docs#password">documentation</Link> shows how to reset it on your computer.</Text>}
  </Frame>
}

export function Register() {
  usePageMeta('Create your account | JobHunt', 'Create the account for your JobHunt installation.', true)
  const auth = useAuth(), enter = useEnter('/auth/register')
  const [f, setF] = useState({ name: '', email: '', password: '', again: '', setup_key: '', website: '' }), [tried, setTried] = useState(false)
  const set = (k: keyof typeof f) => (v: string) => setF(x => ({ ...x, [k]: v }))
  const key = auth.data?.setup_key_required
  const bad = { name: !f.name.trim() && 'Enter your name', email: !validEmail(f.email) && 'Enter an email address, like name@example.com', password: f.password.length < 10 && 'Use 10 characters or more', again: f.again !== f.password && 'The passwords don’t match', setup_key: !!key && !f.setup_key && 'Enter the setup key' }
  const taken = auth.data?.registered || (enter.error instanceof ApiError && enter.error.code === 'ACCOUNT_EXISTS')
  if (taken) return <Frame title="This JobHunt has an owner" lead="Each installation has one account, and it has already been created."><Button variant="primary" size="lg" className="min-h-11" label="Sign in" href="/login" /></Frame>
  return <Frame title="Create your account" lead="It protects your profile and applications on this installation.">
    <form noValidate onSubmit={e => { e.preventDefault(); setTried(true); if (!Object.values(bad).some(Boolean)) { const { again: _, ...body } = f; enter.mutate(body) } }}><VStack gap={4}>
      <TextInput autoComplete="name" label="Your name" value={f.name} onChange={set('name')} status={error(tried && bad.name)} />
      <TextInput type="email" autoComplete="username" label="Email" description="Used to sign in. JobHunt doesn’t send you mail." value={f.email} onChange={set('email')} status={error(tried && bad.email)} />
      <TextInput type="password" autoComplete="new-password" label="Password" description="10 characters or more" value={f.password} onChange={set('password')} status={error(tried && bad.password)} />
      <TextInput type="password" autoComplete="new-password" label="Password again" value={f.again} onChange={set('again')} status={error(tried && bad.again)} />
      {key && <TextInput type="password" autoComplete="off" label="Setup key" description="APP_ACCESS_TOKEN from backend/.env" value={f.setup_key} onChange={set('setup_key')} status={error(tried && bad.setup_key)} />}
      <div aria-hidden className="absolute -left-[9999px]"><label>Leave this empty<input tabIndex={-1} autoComplete="off" value={f.website} onChange={e => set('website')(e.target.value)} /></label></div>
      {enter.error && <Banner status="error" title={enter.error.message} />}
      <Button type="submit" variant="primary" size="lg" className="min-h-11" label="Create account" isLoading={enter.isPending} />
      <Text as="p" color="secondary">By creating it you accept the <Link href="/terms">terms</Link> and the <Link href="/privacy">privacy policy</Link>.</Text>
    </VStack></form>
  </Frame>
}
