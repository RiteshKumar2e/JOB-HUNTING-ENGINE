import { ProgressBar } from '@astryxdesign/core/ProgressBar'
import { HStack, VStack } from '@astryxdesign/core/Stack'
import { Text } from '@astryxdesign/core/Text'
import type { Breakdown } from '../types'
import { Tag } from './ui'

const PARTS = [['skills', 'Skills'], ['experience', 'Experience'], ['location', 'City and work mode'], ['freshness', 'Freshness'], ['salary', 'Salary']] as const

/** Where a job's score comes from, part by part, each with its reason. */
export const MatchParts = ({ parts: p }: { parts: Breakdown['parts'] }) => <VStack gap={4}>{PARTS.map(([k, label]) => <VStack key={k} gap={1}>
  <ProgressBar label={label} value={p[k].points} max={p[k].max || 1} hasValueLabel formatValueLabel={() => `${p[k].points} of ${p[k].max}`} /><Text type="supporting" color="secondary">{p[k].why}</Text>
</VStack>)}</VStack>

/** The skills a job asks for, split by whether the profile proves them. */
export function SkillGroups({ parts: { skills: s } }: { parts: Breakdown['parts'] }) {
  const groups = ([['Required, and in your profile', s.matched, 'good'], ['Required, missing', s.missing, 'bad'], ['Optional, and in your profile', s.nice_matched, 'good'], ['Optional, missing', s.nice_missing, 'plain']] as const).filter(g => g[1]?.length)
  if (!groups.length) return <Text color="secondary">No skills were recognised in the description.</Text>
  return <VStack gap={4}>{groups.map(([label, list, tone]) => <VStack key={label} gap={1.5}><Text color="secondary">{label}</Text><HStack gap={1} wrap="wrap">{list!.map(k => <Tag key={k} label={k} tone={tone} />)}</HStack></VStack>)}</VStack>
}
