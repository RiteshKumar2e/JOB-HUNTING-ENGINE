import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useNavigate } from 'react-router-dom'
import { api } from './api'

export interface AuthState { registered: boolean; signed_in: boolean; setup_key_required: boolean; name: string | null; email: string | null }
export const useAuth = () => useQuery({ queryKey: ['auth'], queryFn: () => api.get<AuthState>('/auth/state'), staleTime: 60_000 })

/** Ends the session on the server, then clears everything this browser had loaded. */
export function useSignOut() {
  const client = useQueryClient(), navigate = useNavigate()
  return async () => { await api.post('/auth/logout'); navigate('/', { replace: true }); client.clear() }
}

/** Only ever send someone back to a page of the dashboard, never to another website. */
export const safeNext = (next: string | null) => (next && /^\/app(?:[/?#]|$)/.test(next) ? next : '/app')
