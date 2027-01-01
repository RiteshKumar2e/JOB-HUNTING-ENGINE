import { Text } from '@astryxdesign/core/Text'
import type { Report } from '../types'
import { DataTable } from './DataTable'
import { Tag } from './ui'

const KEY = { GOOD: ['good', 'Well covered'], ONCE: ['plain', 'Used once'], 'NOT SHOWN': ['warn', 'You have it, not shown'], MISSING: ['bad', 'Not in your profile'] } as const

/** Which of a job's keywords the resume shows, and how often. */
export const KeywordTable = ({ keywords, stacked }: { keywords: Report['keywords']; stacked?: boolean }) => <DataTable label="Keywords" stacked={stacked} rows={keywords} rowKey={k => k.keyword} columns={[
  { key: 'keyword', header: 'Keyword', width: { grow: 2, min: 130 }, cell: k => <Text>{k.keyword}{k.required && <Text color="secondary"> (required)</Text>}</Text> }, { key: 'jd', header: 'In the job as', width: { grow: 1.4, min: 110 }, cell: k => k.in_jd_as }, { key: 'used', header: 'Used', align: 'end', width: 66, cell: k => k.used }, { key: 'status', header: 'Status', width: { grow: 1.8, min: 170 }, cell: k => <Tag tone={KEY[k.status as keyof typeof KEY][0]} label={KEY[k.status as keyof typeof KEY][1]} /> },
]} phone={k => ({ label: k.keyword, description: k.required ? 'Required' : 'Optional', end: <Tag tone={KEY[k.status as keyof typeof KEY][0]} label={KEY[k.status as keyof typeof KEY][1]} /> })} />
