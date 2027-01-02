import { Banner } from '@astryxdesign/core/Banner'
import { Button } from '@astryxdesign/core/Button'
import { Card } from '@astryxdesign/core/Card'
import { Heading } from '@astryxdesign/core/Heading'
import { Link } from '@astryxdesign/core/Link'
import { Spinner } from '@astryxdesign/core/Spinner'
import { VStack } from '@astryxdesign/core/Stack'
import { Text } from '@astryxdesign/core/Text'
import { TextInput } from '@astryxdesign/core/TextInput'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { Navigate, useNavigate, useSearchParams } from 'react-router-dom'
import { safeNext, useHealth } from '../accounts'
import { api } from '../api'
import { PasswordInput } from '../components/PasswordInput'
import { usePageMeta } from './meta'
import { Site } from './Site'

const validEmail = (v: string) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v.trim())
const error = (message: string | false) => (message ? { type: 'error' as const, message } : undefined)
const newPassword = (v: string) => v.length < 10 && 'Use 10 characters or more'
const Failed = ({ error: e }: { error: Error | null }) => e && <Banner status="error" title={e.message} />

/** These pages exist only where people have accounts. Anywhere else the dashboard opens directly. */
function Frame({ title, lead, children }: { title: string; lead?: string; children: ReactNode }) {
  const health = useHealth()
  if (health.data && !health.data.accounts) return <Navigate replace to="/app" />
  return <Site logoOnly><div className="mx-auto max-w-[460px] px-5 py-12 md:py-20"><Card padding={6}><VStack gap={5}>
    <VStack gap={1}><Heading level={1}>{title}</Heading>{lead && <Text as="p" color="secondary">{lead}</Text>}</VStack>
    {health.error && <Banner status="error" title="JobHunt can’t be reached" description="Try again in a minute." />}
    {children}
  </VStack></Card></div></Site>
}

export function Login() {
  usePageMeta('Sign in | JobHunt', 'Sign in to your JobHunt dashboard.', true)
  const client = useQueryClient(), navigate = useNavigate()
  const [params] = useSearchParams()
  const [email, setEmail] = useState(''), [password, setPassword] = useState(''), [tried, setTried] = useState(false)
  const enter = useMutation({ mutationFn: () => api.post('/auth/login', { email, password }), onSuccess: () => { client.clear(); navigate(safeNext(params.get('next')), { replace: true }) } })
  const bad = { email: !validEmail(email) && 'Enter your email address', password: !password && 'Enter your password' }
  return <Frame title="Sign in" lead={params.get('next') ? 'Sign in to open that page.' : 'Welcome back.'}>
    <form noValidate onSubmit={e => { e.preventDefault(); setTried(true); if (!bad.email && !bad.password) enter.mutate() }}><VStack gap={4}>
      <TextInput type="email" autoComplete="username" label="Email" value={email} onChange={setEmail} status={error(tried && bad.email)} />
      <PasswordInput autoComplete="current-password" label="Password" value={password} onChange={setPassword} error={tried && bad.password} />
      <Failed error={enter.error} />
      <Button type="submit" variant="primary" size="lg" className="min-h-11" label="Sign in" isLoading={enter.isPending} />
    </VStack></form>
    <Text as="p"><Link href="/forgot-password">Forgot password</Link></Text>
    <Text as="p" color="secondary">New here? <Link href="/register">Create an account</Link></Text>
  </Frame>
}

export function Register() {
  usePageMeta('Create your account | JobHunt', 'Create a JobHunt account.')
  const [f, setF] = useState({ name: '', email: '', password: '' }), [tried, setTried] = useState(false)
  const set = (k: keyof typeof f) => (v: string) => setF(x => ({ ...x, [k]: v }))
  const join = useMutation({ mutationFn: () => api.post('/auth/register', f) })
  const bad = { name: !f.name.trim() && 'Enter your name', email: !validEmail(f.email) && 'Enter an email address, like name@example.com', password: newPassword(f.password) }
  if (join.isSuccess) return <Frame title="Check your email"><Text as="p">We sent a link to <strong>{f.email}</strong>. Open it to finish. It works for 24 hours.</Text><Text as="p" color="secondary">Nothing there? Look in the spam folder, or <Link as="button" onClick={() => join.reset()}>try again</Link>.</Text></Frame>
  return <Frame title="Create your account" lead="Your profile, resumes and applications are kept in a database of your own.">
    <form noValidate onSubmit={e => { e.preventDefault(); setTried(true); if (!Object.values(bad).some(Boolean)) join.mutate() }}><VStack gap={4}>
      <TextInput autoComplete="name" label="Your name" value={f.name} onChange={set('name')} status={error(tried && bad.name)} />
      <TextInput type="email" autoComplete="username" label="Email" value={f.email} onChange={set('email')} status={error(tried && bad.email)} />
      <PasswordInput autoComplete="new-password" label="Password" description="10 characters or more" value={f.password} onChange={set('password')} error={tried && bad.password} />
      <Failed error={join.error} />
      <Button type="submit" variant="primary" size="lg" className="min-h-11" label="Create account" isLoading={join.isPending} />
    </VStack></form>
    <Text as="p" color="secondary">By continuing you agree to the <Link href="/terms">terms</Link> and <Link href="/privacy">privacy policy</Link>.</Text>
    <Text as="p" color="secondary">Already have an account? <Link href="/login">Sign in</Link></Text>
  </Frame>
}

