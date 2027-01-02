import { AlertDialog } from '@astryxdesign/core/AlertDialog'
import { Button } from '@astryxdesign/core/Button'
import { CodeBlock } from '@astryxdesign/core/CodeBlock'
import { HStack, VStack } from '@astryxdesign/core/Stack'
import { Text } from '@astryxdesign/core/Text'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import { api } from '../api'
import { day } from '../components/format'
import { ErrorNote, Loaded, Note, Panel } from '../components/ui'

interface Status { paired_at: string | null; address: string | null; reachable: boolean; port: number }
interface Pairing extends Status { code: string; qr: string[] }

export function Phone() {
  const client = useQueryClient()
  const q = useQuery({ queryKey: ['phone'], queryFn: () => api.get<Status>('/phone'), refetchInterval: x => (x.state.data?.reachable ? false : 5000) })
  const [asking, setAsking] = useState(false)
  const keep = ({ paired_at, address, reachable, port }: Status) => client.setQueryData(['phone'], { paired_at, address, reachable, port })
  const pair = useMutation({ mutationFn: () => api.post<Pairing>('/phone'), onSuccess: keep, onSettled: () => setAsking(false) })
  const remove = useMutation({ meta: { done: 'Phone disconnected' }, mutationFn: () => api.delete<Status>('/phone'), onSuccess: d => { keep(d); pair.reset() } })
  return <Panel title="JobHunt on your phone"><Loaded query={q}>{s => <VStack gap={4}>
    <Text as="p" className="max-w-[70ch]">The Android app shows the same jobs, resumes and tracker. Your phone and this computer must be on the same network, and the backend must be running here.</Text>
    {!s.address ? <Note title="This computer isn’t on a network">Connect it to the same Wi-Fi as your phone.</Note>
      : !s.reachable && <Note title="The backend answers only this computer"><VStack gap={3}><span>Stop it, then start it with this command so your phone can reach it. If Windows asks, allow access on private networks only.</span><CodeBlock hasLanguageLabel={false} language="bash" code={`.venv\\Scripts\\python -m uvicorn app.main:app --host 0.0.0.0 --port ${s.port}`} /></VStack></Note>}
    <ErrorNote error={pair.error || remove.error} />
    {pair.data ? <div className="flex flex-wrap items-start gap-6">
      <Qr rows={pair.data.qr} />
      <VStack gap={3} className="min-w-0 max-w-[46ch] flex-1 basis-64">
        <Text as="p">In the app, choose <b>Scan the code</b>. Or type these in:</Text>
        <div><Text color="secondary" display="block">Address</Text><Text className="break-all" display="block">{pair.data.address}</Text></div>
        <div><Text color="secondary" display="block">Code</Text><Text className="break-all" display="block">{pair.data.code}</Text></div>
        <Text as="p" color="secondary">The backend also prints this code in its terminal when it starts. Anyone who has it and is on your network can open JobHunt, so use it on a network you trust.</Text>
      </VStack></div>
      : s.paired_at && <Text as="p">A phone was connected on {day(s.paired_at)}.</Text>}
    <HStack gap={2} wrap="wrap"><Button variant={s.paired_at ? 'secondary' : 'primary'} label={s.paired_at ? 'Make a new code' : 'Connect a phone'} isLoading={pair.isPending} isDisabled={!s.address} onClick={() => (s.paired_at ? setAsking(true) : pair.mutate())} />
      {s.paired_at && <Button variant="ghost" label="Disconnect" isLoading={remove.isPending} onClick={() => remove.mutate()} />}</HStack>
    <AlertDialog isOpen={asking} onOpenChange={setAsking} title="Make a new code?" description="The phone that is connected now will have to connect again." actionLabel="Make a new code" actionVariant="primary" isActionLoading={pair.isPending} onAction={() => pair.mutate()} />
  </VStack>}</Loaded></Panel>
}

function Qr({ rows }: { rows: string[] }) {
  const n = rows.length + 8
  return <svg role="img" aria-label="Code to scan with the JobHunt app" viewBox={`0 0 ${n} ${n}`} width={220} height={220} shapeRendering="crispEdges" className="shrink-0 border border-border bg-white">
    <path d={rows.flatMap((r, y) => [...r].map((c, x) => (c === '1' ? `M${x + 4} ${y + 4}h1v1h-1z` : ''))).join('')} />
  </svg>
}
