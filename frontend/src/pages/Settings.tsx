import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useEffect, useState } from 'react'
import { api } from '../api'
import { Button, Card, ErrorNote, Labelled, Loaded, Note, Page, time } from '../components/ui'

type Prefs = Record<'skills' | 'experience' | 'location' | 'freshness' | 'salary' | 'max_age_days' | 'experience_tolerance_years' | 'daily_prepare_limit', number>
const WEIGHTS = [['skills', 'Skills', 40], ['experience', 'Experience', 20], ['location', 'City and work mode', 15], ['freshness', 'Freshness', 15], ['salary', 'Salary', 10]] as const
const RULES = [['max_age_days', 'Oldest posting to show (days)', 'Older jobs are dropped and counted'], ['experience_tolerance_years', 'Extra years to allow', 'How far above your experience a job may ask'], ['daily_prepare_limit', 'Applications to prepare each day', 'A few careful ones beat many quick ones']] as const

export default function Settings() {
  const q = useQuery({ queryKey: ['scoring'], queryFn: () => api.get<Prefs>('/settings/scoring') })
  const log = useQuery({ queryKey: ['audit'], queryFn: () => api.get<{ id: number; at: string; action: string; entity: string; entity_id: string; detail: Record<string, unknown> }[]>('/audit') })
  return <Page title="Settings">
    <Loaded query={q}>{p => <Form saved={p} />}</Loaded>
    <Card title="Activity log" pad={false}><Loaded query={log}>{l => <div className="max-h-96 overflow-y-auto"><table className="table"><thead><tr><th>When</th><th>What happened</th><th>Detail</th></tr></thead><tbody>{l.map(a => <tr key={a.id}><td className="whitespace-nowrap">{time(a.at)}</td><td className="whitespace-nowrap">{a.action.replace(/[._]/g, ' ')}{a.entity_id && !['command'].includes(a.entity) && ` #${a.entity_id}`}</td><td className="text-sm [overflow-wrap:anywhere] text-soft">{Object.entries(a.detail).filter(([k, v]) => v !== null && k !== 'token').map(([k, v]) => `${k.replace(/_/g, ' ')}: ${typeof v === 'object' ? JSON.stringify(v) : v}`).join(', ')}</td></tr>)}</tbody></table></div>}</Loaded></Card>
  </Page>
}

function Form({ saved }: { saved: Prefs }) {
  const client = useQueryClient()
  const pick = (x: Prefs) => Object.fromEntries([...WEIGHTS, ...RULES].map(([k]) => [k, x[k]])) as Prefs
  const [p, setP] = useState(pick(saved))
  useEffect(() => setP(pick(saved)), [saved])
  const save = useMutation({ mutationFn: () => api.put<Prefs & { rescored: number }>('/settings/scoring', p), onSuccess: () => client.invalidateQueries() })
  const total = WEIGHTS.reduce((n, [k]) => n + p[k], 0)
  const field = (k: keyof Prefs, label: string, hint?: string) => <Labelled key={k} label={label} hint={hint}><input className="input" type="number" min={0} value={Number.isNaN(p[k]) ? '' : p[k]} onChange={e => setP({ ...p, [k]: e.target.valueAsNumber })} /></Labelled>
  return <Card title="Scoring and limits"><div className="space-y-4">
    <div className="grid gap-4 sm:grid-cols-3 lg:grid-cols-5">{WEIGHTS.map(([k, l]) => field(k, l))}</div><p className="text-sm text-soft">Points for each part. {total === 100 ? 'They add up to 100.' : `They add up to ${total || 0}, so scores are scaled to 100.`}</p>
    <div className="grid gap-4 border-t border-line pt-4 sm:grid-cols-3">{RULES.map(([k, l, h]) => field(k, l, h))}</div><ErrorNote error={save.error} />{save.data && <Note tone="good">Saved. {save.data.rescored} jobs scored again.</Note>}
    <div className="flex gap-2"><Button kind="primary" disabled={save.isPending || !total || Object.values(p).some(Number.isNaN)} onClick={() => save.mutate()}>{save.isPending ? 'Scoring again…' : 'Save and score again'}</Button><Button kind="quiet" onClick={() => setP({ ...p, ...Object.fromEntries(WEIGHTS.map(([k, , d]) => [k, d])) })}>Reset the points</Button></div>
  </div></Card>
}
