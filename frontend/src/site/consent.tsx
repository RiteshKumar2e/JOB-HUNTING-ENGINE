import { Button } from '@astryxdesign/core/Button'
import { Link } from '@astryxdesign/core/Link'
import { HStack } from '@astryxdesign/core/Stack'
import { Text } from '@astryxdesign/core/Text'
import { useEffect, useSyncExternalStore } from 'react'

const KEY = 'jobhunt-consent', GA = import.meta.env.VITE_GA_ID as string | undefined
type Choice = 'yes' | 'no' | null
const listeners = new Set<() => void>()
const read = (): Choice => localStorage.getItem(KEY) as Choice
const choose = (c: Choice) => { if (c) localStorage.setItem(KEY, c); else localStorage.removeItem(KEY); listeners.forEach(l => l()) }
export const reopenConsent = () => choose(null)
export const hasAnalytics = !!GA

/** Google Analytics loads only after a yes, and never counts the private dashboard. */
function useAnalytics(choice: Choice) {
  useEffect(() => {
    if (!GA) return
    const w = window as unknown as Record<string, unknown>
    w[`ga-disable-${GA}`] = choice !== 'yes'
    if (choice === 'yes' && !document.getElementById('ga')) {
      const layer = (w.dataLayer ??= []) as unknown[]
      // gtag reads the arguments object itself, so a plain array won't do.
      const gtag: (...a: unknown[]) => void = function () { layer.push(arguments) }
      gtag('js', new Date()); gtag('config', GA)
      document.head.append(Object.assign(document.createElement('script'), { id: 'ga', async: true, src: `https://www.googletagmanager.com/gtag/js?id=${GA}` }))
    }
    return () => { w[`ga-disable-${GA}`] = true }
  }, [choice])
}

export function Consent() {
  const choice = useSyncExternalStore(l => { listeners.add(l); return () => listeners.delete(l) }, read)
  useAnalytics(choice)
  if (choice || !GA) return null  // without analytics there are no cookies to ask about
  return <section aria-label="Cookies" className="fixed inset-x-0 bottom-0 z-40 border-t border-border bg-surface">
    <div className="mx-auto flex max-w-[1200px] flex-wrap items-center justify-between gap-x-6 gap-y-3 px-5 py-4 md:px-8">
      <Text as="p" className="max-w-[90ch]">{GA ? 'One cookie keeps you signed in. May we also count visits to the public pages with Google Analytics?' : 'JobHunt uses one cookie, and only to keep you signed in. There is no tracking.'} <Link href="/privacy">Privacy policy</Link></Text>
      <HStack gap={2}>{GA ? <><Button label="No, thanks" onClick={() => choose('no')} /><Button label="Allow" onClick={() => choose('yes')} /></> : <Button label="Got it" onClick={() => choose('no')} />}</HStack>
    </div>
  </section>
}
