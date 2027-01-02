import { IconButton } from '@astryxdesign/core/IconButton'
import { Banner } from '@astryxdesign/core/Banner'
import { Card } from '@astryxdesign/core/Card'
import { EmptyState } from '@astryxdesign/core/EmptyState'
import { Grid } from '@astryxdesign/core/Grid'
import { Heading } from '@astryxdesign/core/Heading'
import { NumberInput } from '@astryxdesign/core/NumberInput'
import { ProgressBar } from '@astryxdesign/core/ProgressBar'
import { Selector } from '@astryxdesign/core/Selector'
import { Skeleton } from '@astryxdesign/core/Skeleton'
import { HStack, VStack } from '@astryxdesign/core/Stack'
import { StatusDot } from '@astryxdesign/core/StatusDot'
import { Text } from '@astryxdesign/core/Text'
import { TextInput } from '@astryxdesign/core/TextInput'
import { Token } from '@astryxdesign/core/Token'
import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from 'react'
import { ApiError } from '../api'
import { sentence } from './format'
import { X } from 'lucide-react'

export type Tone = 'plain' | 'good' | 'warn' | 'bad' | 'brand'

// ---- page frame ----

export const TitleContext = createContext<(title: string) => void>(() => {})

/** A page's heading, lead text and main actions. Also names the page in the header and the browser tab. */
export function Page({ title, lead, actions, children }: { title: string; lead?: ReactNode; actions?: ReactNode; children: ReactNode }) {
  const setTitle = useContext(TitleContext)
  useEffect(() => { setTitle(title) }, [title, setTitle])
  return <VStack gap={5}>
    <HStack justify="between" align="end" gap={4} wrap="wrap">
      <VStack gap={1} className="min-w-0 max-w-[75ch]">
        <Heading level={1} textWrap="balance">{title}</Heading>
        {lead && <Text as="p" color="secondary">{lead}</Text>}
      </VStack>
      {actions && <HStack gap={2} wrap="wrap">{actions}</HStack>}
    </HStack>
    {children}
  </VStack>
}

// Rows that reach a panel's edges still start and end in line with its heading.
const EDGES = '[&_.astryx-list-item]:px-4 [&_td:first-child]:pl-4 [&_td:last-child]:pr-4 [&_th:first-child]:pl-4 [&_th:last-child]:pr-4'

/** A titled region on a white surface. `flush` lets a table or list reach its edges. */
export const Panel = ({ title, action, flush, children }: { title?: string; action?: ReactNode; flush?: boolean; children: ReactNode }) => (
  <Card padding={0} className="min-w-0 overflow-hidden">
    {title && <HStack justify="between" align="center" gap={3} wrap="wrap" className="min-h-13 border-b border-border px-4 py-2">
      <Heading level={3} accessibilityLevel={2}>{title}</Heading>{action && <HStack gap={2} align="center">{action}</HStack>}
    </HStack>}
    {flush ? <div className={EDGES}>{children}</div> : <VStack gap={4} className="p-4">{children}</VStack>}
  </Card>
)

/** Main column with a narrower one beside it. They stack below the desktop width. */
export const Columns = ({ children }: { children: ReactNode }) => <div className="grid items-start gap-5 xl:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">{children}</div>
export const Fields = ({ children, max = 3 }: { children: ReactNode; max?: number }) => <Grid columns={{ minWidth: 220, max }} gap={4} align="start">{children}</Grid>

// ---- states ----

export const Empty = ({ title, children, action }: { title: string; children?: string; action?: ReactNode }) => <EmptyState isCompact title={title} description={children} actions={action} className="px-4 py-6" />

const BANNER = { plain: 'info', good: 'success', warn: 'warning', bad: 'error', brand: 'info' } as const
export const Note = ({ tone = 'warn', title, children, action }: { tone?: Tone; title: ReactNode; children?: ReactNode; action?: ReactNode }) => <Banner status={BANNER[tone]} title={title} description={children} endContent={action} />

export function ErrorNote({ error }: { error: unknown }) {
  if (!error) return null
  const lines = error instanceof ApiError ? (error.data.lines as { text: string; why: string }[] | undefined) : undefined
  return <Note tone="bad" title={error instanceof Error ? error.message : 'Something went wrong'}>{lines?.map(l => <Text as="p" key={l.text} display="block" color="inherit">“{l.text}”: {l.why}</Text>)}</Note>
}

/** Handles the loading and error states of a query, so pages only describe the loaded one. */
export function Loaded<T>({ query, children, rows = 4 }: { query: { data?: T; error: unknown; isPending: boolean }; children: (data: T) => ReactNode; rows?: number }) {
  if (query.data !== undefined) return <>{children(query.data)}</>
  if (query.error) return <div className="p-4"><ErrorNote error={query.error} /></div>
  return <VStack gap={3} className="p-4" role="status" aria-label="Loading">{Array.from({ length: rows }, (_, i) => <Skeleton key={i} index={i} height={20} width={`${92 - i * 11}%`} />)}</VStack>
}

