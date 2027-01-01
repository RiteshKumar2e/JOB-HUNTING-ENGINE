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
import { useQuery } from '@tanstack/react-query'
import { lazy, Suspense, type ReactNode } from 'react'
import { Navigate, Route, Routes, useLocation } from 'react-router-dom'
import { api } from './api'
import { useAuth } from './auth'
import { Shell } from './components/Shell'
import { TaskProvider } from './components/tasks'
import { ErrorNote, Page } from './components/ui'
import { usePageMeta } from './site/meta'
import Dashboard from './pages/Dashboard'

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

interface Health { ok: boolean; database: string; message: string }

/** The private dashboard. Explains what's missing before it can open, and sends visitors to sign in. */
export default function AppArea() {
  const { pathname, search } = useLocation()
  usePageMeta('JobHunt', 'Your JobHunt dashboard.', true)
  const health = useQuery({ queryKey: ['health'], queryFn: () => api.get<Health>('/health'), refetchInterval: q => (q.state.data?.ok ? false : 8000) })
  const auth = useAuth()
  if (health.isPending) return <Connecting />
  if (health.error) return <Gate title="The backend isn’t running"><Text as="p">Start it from the project folder. This page connects by itself.</Text><CodeBlock hasLanguageLabel={false} language="bash" code={'cd backend\n.venv\\Scripts\\python -m uvicorn app.main:app --port 8000'} /></Gate>
  if (!health.data!.ok) return <DatabaseHelp health={health.data!} />
  if (auth.error) return <Gate title="JobHunt can’t check who you are"><ErrorNote error={auth.error} /><HStack><Button label="Try again" isLoading={auth.isFetching} onClick={() => auth.refetch()} /></HStack></Gate>
  if (!auth.data) return <Connecting />
  if (!auth.data.signed_in) return <Navigate replace to={`/login?next=${encodeURIComponent(pathname + search)}`} />
  return <TaskProvider><Shell><Suspense fallback={<Spinner aria-label="Loading" />}><Routes>
    <Route index element={<Dashboard />} /><Route path="jobs" element={<Jobs />} /><Route path="jobs/:id" element={<JobDetail />} /><Route path="shortlist" element={<Shortlist />} />
    <Route path="resumes" element={<Resumes />} /><Route path="resumes/:id" element={<Resumes />} />
    <Route path="applications" element={<Applications />} /><Route path="prepare" element={<Navigate replace to="/app/applications" />} /><Route path="review" element={<Navigate replace to="/app/applications?tab=review" />} />
    <Route path="prepare/:id" element={<Prepare />} /><Route path="review/:id" element={<Review />} />
    <Route path="tracker" element={<Tracker />} /><Route path="tracker/:id" element={<Tracker />} /><Route path="analytics" element={<Analytics />} />
    <Route path="integrations" element={<Integrations />} /><Route path="settings" element={<Settings />} /><Route path="profile" element={<ProfilePage />} /><Route path="answers" element={<Answers />} />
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
