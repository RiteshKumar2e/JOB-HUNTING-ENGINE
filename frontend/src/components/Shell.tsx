import { AppShell } from '@astryxdesign/core/AppShell'
import { Avatar } from '@astryxdesign/core/Avatar'
import { Badge } from '@astryxdesign/core/Badge'
import { BreadcrumbItem, Breadcrumbs } from '@astryxdesign/core/Breadcrumbs'
import { DropdownMenu } from '@astryxdesign/core/DropdownMenu'
import { EmptyState } from '@astryxdesign/core/EmptyState'
import { Icon } from '@astryxdesign/core/Icon'
import { IconButton } from '@astryxdesign/core/IconButton'
import { Layout, LayoutContent, LayoutHeader } from '@astryxdesign/core/Layout'
import { List, ListItem } from '@astryxdesign/core/List'
import { MobileNavToggle } from '@astryxdesign/core/MobileNav'
import { Popover } from '@astryxdesign/core/Popover'
import { SideNav, SideNavHeading, SideNavItem, SideNavSection } from '@astryxdesign/core/SideNav'
import { HStack } from '@astryxdesign/core/Stack'
import { Text } from '@astryxdesign/core/Text'
import { useToast } from '@astryxdesign/core/Toast'
import { Typeahead, type SearchableItem } from '@astryxdesign/core/Typeahead'
import { useHotkeys, useMediaQuery } from '@astryxdesign/core/hooks'
import { useQuery } from '@tanstack/react-query'
import { BarChart3, Bell, Bookmark, Briefcase, CalendarCheck, FileText, LayoutDashboard, LogOut, MessageSquareText, Plug, Search, Server, Settings, SquareTerminal, UserRound, type LucideIcon } from 'lucide-react'
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import { useMe } from '../accounts'
import { api } from '../api'
import { Symbol } from '../brand/Logo'
import type { Dashboard, Job, ProfileOut } from '../types'
import { CommandDialog } from './CommandDialog'
import { applicationPath, sentence } from './format'
import { setNotifier } from './notify'
import { TitleContext } from './ui'

interface Destination { to: string; label: string; icon: LucideIcon; also?: string[] }
const MAIN: Destination[] = [
  { to: '/app', label: 'Overview', icon: LayoutDashboard },
  { to: '/app/jobs', label: 'Discover Jobs', icon: Search },
  { to: '/app/shortlist', label: 'Shortlisted', icon: Bookmark },
  { to: '/app/resumes', label: 'Resume Studio', icon: FileText },
  { to: '/app/applications', label: 'Applications', icon: Briefcase, also: ['/app/prepare', '/app/review'] },
  { to: '/app/tracker', label: 'Tracker', icon: CalendarCheck },
  { to: '/app/analytics', label: 'Analytics', icon: BarChart3 },
  { to: '/app/integrations', label: 'Integrations', icon: Plug },
  { to: '/app/settings', label: 'Settings', icon: Settings },
]
const YOU: Destination[] = [{ to: '/app/profile', label: 'Master Profile', icon: UserRound }, { to: '/app/answers', label: 'Answer Bank', icon: MessageSquareText }]
const isAt = (d: Destination, path: string) => [d.to, ...(d.also ?? [])].some(p => (p === '/app' ? path === '/app' : path === p || path.startsWith(p + '/')))

const useOverview = () => useQuery({ queryKey: ['dashboard'], queryFn: () => api.get<Dashboard>('/dashboard') })

export function Shell({ children }: { children: ReactNode }) {
  const { pathname } = useLocation()
  const [title, setTitle] = useState('')
  const [commands, setCommands] = useState(false)
  const content = useRef<HTMLDivElement>(null)
  const toast = useToast()
  const waiting = useOverview().data?.needs_you.length ?? 0
  const section = [...MAIN, ...YOU].find(d => isAt(d, pathname))
  useEffect(() => { setNotifier(text => toast({ body: text, type: 'info', isAutoHide: true, uniqueID: text })) }, [toast])
  useEffect(() => { content.current?.scrollTo(0, 0) }, [pathname])
  useEffect(() => { document.title = title ? `${title} · JobHunt` : 'JobHunt' }, [title])
  useHotkeys([{ keys: 'ctrl+k', onPress: () => setCommands(true), allowInInputs: true }, { keys: 'meta+k', onPress: () => setCommands(true), allowInInputs: true }])
  const item = (d: Destination) => <SideNavItem key={d.to} label={d.label} icon={d.icon} href={d.to} isSelected={isAt(d, pathname)} endContent={d.to === '/app/applications' && waiting ? <Badge label={waiting} /> : undefined} />

  const narrow = useMediaQuery('(max-width: 1279px)') // no room for both crumbs beside the search box

  return <AppShell variant="section" mobileNav={{ hasToggle: false }} sideNav={
    <SideNav collapsible header={<SideNavHeading heading="JobHunt" headingHref="/app" icon={<Symbol size={26} />} />}>
      <SideNavSection title="Main" isHeaderHidden>{MAIN.map(item)}</SideNavSection>
      <SideNavSection title="About you">{YOU.map(item)}</SideNavSection>
    </SideNav>}>
    <Layout height="fill"
      header={<LayoutHeader hasDivider padding={2}>
        <HStack align="center" gap={2} className="min-h-10 md:px-3">
          <MobileNavToggle />
          <div className="hidden min-w-0 flex-1 md:block">
            <Breadcrumbs>
              {section && section.label !== title && <BreadcrumbItem href={section.to}>{section.label}</BreadcrumbItem>}
              {(!narrow || !section || section.label === title) && <BreadcrumbItem isCurrent><Text maxLines={1} weight="medium" className="max-w-[40ch]">{title}</Text></BreadcrumbItem>}
            </Breadcrumbs>
          </div>
          <JobSearch />
          <IconButton variant="ghost" label="Commands" tooltip="Commands (Ctrl+K)" icon={<Icon icon={SquareTerminal} />} onClick={() => setCommands(true)} />
          <Notifications />
          <UserMenu />
        </HStack>
      </LayoutHeader>}
      content={<LayoutContent ref={content} padding={0} role="presentation">
        <TitleContext value={setTitle}><div className="mx-auto max-w-[1360px] px-4 pt-6 pb-28 md:px-8">{children}</div></TitleContext>
      </LayoutContent>} />
    <CommandDialog isOpen={commands} onClose={() => setCommands(false)} />
  </AppShell>
}

