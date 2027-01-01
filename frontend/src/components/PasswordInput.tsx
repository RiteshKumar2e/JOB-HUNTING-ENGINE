import { IconButton } from '@astryxdesign/core/IconButton'
import { InputGroup } from '@astryxdesign/core/InputGroup'
import { TextInput } from '@astryxdesign/core/TextInput'
import { Eye, EyeOff } from 'lucide-react'
import { useState } from 'react'

/** A password field with a button that shows what was typed. It starts hidden every time. */
export function PasswordInput({ label, description, value, onChange, autoComplete, error }: { label: string; description?: string; value: string; onChange: (v: string) => void; autoComplete: 'current-password' | 'new-password' | 'off'; error?: string | false }) {
  const [shown, setShown] = useState(false)
  const action = `${shown ? 'Hide' : 'Show'} ${label.toLowerCase()}`
  return <InputGroup label={label} description={description} status={error ? { type: 'error', message: error } : undefined}>
    {/* The button sits inside the box. Edge draws an eye of its own, which is turned off. */}
    <div className="relative min-w-0 flex-1 [&_.astryx-text-input]:rounded-(--radius-element) [&_input]:pr-9 [&_input::-ms-reveal]:hidden">
      <TextInput width="100%" label={label} isLabelHidden type={shown ? 'text' : 'password'} autoComplete={autoComplete} hasSpellCheck={false} value={value} onChange={onChange} status={error ? { type: 'error' } : undefined} statusVariant="detached" />
      <span className="absolute inset-y-0 right-0 z-10 flex items-center"><IconButton variant="ghost" className="h-full w-10 justify-center" label={action} tooltip={action} aria-pressed={shown} icon={shown ? <EyeOff size={18} /> : <Eye size={18} />} onClick={() => setShown(!shown)} /></span>
    </div>
  </InputGroup>
}
