import { HStack, VStack } from '@astryxdesign/core/Stack'
import { Text } from '@astryxdesign/core/Text'

/** A ranked or staged list of counts. Plain HTML, so names never get cut and a screen reader reads it as text. */
export function CountBars({ data, label }: { data: { name: string; count: number }[]; label: string }) {
  const top = Math.max(1, ...data.map(d => d.count))
  return <VStack as="ul" gap={2} aria-label={label}>{data.map(d => <li key={d.name} title={`${d.name}: ${d.count}`}>
    <HStack gap={3} align="center"><Text className="w-32 shrink-0">{d.name}</Text>
      <span className="h-3 min-w-0 flex-1"><span className="block h-full rounded-r-sm bg-accent-bg" style={{ width: `${(100 * d.count) / top}%` }} /></span>
      <Text hasTabularNumbers weight="medium" className="w-12 shrink-0 text-right">{d.count.toLocaleString('en-IN')}</Text></HStack>
  </li>)}</VStack>
}
