import { Button } from '@astryxdesign/core/Button'
import { IconButton } from '@astryxdesign/core/IconButton'
import { Link } from '@astryxdesign/core/Link'
import { Text } from '@astryxdesign/core/Text'
import { Menu, X } from 'lucide-react'
import { useEffect, useState, type ReactNode } from 'react'
import { Link as RouterLink, useLocation } from 'react-router-dom'
import { useAuth } from '../auth'
import { Logo } from '../brand/Logo'
import { Consent, reopenConsent } from './consent'

export const REPO = 'https://github.com/RiteshKumar2e/JOB-HUNTING-ENGINE'
export const WIDTH = 'mx-auto w-full max-w-[1200px] px-5 md:px-8'
const NAV = [['Product', '/#product'], ['Features', '/#features'], ['How it works', '/#how'], ['Pricing', '/#pricing']] as const

/** Header and footer around every public page. Also takes you to the section a link names. */
export function Site({ children, logoOnly }: { children: ReactNode; /** no menu and no footer, for the account pages */ logoOnly?: boolean }) {
  const { pathname, hash, key } = useLocation()
  useEffect(() => {
    const target = hash && document.getElementById(hash.slice(1))
    if (target) target.scrollIntoView()
    else window.scrollTo(0, 0)
  }, [pathname, hash, key])
  return <div className="flex min-h-dvh flex-col bg-body">
    <a href="#content" className="sr-only focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:z-50 focus:bg-surface focus:px-4 focus:py-2">Skip to content</a>
    <Header logoOnly={logoOnly} />
    <main id="content" className="flex-1">{children}</main>
    {!logoOnly && <Footer />}
    <Consent />
  </div>
}

function Header({ logoOnly }: { logoOnly?: boolean }) {
  const [open, setOpen] = useState(false)
  const { key } = useLocation()
  const inside = useAuth().data?.signed_in
  useEffect(() => setOpen(false), [key])
  useEffect(() => {
    if (!open) return
    const close = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false) }
    addEventListener('keydown', close)
    return () => removeEventListener('keydown', close)
  }, [open])
  const item = 'rounded-sm text-primary hover:text-accent focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-accent'
  return <header className="sticky top-0 z-30 border-b border-border bg-body">
    <div className={`${WIDTH} flex h-16 items-center justify-between gap-6`}>
      <RouterLink to="/" aria-label="JobHunt home" className={item}><Logo height={30} /></RouterLink>
      {!logoOnly && <><nav aria-label="Main" className="hidden gap-8 lg:flex">{NAV.map(([l, to]) => <RouterLink key={to} to={to} className={item}>{l}</RouterLink>)}</nav>
      <div className="flex items-center gap-2">
        {inside ? <Button variant="primary" label="Open dashboard" href="/app" /> : <><span className="hidden sm:block"><Button variant="ghost" label="Sign in" href="/login" /></span><Button variant="primary" label="Get started" href="/register" /></>}
        <span className="lg:hidden"><IconButton variant="ghost" label={open ? 'Close menu' : 'Open menu'} aria-expanded={open} aria-controls="site-menu" icon={open ? <X size={20} /> : <Menu size={20} />} onClick={() => setOpen(!open)} /></span>
      </div></>}
    </div>
    {open && <nav id="site-menu" aria-label="Main" className="absolute inset-x-0 top-full border-y border-border bg-surface lg:hidden">
      <ul className={`${WIDTH} divide-y divide-border`}>{[...NAV, ...(inside ? [] : [['Sign in', '/login'] as const])].map(([l, to]) => <li key={to}><RouterLink to={to} className={`${item} block py-3.5 text-lg`}>{l}</RouterLink></li>)}</ul>
    </nav>}
  </header>
}

const FOOT = [
  ['Product', [['Product preview', '/#product'], ['Features', '/#features'], ['How it works', '/#how'], ['Pricing', '/#pricing'], ['Questions', '/#questions']]],
  ['Help', [['Documentation', '/docs'], ['Source on GitHub', REPO]]],
  ['Legal', [['Privacy policy', '/privacy'], ['Terms', '/terms']]],
] as const

const Footer = () => <footer className="border-t border-border bg-muted">
  <div className={`${WIDTH} grid gap-10 py-14 sm:grid-cols-3 lg:grid-cols-[2fr_1fr_1fr_1fr]`}>
    <div className="space-y-3 sm:col-span-3 lg:col-span-1"><Logo height={30} /><Text as="p" display="block" color="secondary" className="max-w-[34ch]">Find the right role. Make every application count.</Text></div>
    {FOOT.map(([title, links]) => <nav key={title} aria-label={title}><Text display="block" weight="semibold" className="pb-3">{title}</Text>
      <ul className="space-y-2.5">{links.map(([l, to]) => <li key={to}><Link href={to} color="secondary" isExternalLink={to.startsWith('http')}>{l}</Link></li>)}
        {title === 'Legal' && <li><Link as="button" color="secondary" onClick={reopenConsent}>Cookie choices</Link></li>}</ul></nav>)}
  </div>
  <div className="border-t border-border"><div className={`${WIDTH} py-5`}><Text color="secondary">© {new Date().getFullYear()} JobHunt</Text></div></div>
</footer>
