import { useQuery } from '@tanstack/react-query'
import { api } from './api'

export interface Health { ok: boolean; database: string; message: string; accounts?: boolean }
/** Whether the backend is there, and whether this installation has accounts or belongs to one person. */
export const useHealth = () => useQuery({ queryKey: ['health'], queryFn: () => api.get<Health>('/health'), refetchInterval: q => (q.state.data?.ok ? false : 8000) })

export interface Me { email: string; name: string; created_at: string; admin: boolean; plan: { name: string; label: string; daily_prepare: number }; sessions: { id: string; device: string; created_at: string; here: boolean }[] }
export function useMe() {
  const accounts = !!useHealth().data?.accounts
  return useQuery({ queryKey: ['account'], queryFn: () => api.get<Me>('/account'), enabled: accounts })
}

/** Only ever a page of the dashboard, so a crafted link can't send anyone to another site. */
export const safeNext = (next: string | null) => (next && /^\/app(?:[/?]|$)/.test(next) ? next : '/app')

/** "Chrome on Windows" from a browser's long description of itself. */
export function deviceName(agent: string) {
  const browser = /Edg\//.test(agent) ? 'Edge' : /Firefox\//.test(agent) ? 'Firefox' : /Chrome\//.test(agent) ? 'Chrome' : /Safari\//.test(agent) ? 'Safari' : 'A browser'
  const system = /Android/.test(agent) ? 'Android' : /iPhone|iPad/.test(agent) ? 'iOS' : /Windows/.test(agent) ? 'Windows' : /Mac OS/.test(agent) ? 'Mac' : /Linux/.test(agent) ? 'Linux' : ''
  return system ? `${browser} on ${system}` : browser
}
