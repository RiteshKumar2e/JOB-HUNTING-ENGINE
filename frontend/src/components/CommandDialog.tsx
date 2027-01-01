import { Button } from '@astryxdesign/core/Button'
import { Dialog, DialogHeader } from '@astryxdesign/core/Dialog'
import { List, ListItem } from '@astryxdesign/core/List'
import { HStack, VStack } from '@astryxdesign/core/Stack'
import { Text } from '@astryxdesign/core/Text'
import { TextInput } from '@astryxdesign/core/TextInput'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { api } from '../api'
import { useTasks } from './tasks'
import { ErrorNote, Note } from './ui'

interface Reply { command: string; message: string; task_id?: number; goto?: string }
const COMMANDS = [['SETUP', 'See what your profile still needs'], ['RUN', 'Find and score new jobs'], ['PREPARE 1,3', 'Make resumes and answers for jobs 1 and 3'], ['FILL 1', 'Fill the form for job 1, stopping before Submit'], ['REVIEW', 'Open forms waiting for your approval'], ['SUBMIT 1', 'Submit job 1, after you’ve read its review'], ['TRACKER', 'See every application'], ['STOP', 'Stop whatever is running']]

export function CommandDialog({ isOpen, onClose }: { isOpen: boolean; onClose: () => void }) {
  const [text, setText] = useState('')
  const { watch } = useTasks()
  const navigate = useNavigate(), client = useQueryClient()
  const run = useMutation({
    mutationFn: (t: string) => api.post<Reply>('/commands', { text: t }),
    onSuccess: r => { setText(''); if (r.task_id) watch(r.task_id); else client.invalidateQueries(); if (r.goto) navigate(`/app${r.goto}`); if (r.goto || r.task_id) close() },
  })
  function close() { run.reset(); onClose() }
  return <Dialog isOpen={isOpen} onOpenChange={open => !open && close()} width={520}>
    <DialogHeader title="Commands" subtitle="Numbers refer to today’s list on Discover Jobs." onOpenChange={close} />
    <form onSubmit={e => { e.preventDefault(); if (text.trim()) run.mutate(text) }}><VStack gap={3}>
      <HStack gap={2} align="end"><TextInput hasAutoFocus width="100%" label="Command" isLabelHidden placeholder="Type a command, for example PREPARE 1,3" value={text} onChange={v => { setText(v); if (run.error || run.data) run.reset() }} /><Button type="submit" variant="primary" label="Run" className="shrink-0" isLoading={run.isPending} isDisabled={!text.trim()} /></HStack>
      <ErrorNote error={run.error} />{run.data && !run.data.task_id && !run.data.goto && <Note tone="plain" title={run.data.message} />}
      <List density="compact" edge="outset">{COMMANDS.map(([c, what]) => <ListItem key={c} label={<Text weight="semibold">{c}</Text>} description={what} onClick={() => setText(c)} />)}</List>
    </VStack></form>
  </Dialog>
}