// ---- labels ----

const TOKEN = { plain: 'default', good: 'green', warn: 'yellow', bad: 'red', brand: 'pink' } as const
export const Tag = ({ tone = 'plain', label, why }: { tone?: Tone; label: string; why?: string }) => <Token size="sm" color={TOKEN[tone]} label={label} description={why} />

const FLAG: Record<string, [string, Tone, string]> = {
  STRETCH: ['Stretch', 'warn', 'One required skill or up to a year of experience is missing'], OLD: ['Old', 'plain', 'Posted longer ago than your limit'], 'SCAM RISK': ['Scam risk', 'bad', 'Asks for money or uses a free email address'],
  'ALREADY APPLIED': ['Already applied', 'good', ''], 'APPLY BY HAND': ['Apply by hand', 'plain', 'You apply on the site. Check that the employer’s own careers page lists this job before you do'], 'NEEDS YOU': ['Needs you', 'warn', 'Something only you can add'],
}
export const Flag = ({ flag }: { flag: string }) => { const [label, tone, why] = FLAG[flag] ?? [flag, 'plain', '']; return <Tag label={label} tone={tone} why={why} /> }

const STATUS: Record<string, 'success' | 'warning' | 'error' | 'accent'> = { 'NEEDS YOU': 'warning', 'READY FOR REVIEW': 'accent', SUBMITTED: 'success', 'UNDER REVIEW': 'success', ASSESSMENT: 'success', INTERVIEW: 'success', OFFER: 'success', REJECTED: 'error' }
export const Status = ({ status }: { status: string }) => <HStack gap={1.5} align="center" className="whitespace-nowrap"><span aria-hidden className="inline-flex"><StatusDot variant={STATUS[status] ?? 'neutral'} label="" /></span><Text weight="medium">{sentence(status)}</Text></HStack>

export const Score = ({ value, bar }: { value: number; bar?: boolean }) => <VStack gap={1} className={bar ? 'w-14' : ''}>
  <Text weight="semibold" size="lg" hasTabularNumbers color={value >= 50 ? 'primary' : 'secondary'}>{Math.round(value)}</Text>
  {bar && <span aria-hidden><ProgressBar isLabelHidden label="Match score" value={value} max={100} variant={value >= 70 ? 'success' : value >= 50 ? 'accent' : 'neutral'} /></span>}
</VStack>

// ---- fields ----

const NONE = '-'
/** A select whose empty choice ("Any", "Not given") is an ordinary option. */
export function Pick({ label, value, onChange, options, hideLabel, hint, isDisabled, width }: { label: string; value: string; onChange: (v: string) => void; options: (readonly [string, string])[]; hideLabel?: boolean; hint?: string; isDisabled?: boolean; width?: number | string }) {
  return <Selector label={label} isLabelHidden={hideLabel} description={hint} isDisabled={isDisabled} width={width} value={value || NONE} options={options.map(([v, l]) => ({ value: v || NONE, label: l }))} onChange={v => onChange(!v || v === NONE ? '' : v)} />
}

export const YesNo = ({ label, value, onChange }: { label: string; value: boolean | null; onChange: (v: boolean | null) => void }) => <Pick label={label} value={value === null ? '' : String(value)} options={[['', 'Not given'], ['true', 'Yes'], ['false', 'No']]} onChange={v => onChange(v === '' ? null : v === 'true')} />
export const OptionalNumber = ({ label, value, onChange, hint, step = 1, units }: { label: string; value: number | null; onChange: (v: number | null) => void; hint?: string; step?: number; units?: string }) => <NumberInput label={label} description={hint} value={value} min={0} step={step} units={units} hasClear placeholder="Not given" onChange={onChange} />

/** A comma-separated list. Commas can be typed freely, and the text is tidied on leaving the field. */
export function ListField({ label, value, onChange, hint, placeholder }: { label: string; value: string[]; onChange: (v: string[]) => void; hint?: string; placeholder?: string }) {
  const [text, setText] = useState(value.join(', '))
  const focused = useRef(false)
  useEffect(() => { if (!focused.current) setText(value.join(', ')) }, [value])
  return <div onFocus={() => { focused.current = true }} onBlur={() => { focused.current = false; setText(value.join(', ')) }}>
    <TextInput label={label} description={hint} placeholder={placeholder} value={text} onChange={v => { setText(v); onChange(v.split(',').map(s => s.trim()).filter(Boolean)) }} />
  </div>
}

export const RemoveIcon = ({ label, onClick }: { label: string; onClick: () => void }) => <div className="shrink-0"><IconButton variant="ghost" label={label} tooltip={label} icon={<X size={18} aria-hidden />} onClick={onClick} /></div>