export function Forgot() {
  usePageMeta('Forgot password | JobHunt', 'Get a link to choose a new password.', true)
  const [email, setEmail] = useState(''), [tried, setTried] = useState(false)
  const ask = useMutation({ mutationFn: () => api.post('/auth/forgot', { email }) })
  const bad = !validEmail(email) && 'Enter your email address'
  if (ask.isSuccess) return <Frame title="Check your email"><Text as="p">If <strong>{email}</strong> has an account, a link to choose a new password is on its way. It works for 1 hour.</Text><Text as="p"><Link href="/login">Back to sign in</Link></Text></Frame>
  return <Frame title="Forgot password" lead="We’ll email you a link to choose a new one.">
    <form noValidate onSubmit={e => { e.preventDefault(); setTried(true); if (!bad) ask.mutate() }}><VStack gap={4}>
      <TextInput type="email" autoComplete="username" label="Email" value={email} onChange={setEmail} status={error(tried && bad)} /><Failed error={ask.error} />
      <Button type="submit" variant="primary" size="lg" className="min-h-11" label="Send the link" isLoading={ask.isPending} />
    </VStack></form><Text as="p"><Link href="/login">Back to sign in</Link></Text>
  </Frame>
}

/** The one-time code after the #. It's taken out of the address bar straight away. */
function useCode() {
  const [code] = useState(() => location.hash.slice(1))
  useEffect(() => { if (code) history.replaceState(history.state, '', location.pathname) }, [code])
  return code
}

export function Reset() {
  usePageMeta('Choose a new password | JobHunt', 'Choose a new password.', true)
  const token = useCode()
  const [password, setPassword] = useState(''), [tried, setTried] = useState(false)
  const save = useMutation({ mutationFn: () => api.post('/auth/reset', { token, password }) })
  const bad = newPassword(password)
  if (!token) return <Frame title="This link isn’t complete"><Text as="p">Copy the whole link from the email, or <Link href="/forgot-password">ask for a new one</Link>.</Text></Frame>
  if (save.isSuccess) return <Frame title="Password changed" lead="You were signed out on every device."><Button variant="primary" size="lg" className="min-h-11" label="Sign in" href="/login" /></Frame>
  return <Frame title="Choose a new password">
    <form noValidate onSubmit={e => { e.preventDefault(); setTried(true); if (!bad) save.mutate() }}><VStack gap={4}>
      <PasswordInput autoComplete="new-password" label="New password" description="10 characters or more" value={password} onChange={setPassword} error={tried && bad} /><Failed error={save.error} />
      <Button type="submit" variant="primary" size="lg" className="min-h-11" label="Save password" isLoading={save.isPending} />
    </VStack></form>
  </Frame>
}

export function Verify() {
  usePageMeta('Verify your email | JobHunt', 'Finish making your account.', true)
  const token = useCode(), sent = useRef(false)
  const check = useMutation({ mutationFn: () => api.post('/auth/verify', { token }) })
  useEffect(() => { if (token && !sent.current) { sent.current = true; check.mutate() } }, []) // eslint-disable-line react-hooks/exhaustive-deps
  if (check.isSuccess) return <Frame title="Your email is verified" lead="Sign in to start with your resume."><Button variant="primary" size="lg" className="min-h-11" label="Sign in" href="/login" /></Frame>
  if (token && !check.error) return <Frame title="Verifying your email"><Spinner aria-label="Verifying" /></Frame>
  return <Frame title="This link didn’t work"><Text as="p">{check.error?.message ?? 'Copy the whole link from the email.'}</Text><Text as="p">To get a new one, use <Link href="/forgot-password">Forgot password</Link>.</Text></Frame>
}
