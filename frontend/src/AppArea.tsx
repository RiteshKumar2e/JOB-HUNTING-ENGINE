import { Button } from '@astryxdesign/core/Button'
import { Card } from '@astryxdesign/core/Card'
import { CodeBlock } from '@astryxdesign/core/CodeBlock'
import { EmptyState } from '@astryxdesign/core/EmptyState'
import { Heading } from '@astryxdesign/core/Heading'
import { Link } from '@astryxdesign/core/Link'
import { List, ListItem } from '@astryxdesign/core/List'
import { Spinner } from '@astryxdesign/core/Spinner'
import { HStack, VStack } from '@astryxdesign/core/Stack'
import { Text } from '@astryxdesign/core/Text'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { lazy, Suspense, useState, type ReactNode } from 'react'
import { Navigate, Route, Routes, useLocation } from 'react-router-dom'
import { useHealth, type Health } from './accounts'
import { api, ApiError, setAccess } from './api'
import { Shell } from './components/Shell'
import { TaskProvider } from './components/tasks'
import { ErrorNote, Page } from './components/ui'
import { PasswordInput } from './components/PasswordInput'
import { usePageMeta } from './site/meta'
import Dashboard from './pages/Dashboard'

const Admin = lazy(() => import('./pages/Account'))
const Analytics = lazy(() => import('./pages/Analytics'))
const Answers = lazy(() => import('./pages/Answers'))
const Applications = lazy(() => import('./pages/Applications'))
const Integrations = lazy(() => import('./pages/Integrations'))
const JobDetail = lazy(() => import('./pages/JobDetail'))
const Jobs = lazy(() => import('./pages/Jobs'))
const Prepare = lazy(() => import('./pages/Prepare'))
const ProfilePage = lazy(() => import('./pages/Profile'))
const Resumes = lazy(() => import('./pages/Resumes'))
const Review = lazy(() => import('./pages/Review'))
const Settings = lazy(() => import('./pages/Settings'))
const Shortlist = lazy(() => import('./pages/Shortlist'))
const Tracker = lazy(() => import('./pages/Tracker'))


/** The private dashboard. Explains what's missing before it can open. */
export default function AppArea() {
  usePageMeta('JobHunt', 'Your JobHunt dashboard.', true)
  const health = useHealth()
  const at = useLocation()
  const session = useQuery({ queryKey: ['session'], queryFn: () => api.get('/session'), enabled: !!health.data?.ok })
  if (health.isPending) return <Connecting />
  if (health.error) return <Gate title="The backend isn’t running"><Text as="p">Start it from the project folder. This page connects by itself.</Text><CodeBlock hasLanguageLabel={false} language="bash" code={'cd backend\n.venv\\Scripts\\python -m uvicorn app.main:app --port 8000'} /></Gate>
  if (!health.data!.ok) return <DatabaseHelp health={health.data!} />
  if (session.error instanceof ApiError && session.error.code === 'ACCESS_TOKEN_REQUIRED') return <Unlock />
  if (session.error instanceof ApiError && session.error.code === 'SIGN_IN') return <Navigate replace to={`/login${at.pathname === '/app' ? '' : `?next=${encodeURIComponent(at.pathname + at.search)}`}`} />
  if (health.data!.accounts && session.isPending) return <Connecting />
  return <TaskProvider><Shell><Suspense fallback={<Spinner aria-label="Loading" />}><Routes>
    <Route index element={<Dashboard />} /><Route path="jobs" element={<Jobs />} /><Route path="jobs/:id" element={<JobDetail />} /><Route path="shortlist" element={<Shortlist />} />
    <Route path="resumes" element={<Resumes />} /><Route path="resumes/:id" element={<Resumes />} />
    <Route path="applications" element={<Applications />} /><Route path="prepare" element={<Navigate replace to="/app/applications" />} /><Route path="review" element={<Navigate replace to="/app/applications?tab=review" />} />
    <Route path="prepare/:id" element={<Prepare />} /><Route path="review/:id" element={<Review />} />
    <Route path="tracker" element={<Tracker />} /><Route path="tracker/:id" element={<Tracker />} /><Route path="analytics" element={<Analytics />} />
    <Route path="integrations" element={<Integrations />} /><Route path="settings" element={<Settings />} /><Route path="profile" element={<ProfilePage />} /><Route path="answers" element={<Answers />} />
    {health.data!.accounts && <Route path="service" element={<Admin />} />}
    <Route path="*" element={<Page title="Page not found"><EmptyState title="There’s nothing at this address" actions={<Button label="Go to Overview" href="/app" />} /></Page>} />
  </Routes></Suspense></Shell></TaskProvider>
}

const Connecting = () => <HStack justify="center" className="pt-[30vh]"><Spinner aria-label="Connecting" /></HStack>
const Gate = ({ title, children }: { title: string; children: ReactNode }) => <main className="mx-auto max-w-xl px-4 pt-[12vh]"><Card padding={6}><VStack gap={4}><Heading level={1}>{title}</Heading>{children}</VStack></Card></main>

function DatabaseHelp({ health }: { health: Health }) {
  return <Gate title="Connect your Turso database">
    <ErrorNote error={new Error(health.message)} />
    {health.database === 'DATABASE_NOT_CONFIGURED' && <><Text as="p">JobHunt keeps everything in your own Turso database. There’s no local copy, so it can’t start without one.</Text>
      <List listStyle="decimal" density="compact"><ListItem label={<>Create a free database at <Link href="https://app.turso.tech" isExternalLink>app.turso.tech</Link></>} /><ListItem label="Copy its URL and create a token" /><ListItem label="Put both in backend/.env, then restart the backend" /></List>
      <CodeBlock hasLanguageLabel={false} language="bash" code={'TURSO_DATABASE_URL=libsql://your-database.turso.io\nTURSO_AUTH_TOKEN=your-token'} /></>}
    <Text as="p" color="secondary">This page checks again every few seconds.</Text>
  </Gate>
}

function Unlock() {
  const client = useQueryClient()
  const [token, setToken] = useState(''), [wrong, setWrong] = useState(false)
  return <Gate title="Open JobHunt"><form onSubmit={async e => { e.preventDefault(); setAccess(token); try { await api.get('/session'); client.invalidateQueries() } catch { setWrong(true) } }}><VStack gap={4}>
    <PasswordInput label="Access token" autoComplete="off" value={token} onChange={v => { setToken(v); setWrong(false) }} error={wrong && 'That token isn’t right. It’s APP_ACCESS_TOKEN in backend/.env.'} />
    <HStack><Button type="submit" variant="primary" label="Open" isDisabled={!token} /></HStack>
  </VStack></form></Gate>
}
