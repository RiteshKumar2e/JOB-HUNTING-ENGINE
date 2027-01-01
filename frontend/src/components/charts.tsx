import { HStack, VStack } from '@astryxdesign/core/Stack'
import { Text } from '@astryxdesign/core/Text'
import { Bar, BarChart, CartesianGrid, LabelList, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'

const INK = 'var(--color-text-primary)', SOFT = 'var(--color-text-secondary)', LINE = 'var(--color-border)', ACCENT = 'var(--color-accent)'
const tip = { contentStyle: { background: 'var(--color-background-popover)', border: `1px solid ${LINE}`, borderRadius: 'var(--radius-element)', padding: '4px 10px' }, labelStyle: { color: SOFT }, itemStyle: { color: INK }, cursor: { fill: 'var(--color-background-muted)' } }

/** Counts over time: one measure, one hue, values written on the bars. */
export function TimeColumns({ data, x, y, name, format = String }: { data: object[]; x: string; y: string; name: string; format?: (v: string) => string }) {
  return <ResponsiveContainer width="100%" height={210}>
    <BarChart data={data} margin={{ top: 18, right: 4, left: 4, bottom: 0 }} accessibilityLayer>
      <CartesianGrid vertical={false} stroke={LINE} /><XAxis dataKey={x} tickFormatter={format} tick={{ fill: SOFT, fontSize: 13 }} tickLine={false} axisLine={{ stroke: LINE }} /><YAxis hide allowDecimals={false} />
      <Tooltip {...tip} labelFormatter={l => format(String(l))} /><Bar dataKey={y} name={name} fill={ACCENT} radius={[4, 4, 0, 0]} maxBarSize={24} isAnimationActive={false}><LabelList dataKey={y} position="top" fill={INK} fontSize={13} formatter={(v: unknown) => (v ? String(v) : '')} /></Bar>
    </BarChart>
  </ResponsiveContainer>
}

/** A ranked or staged list of counts. Plain HTML, so names never get cut and a screen reader reads it as text. */
export function CountBars({ data, label }: { data: { name: string; count: number }[]; label: string }) {
  const top = Math.max(1, ...data.map(d => d.count))
  return <VStack as="ul" gap={2} aria-label={label}>{data.map(d => <li key={d.name} title={`${d.name}: ${d.count}`}>
    <HStack gap={3} align="center"><Text className="w-32 shrink-0">{d.name}</Text>
      <span className="h-3 min-w-0 flex-1"><span className="block h-full rounded-r-sm bg-accent-bg" style={{ width: `${(100 * d.count) / top}%` }} /></span>
      <Text hasTabularNumbers weight="medium" className="w-12 shrink-0 text-right">{d.count.toLocaleString('en-IN')}</Text></HStack>
  </li>)}</VStack>
}
