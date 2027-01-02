export type Dict<T = unknown> = Record<string, T>
export interface Part { points: number; max: number; ratio: number; why: string; matched?: string[]; missing?: string[]; nice_matched?: string[]; nice_missing?: string[] }
export interface Breakdown { score: number; parts: Record<'skills' | 'experience' | 'location' | 'freshness' | 'salary', Part>; scam: string[]; why: string; gap: string }
export interface Job {
  id: number; number?: number | null; source: string; company: string; title: string; location: string; work_mode: string | null; salary: string | null; posted_at: string | null; url: string; apply_url: string | null
  route: 'FORM' | 'BY_HAND'; state: string; shortlisted: boolean; score: number; breakdown: Breakdown; flags: string[]; application_id: number | null; application_status: string | null; description?: string
  tracks?: { name: string; fit: number; best: boolean }[]; resumes?: ResumeMeta[]
}
export interface ResumeMeta { id: number; job_id: number; version: number; filename: string; created_at: string; company: string; title: string }
export interface Section { key: string; heading: string; text?: string; rows?: { category: string; items: string[] }[]; entries?: { left: string; right: string; sub: string; bullets: { text: string; weight: number }[] }[]; lines?: string[] }
export interface Content { track: string; name: string; titles: string[]; tools: string[]; contact: string[]; sections: Section[] }
export interface Report {
  keywords: { keyword: string; used: number; in_jd_as: string; required: boolean; status: string }[]; requirements: { requirement: string; proof: string; where: string | null }[]; missing: string[]; changed: string[]; dropped: string[]
  checks: { check: string; ok: boolean; detail: string }[]; truth: { verified: number; check: number; unsupported: number; lines: { section: string; text: string; status: string; why: string }[] }
}
export interface Resume extends ResumeMeta { content: Content; report: Report }
export interface Field { name: string; label: string; type: string; required: boolean; options: string[]; value: string; status: 'READY' | 'NEEDS YOU' | 'LEFT FOR YOU' | 'OPTIONAL'; source: string; why: string }
export interface CardRow { label: string; type: string; required: boolean; value: string; expected: string; left_for_you: boolean; problem: string }
export interface Application {
  id: number; job_id: number; status: string; resume_id: number | null; resume_version: number | null; resume_filename: string | null; fields: Field[]; fields_source: string | null; company: string; title: string; location: string; url: string; apply_url: string | null
  source: string; posted_at: string | null; score: number; route: 'FORM' | 'BY_HAND'; applied_at: string | null; follow_up_at: string | null; follow_up_done: boolean; recruiter: string; notes: string; confirmation: string | null; submitted_via: string | null; submit_attempted_at: string | null; updated_at: string
  review: { url: string; rows: CardRow[]; notes: string[]; captcha: boolean; submit_button: string | null } | null; review_token: string | null; events?: { at: string; from_status: string | null; to_status: string; note: string }[]; moves?: string[]
  window_open?: boolean; blocking?: string[]; can_submit?: boolean
}
export interface Brief { id: number; job_id: number; company: string; title: string; status: string; applied_at: string | null; follow_up_at: string | null; recruiter: string }
export interface Overview { applied_this_week: Brief[]; follow_ups_due: Brief[]; upcoming_follow_ups: Brief[]; replies_waiting: Brief[]; interviews: Brief[] }
export interface Task { id: number; command: string; status: 'RUNNING' | 'DONE' | 'FAILED' | 'STOPPED'; log: { at: string; level: string; message: string }[]; result: Dict<any> | null; error: string | null; started_at: string; finished_at: string | null }
export interface SearchRun { id: number; started_at: string; status: string; summary: { checked?: number; checked_names?: string[]; failed?: { company: string; error: string }[]; matches?: number; new?: number; dropped_old?: number; listed?: number; title_matches?: number; place_matches?: number; closer_titles?: string[]; alerts?: { emails: number; jobs: number; note: string } } }
export interface Totals { jobs: number; high_match: number; prepared: number; submitted: number; interviews: number; offers: number; rejected: number; reply_rate: number | null; interview_rate: number | null }
export interface Analytics {
  totals: Totals; funnel: { stage: string; count: number }[]; per_week: { week: string; applications: number }[]; score_bands: { band: string; count: number }[]; jobs_by_source: { name: string; count: number }[]; sent_by_source: { name: string; sent: number; replies: number }[]
  missing_skills: { skill: string; count: number }[]; honest_report: { ready: boolean; message?: string; sent?: number; replies?: number; answered?: string[]; most_missing?: string | null; change?: string }; searches: SearchRun[]
}
export interface Check { label: string; done: boolean; blocking: boolean }
export interface DailyResult { matches: number; new: number; prepared: string[]; needs_you: string[]; filled: string[]; problems: string[] }
export interface Daily { on: boolean; ready: boolean; next_at: string | null; last: { date: string; attempts: number; status: 'RUNNING' | 'DONE' | 'FAILED' | 'STOPPED' | 'INTERRUPTED'; started_at: string; finished_at: string | null; error: string | null; result: DailyResult | null } | null }
export interface Dashboard { totals: Totals; funnel: { stage: string; count: number }[]; per_week: Analytics['per_week']; new_today: number; last_search: SearchRun | null; top_jobs: Job[]; needs_you: { id: number; job_id: number; status: string; company: string; title: string }[]; tracker: Overview; setup: { confirmed: boolean; checklist: Check[] }; prepared_today: number; daily_limit: number }
export interface Experience { kind: string; title: string; company: string; location: string; about: string; start: string; end: string; bullets: string[] }
export interface Project { name: string; date: string; tech: string[]; links: string[]; bullets: string[] }
export interface Track { name: string; summary: string; skills: { category: string; items: string[] }[]; experience: Experience[]; projects: Project[] }
export interface Profile {
  personal: { name: string; email: string; phone: string; city: string }; tracks: Track[]; total_experience_months: number | null; education: { degree: string; institution: string; location: string; grade: string; start: string; end: string }[]
  certifications: { name: string; issuer: string; date: string }[]; achievements: { title: string; detail: string }[]; leadership: { role: string; organisation: string; start: string; end: string; detail: string }[]; publications: string[]
  links: { github: string; linkedin: string; portfolio: string; other: string[] }; preferences: { target_roles: string[]; cities: string[]; work_modes: string[]; skip_companies: string[]; skip_title_words: string[] }
  compensation: { is_fresher: boolean | null; current_lpa: number | null; current_breakup: string; expected_lpa: number | null; minimum_lpa: number | null }; notice: { days: number | null; serving: boolean | null; buyout: boolean | null; earliest_joining: string }
  relocation: { willing: boolean | null; cities: string[] }; work_authorization: string; reason_for_leaving: string
}
export interface ProfileOut { profile: Profile; confirmed_at: string | null; checklist: Check[] }
export interface Answer { key: string; question: string; answer: string; status: string; origin: string }
export interface Draft { id: number; kind: string; recipient: string; subject: string; body: string; gmail_draft_id: string | null; company?: string; title?: string; created_at: string }
