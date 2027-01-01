export class ApiError extends Error {
  constructor(message: string, public code: string, public status: number, public data: Record<string, any> = {}) { super(message) }
}

const KEY = 'jobhunt-access'
/** Only for an installation that sets APP_ACCESS_TOKEN. Forgotten when the tab closes. */
export const setAccess = (token: string) => sessionStorage.setItem(KEY, token)

// Same address as the page: Vite passes /api on to the backend.
async function send(method: string, path: string, body?: unknown): Promise<Response> {
  const headers: Record<string, string> = { 'X-JobHunt': '1' }
  const token = sessionStorage.getItem(KEY)
  if (token) headers['X-Access-Token'] = token
  const form = body instanceof FormData
  if (body !== undefined && !form) headers['Content-Type'] = 'application/json'
  let res: Response
  try {
    res = await fetch(`/api${path}`, { method, headers, body: body === undefined ? undefined : form ? body : JSON.stringify(body) })
  } catch {
    throw new ApiError('The backend isn’t responding. Start it, then try again.', 'OFFLINE', 0)
  }
  if (!res.ok) {
    const data = await res.json().catch(() => null)
    if (!data) throw new ApiError(res.status >= 500 ? 'The backend isn’t responding. Start it, then try again.' : `Something went wrong (HTTP ${res.status})`, res.status >= 500 ? 'OFFLINE' : 'HTTP', res.status)
    throw new ApiError(data.message || `Something went wrong (HTTP ${res.status})`, data.code || 'HTTP', res.status, data)
  }
  return res
}

const json = async <T>(method: string, path: string, body?: unknown) => (await send(method, path, body)).json() as Promise<T>
export const api = {
  get: <T>(path: string) => json<T>('GET', path),
  post: <T>(path: string, body?: unknown) => json<T>('POST', path, body),
  put: <T>(path: string, body: unknown) => json<T>('PUT', path, body),
  patch: <T>(path: string, body: unknown) => json<T>('PATCH', path, body),
  delete: <T>(path: string) => json<T>('DELETE', path),
  blob: async (path: string) => (await send('GET', path)).blob(),
  upload: <T>(path: string, file: File) => { const f = new FormData(); f.append('file', file); return json<T>('POST', path, f) },
}

export async function download(path: string, name: string) {
  const url = URL.createObjectURL(await api.blob(path))
  const a = Object.assign(document.createElement('a'), { href: url, download: name })
  a.click()
  setTimeout(() => URL.revokeObjectURL(url), 2000)
}
