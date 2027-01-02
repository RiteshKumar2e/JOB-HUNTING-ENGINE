import { Button } from '@astryxdesign/core/Button'
import { useMutation } from '@tanstack/react-query'
import { Download } from 'lucide-react'
import { download } from '../api'

/** Saves one of the files the backend makes from the user's own data. */
export function SaveFile({ name, label }: { name: 'tracker.xlsx' | 'master_profile.md' | 'answer_bank.md'; label: string }) {
  const save = useMutation({ meta: { done: `Saved ${name}` }, mutationFn: () => download(`/export/${name}`, name) })
  return <Button variant="ghost" label={save.isError ? 'Try the download again' : label} icon={<Download size={16} aria-hidden />} isLoading={save.isPending} onClick={() => save.mutate()} />
}
