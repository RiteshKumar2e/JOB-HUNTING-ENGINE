import { useEffect, useRef, useState, type ButtonHTMLAttributes, type ReactNode } from 'react'
import { ApiError } from '../api'

type Tone = 'plain' | 'good' | 'warn' | 'bad' | 'brand'
const tones: Record<Tone, string> = { plain: 'bg-sunk text-soft', good: 'bg-good-wash text-good', warn: 'bg-warn-wash text-warn', bad: 'bg-bad-wash text-bad', brand: 'bg-brand-wash text-brand' }

export const Tag = ({ tone = 'plain', children, title }: { tone?: Tone; children: ReactNode; title?: string }) => <span title={title} className={`inline-block rounded px-1.5 py-0.5 text-[13px] leading-tight font-medium whitespace-nowrap ${tones[tone]}`}>{children}</span>

const FLAG: Record<string, [string, Tone, string]> = {
  STRETCH: ['Stretch', 'warn', 'One required skill is missing'], OLD: ['Old', 'plain', 'Posted longer ago than your limit'], 'SCAM RISK': ['Scam risk', 'bad', 'Asks for money or uses a free email address'],
  'ALREADY APPLIED': ['Already applied', 'good', ''], 'APPLY BY HAND': ['Apply by hand', 'brand', 'You apply on the site; the engine prepares everything'], 'NEEDS YOU': ['Needs you', 'warn', 'Something only you can add'],
}
export const Flag = ({ flag }: { flag: string }) => { const [t, tone, why] = FLAG[flag] ?? [flag, 'plain', '']; return <Tag tone={tone} title={why}>{t}</Tag> }

const STATUS: Record<string, Tone> = { 'NEEDS YOU': 'warn', 'READY FOR REVIEW': 'brand', SUBMITTED: 'good', 'UNDER REVIEW': 'good', INTERVIEW: 'good', OFFER: 'good', REJECTED: 'bad' }
export const sentence = (s: string) => s.charAt(0) + s.slice(1).toLowerCase()
export const Status = ({ status }: { status: string }) => <Tag tone={STATUS[status] ?? 'plain'}>{sentence(status)}</Tag>

export function Button({ kind = 'secondary', small, className = '', ...p }: ButtonHTMLAttributes<HTMLButtonElement> & { kind?: 'primary' | 'secondary' | 'quiet'; small?: boolean }) {
  const look = { primary: 'bg-brand text-white border-brand hover:bg-brand-deep', secondary: 'bg-card border-line hover:border-soft', quiet: 'border-transparent text-brand hover:bg-brand-wash' }[kind]
  return <button type="button" {...p} className={`rounded border font-medium whitespace-nowrap transition-colors disabled:opacity-50 ${small ? 'px-2 py-0.5 text-sm' : 'px-3 py-1.5'} ${look} ${className}`} />
}

export const Card = ({ title, action, children, pad = true }: { title?: ReactNode; action?: ReactNode; children: ReactNode; pad?: boolean }) => (
  <section className="min-w-0 rounded-md border border-line bg-card">
    {title && <header className="flex flex-wrap items-center justify-between gap-2 border-b border-line px-4 py-2.5"><h2 className="text-[17px] font-semibold">{title}</h2>{action}</header>}
    <div className={pad ? 'p-4' : 'overflow-x-auto'}>{children}</div>
  </section>
)

export const Page = ({ title, lead, actions, children }: { title: string; lead?: ReactNode; actions?: ReactNode; children: ReactNode }) => (
  <div className="space-y-5">
    <div className="flex flex-wrap items-end justify-between gap-3">
      <div className="min-w-0"><h1 className="text-[26px] leading-tight font-semibold">{title}</h1>{lead && <p className="mt-1 max-w-[70ch] text-soft">{lead}</p>}</div>
      {actions && <div className="flex flex-wrap gap-2">{actions}</div>}
    </div>
    {children}
  </div>
)

export const Empty = ({ children }: { children: ReactNode }) => <p className="px-4 py-5 text-soft">{children}</p>

export function Note({ tone = 'warn', children }: { tone?: Tone; children: ReactNode }) {
  return <div role={tone === 'bad' ? 'alert' : 'status'} className={`rounded px-3 py-2 ${tones[tone]}`}>{children}</div>
}
export function ErrorNote({ error }: { error: unknown }) {
  if (!error) return null
  const lines = error instanceof ApiError ? (error.data.lines as { text: string; why: string }[] | undefined) : undefined
  return <Note tone="bad">{error instanceof Error ? error.message : 'Something went wrong'}{lines && <ul className="mt-1 list-disc pl-5">{lines.map(l => <li key={l.text}>“{l.text}”: {l.why}</li>)}</ul>}</Note>
}

/** Handles the loading and error states of a query, so pages only describe the loaded one. */
export function Loaded<T>({ query, children }: { query: { data?: T; error: unknown; isPending: boolean }; children: (data: T) => ReactNode }) {
  if (query.data !== undefined) return <>{children(query.data)}</>
  return query.error ? <ErrorNote error={query.error} /> : <p className="text-soft">Loading…</p>
}

export const Labelled = ({ label, hint, children }: { label: string; hint?: string; children: ReactNode }) => <label className="block min-w-0"><span className="mb-1 block text-sm font-medium">{label}</span>{children}{hint && <span className="mt-1 block text-[13px] text-soft">{hint}</span>}</label>

/** A comma-separated list that lets you type commas freely and saves when you leave it. */
export function ListInput({ value, onChange, placeholder }: { value: string[]; onChange: (v: string[]) => void; placeholder?: string }) {
  const [text, setText] = useState(value.join(', '))
  const focused = useRef(false)
  useEffect(() => { if (!focused.current) setText(value.join(', ')) }, [value])
  return <input className="input" value={text} placeholder={placeholder} onFocus={() => { focused.current = true }} onChange={e => { setText(e.target.value); onChange(e.target.value.split(',').map(s => s.trim()).filter(Boolean)) }} onBlur={() => { focused.current = false; setText(value.join(', ')) }} />
}

export function Modal({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => { ref.current?.showModal() }, [])
  return <dialog ref={ref} onClose={onClose} className="m-auto max-h-[90vh] w-[min(720px,94vw)] rounded-md border border-line bg-card p-0 text-ink shadow-xl backdrop:bg-ink/40">
    <header className="sticky top-0 flex items-center justify-between border-b border-line bg-card px-4 py-2.5"><h2 className="text-lg font-semibold">{title}</h2><Button small kind="quiet" onClick={() => ref.current?.close()}>Close</Button></header>
    <div className="space-y-4 p-4">{children}</div>
  </dialog>
}

export const day = (iso: string | null | undefined) => iso ? new Date(iso.length === 10 ? iso + 'T00:00' : iso).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' }) : ''
export const time = (iso: string) => new Date(iso).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })
export function ago(iso: string | null) {
  if (!iso) return 'Not known'
  const d = Math.floor((Date.now() - new Date(iso).getTime()) / 864e5)
  return d < 1 ? 'Today' : d === 1 ? 'Yesterday' : d < 60 ? `${d} days ago` : day(iso)
}
export const Score = ({ value }: { value: number }) => <span className={`num text-lg font-semibold ${value >= 70 ? 'text-good' : value >= 50 ? 'text-ink' : 'text-soft'}`}>{Math.round(value)}</span>
export const SOURCE: Record<string, string> = { greenhouse: 'Greenhouse', lever: 'Lever', ashby: 'Ashby', smartrecruiters: 'SmartRecruiters', linkedin: 'LinkedIn alert', naukri: 'Naukri alert', manual: 'Added by you' }
