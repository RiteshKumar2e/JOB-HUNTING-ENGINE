import { useQuery, useQueryClient } from '@tanstack/react-query'
import { lazy, Suspense, useEffect, useState } from 'react'
import { Link, NavLink, Route, Routes, useLocation } from 'react-router-dom'
import { api, ApiError, setAccess } from './api'
import { CommandBar, TaskProvider } from './components/tasks'
import { Button, Card, ErrorNote, Page } from './components/ui'
import Dashboard from './pages/Dashboard'
import Jobs from './pages/Jobs'
import JobDetail from './pages/JobDetail'
import Shortlist from './pages/Shortlist'
import Prepare from './pages/Prepare'
import Review from './pages/Review'
import Tracker from './pages/Tracker'
import Integrations from './pages/Integrations'
import Settings from './pages/Settings'
import Answers from './pages/Answers'
import Resumes from './pages/Resumes'
import ProfilePage from './pages/Profile'

const Analytics = lazy(() => import('./pages/Analytics'))

const NAV: [string, [string, string][]][] = [
  ['', [['/', 'Dashboard']]],
  ['You', [['/profile', 'Master Profile'], ['/answers', 'Answer Bank']]],
  ['Jobs', [['/jobs', 'Job Discovery'], ['/shortlist', 'Shortlisted']]],
  ['Apply', [['/resumes', 'Resume Studio'], ['/prepare', 'Preparation'], ['/review', 'Review'], ['/tracker', 'Tracker']]],
  ['System', [['/analytics', 'Analytics'], ['/integrations', 'Integrations'], ['/settings', 'Settings']]],
]

interface Health { ok: boolean; database: string; message: string; access_token_required: boolean }

export default function App() {
  const health = useQuery({ queryKey: ['health'], queryFn: () => api.get<Health>('/health'), refetchInterval: q => (q.state.data?.ok ? false : 8000) })
  const session = useQuery({ queryKey: ['session'], queryFn: () => api.get('/session'), enabled: !!health.data?.ok })
  if (health.isPending) return <p className="p-8 text-soft">Connecting…</p>
  if (health.error) return <Gate title="Backend offline"><ErrorNote error={health.error} /><Code>cd backend{'\n'}.venv\Scripts\python -m uvicorn app.main:app --port 8000</Code></Gate>
  if (!health.data!.ok) return <DatabaseHelp health={health.data!} />
  if (session.error instanceof ApiError && session.error.status === 401) return <Login />
  return <TaskProvider><Shell /></TaskProvider>
}

const Code = ({ children }: { children: React.ReactNode }) => <pre className="overflow-x-auto rounded bg-sunk p-3 text-sm">{children}</pre>
const Gate = ({ title, children }: { title: string; children: React.ReactNode }) => <main className="mx-auto mt-[12vh] max-w-xl px-4"><Card title={title}><div className="space-y-3">{children}</div></Card></main>

function DatabaseHelp({ health }: { health: Health }) {
  return <Gate title="Connect your Turso database">
    <ErrorNote error={new Error(health.message)} />
    {health.database === 'DATABASE_NOT_CONFIGURED' && <><p>JobHunt keeps everything in your own Turso database. There’s no local copy, so it can’t start without one.</p>
      <ol className="list-decimal space-y-1 pl-5"><li>Create a free database at <a className="link" href="https://app.turso.tech" target="_blank" rel="noreferrer">app.turso.tech</a>.</li><li>Copy its URL and create a token.</li><li>Put both in <code>backend/.env</code> and restart the backend:</li></ol>
      <Code>TURSO_DATABASE_URL=libsql://your-database.turso.io{'\n'}TURSO_AUTH_TOKEN=your-token</Code></>}
    <p className="text-soft">This page checks again every few seconds.</p>
  </Gate>
}

function Login() {
  const client = useQueryClient()
  const [token, setToken] = useState('')
  const [wrong, setWrong] = useState(false)
  return <Gate title="Access token">
    <form className="space-y-3" onSubmit={async e => { e.preventDefault(); setAccess(token); try { await api.get('/session'); client.invalidateQueries() } catch { setWrong(true) } }}>
      <input autoFocus type="password" aria-label="Access token" className="input" value={token} onChange={e => { setToken(e.target.value); setWrong(false) }} />
      {wrong && <ErrorNote error={new Error('That token isn’t right. It’s APP_ACCESS_TOKEN in backend/.env.')} />}
      <Button type="submit" kind="primary">Open JobHunt</Button>
    </form>
  </Gate>
}

function Shell() {
  const [menu, setMenu] = useState(false)
  const { pathname } = useLocation()
  useEffect(() => { setMenu(false); window.scrollTo(0, 0) }, [pathname])
  return <div className="lg:grid lg:grid-cols-[208px_minmax(0,1fr)]">
    <aside className="border-line bg-sunk/60 lg:sticky lg:top-0 lg:h-screen lg:overflow-y-auto lg:border-r">
      <div className="flex items-center justify-between px-5 py-3 lg:py-5"><Link to="/" className="font-serif text-xl font-semibold text-brand">JobHunt</Link><Button small className="lg:hidden" aria-expanded={menu} onClick={() => setMenu(!menu)}>Menu</Button></div>
      <nav className={`${menu ? '' : 'hidden'} space-y-4 pb-5 lg:block`}>
        {NAV.map(([group, links]) => <div key={group}>{group && <p className="px-5 pb-1 text-[13px] text-soft">{group}</p>}
          {links.map(([to, label]) => <NavLink key={to} to={to} end={to === '/'} className={({ isActive }) => `block border-l-3 px-4.5 py-1.5 ${isActive ? 'border-brand bg-card font-semibold text-brand' : 'border-transparent hover:bg-card/70'}`}>{label}</NavLink>)}</div>)}
      </nav>
    </aside>
    <div className="min-w-0">
      <header className="sticky top-0 z-10 border-b border-line bg-paper/95 px-4 py-2.5 lg:px-8"><CommandBar /></header>
      <main className="mx-auto max-w-[1240px] px-4 py-6 pb-28 lg:px-8">
        <Suspense fallback={<p className="text-soft">Loading…</p>}>
          <Routes>
            <Route path="/" element={<Dashboard />} /><Route path="/profile" element={<ProfilePage />} /><Route path="/answers" element={<Answers />} />
            <Route path="/jobs" element={<Jobs />} /><Route path="/jobs/:id" element={<JobDetail />} /><Route path="/shortlist" element={<Shortlist />} />
            <Route path="/resumes" element={<Resumes />} /><Route path="/resumes/:id" element={<Resumes />} /><Route path="/prepare" element={<Prepare />} /><Route path="/prepare/:id" element={<Prepare />} />
            <Route path="/review" element={<Review />} /><Route path="/review/:id" element={<Review />} /><Route path="/tracker" element={<Tracker />} /><Route path="/tracker/:id" element={<Tracker />} />
            <Route path="/analytics" element={<Analytics />} /><Route path="/integrations" element={<Integrations />} /><Route path="/settings" element={<Settings />} />
            <Route path="*" element={<Page title="Page not found"><Link className="link" to="/">Back to the dashboard</Link></Page>} />
          </Routes>
        </Suspense>
      </main>
    </div>
  </div>
}
