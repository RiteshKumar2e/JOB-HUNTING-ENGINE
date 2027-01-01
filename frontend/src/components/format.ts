export const sentence = (s: string) => s.charAt(0) + s.slice(1).toLowerCase()
export const plural = (n: number, one: string, many = one + 's') => `${n.toLocaleString('en-IN')} ${n === 1 ? one : many}`

export const day = (iso: string | null | undefined) => iso ? new Date(iso.length === 10 ? iso + 'T00:00' : iso).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' }) : ''
export const time = (iso: string) => new Date(iso).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })
export function ago(iso: string | null) {
  if (!iso) return 'Not known'
  const d = Math.floor((Date.now() - new Date(iso).getTime()) / 864e5)
  return d < 1 ? 'Today' : d === 1 ? 'Yesterday' : d < 60 ? `${d} days ago` : day(iso)
}

/** A posting's city as it should read: boards send things like "hosur road bangalore , India". */
export const city = (s: string | null | undefined, missing = 'City not stated') =>
  (s ?? '').replace(/\s+/g, ' ').replace(/ ,/g, ',').trim().replace(/(^|[\s,/(-])(\p{Ll})/gu, (_, before: string, letter: string) => before + letter.toUpperCase()) || missing

export const SOURCE: Record<string, string> = { greenhouse: 'Greenhouse', lever: 'Lever', ashby: 'Ashby', smartrecruiters: 'SmartRecruiters', linkedin: 'LinkedIn alert', naukri: 'Naukri alert', manual: 'Added by you' }

/** Where an application is worked on next, given its status. */
export const applicationPath = (id: number, status: string | null) =>
  status === 'READY FOR REVIEW' ? `/app/review/${id}` : status === 'PREPARED' || status === 'NEEDS YOU' ? `/app/prepare/${id}` : `/app/tracker/${id}`