type Hit = SearchableItem & { detail: string; to: string }
function JobSearch() {
  const navigate = useNavigate()
  const typed = useRef('')
  const source = useMemo(() => ({
    bootstrap: (): Hit[] => [],
    search: async (q: string): Promise<Hit[]> => {
      const found = await api.get<{ total: number; jobs: Job[] }>(`/jobs?${new URLSearchParams({ q, limit: '6', show_old: 'true' })}`)
      const hits: Hit[] = found.jobs.map(j => ({ id: String(j.id), label: j.title, detail: j.company, to: `/app/jobs/${j.id}` }))
      return found.total > hits.length ? [...hits, { id: 'all', label: `See all ${found.total} results`, detail: '', to: `/app/jobs?q=${encodeURIComponent(q)}` }] : hits
    },
  }), [])
  return <Typeahead<Hit> label="Search jobs" isLabelHidden placeholder="Search jobs" startIcon="search" containerClassName="min-w-0 flex-1 md:max-w-72" value={null} searchSource={source} emptySearchText="No saved job matches"
    onChangeQuery={q => { typed.current = q }} onChange={hit => hit && navigate(hit.to)}
    renderItem={h => <span className="min-w-0"><Text display="block" maxLines={1}>{h.label}</Text>{h.detail && <Text type="supporting" color="secondary">{h.detail}</Text>}</span>} />
}

function Notifications() {
  const [open, setOpen] = useState(false)
  const d = useOverview().data
  const items = [
    ...(d?.needs_you ?? []).map(a => ({ key: `a${a.id}`, title: `${a.title}, ${a.company}`, why: a.status === 'NEEDS YOU' ? 'Has questions only you can answer' : 'Filled in and ready for your review', to: applicationPath(a.id, a.status) })),
    ...(d?.tracker.follow_ups_due ?? []).map(a => ({ key: `f${a.id}`, title: `${a.title}, ${a.company}`, why: 'Follow-up is due', to: `/app/tracker/${a.id}` })),
  ]
  return <Popover isOpen={open} onOpenChange={setOpen} alignment="end" width={340} padding={0} label="Notifications" presentation="adaptive" content={items.length
    ? <List hasDividers density="compact" header={<Text weight="semibold">Waiting for you</Text>}>{items.map(i => <ListItem key={i.key} label={i.title} description={i.why} href={i.to} onClick={() => setOpen(false)} />)}</List>
    : <EmptyState isCompact title="You’re up to date" description="Questions to answer, forms to review and follow-ups appear here." className="p-4" />}>
    <span className="relative inline-flex">
      <IconButton variant="ghost" label={items.length ? `Notifications, ${items.length} waiting` : 'Notifications'} icon={<Icon icon={Bell} />} />
      {items.length > 0 && <span aria-hidden className="pointer-events-none absolute top-1.5 right-1.5 size-2 rounded-full bg-accent-bg ring-2 ring-surface" />}
    </span>
  </Popover>
}

function UserMenu() {
  const navigate = useNavigate()
  const small = useMediaQuery('(max-width: 1023px)')
  const profile = useQuery({ queryKey: ['profile'], queryFn: () => api.get<ProfileOut>('/profile'), staleTime: Infinity })
  const me = useMe().data
  const name = profile.data?.profile.personal.name || me?.name || 'Profile'
  return <DropdownMenu hasChevron={!small} alignment="end" button={{ label: small ? `${name}, account menu` : sentence(name.split(' ')[0]), isIconOnly: small, variant: 'ghost', icon: <Avatar name={name} size={24} /> }}
    items={[...[...YOU, MAIN[8], ...(me?.admin ? [{ to: '/app/service', label: 'Service', icon: Server }] : [])].map(d => ({ label: d.label, icon: d.icon, onClick: () => navigate(d.to) })), ...(me ? [{ label: 'Sign out', icon: LogOut, onClick: () => { api.post('/auth/logout').finally(() => location.assign('/login')) } }] : [])]} />
}

