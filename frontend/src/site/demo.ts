import type { Breakdown, Job, Report } from '../types'

/** Invented examples for the public page, always shown under a "Demo data" label. No real company or person. */
const part = (points: number, max: number, why: string) => ({ points, max, ratio: points / max, why })
type Demo = Pick<Job, 'id' | 'title' | 'company' | 'location' | 'work_mode'> & { days: number; flags?: string[]; have: string[]; missing: string[]; parts: Breakdown['parts'] }
const DEMO: Demo[] = [
  { id: 1, title: 'Backend Engineer', company: 'Example Payments', location: 'Bengaluru, India', work_mode: 'hybrid', days: 2, have: ['Python', 'FastAPI', 'PostgreSQL', 'Docker', 'REST APIs'], missing: ['Kafka'],
    parts: { skills: part(33.3, 40, 'Your profile proves 5 of 6 required skills'), experience: part(20, 20, 'Asks for 0 to 2 years; you have 1'), location: part(15, 15, 'Bengaluru is on your list. Hybrid suits you'), freshness: part(13, 15, 'Posted 2 days ago'), salary: part(5, 10, 'Salary isn’t shown, so half the points') } },
  { id: 2, title: 'Machine Learning Engineer', company: 'Example Health', location: 'Pune, India', work_mode: 'office', days: 5, have: ['Python', 'PyTorch', 'Computer Vision'], missing: ['MLflow', 'Kubernetes'],
    parts: { skills: part(24, 40, 'Your profile proves 3 of 5 required skills'), experience: part(20, 20, 'Asks for 1 year; you have 1'), location: part(15, 15, 'Pune is on your list. Office suits you'), freshness: part(10, 15, 'Posted 5 days ago'), salary: part(5, 10, 'Salary isn’t shown, so half the points') } },
  { id: 3, title: 'Platform Engineer', company: 'Example Cloud', location: 'Remote, India', work_mode: 'remote', days: 9, flags: ['STRETCH'], have: ['Docker', 'Linux'], missing: ['Terraform', 'Go'],
    parts: { skills: part(20, 40, 'Your profile proves 2 of 4 required skills'), experience: part(10, 20, 'Asks for 2 years; you have 1. Short by 1'), location: part(15, 15, 'Remote is on your list'), freshness: part(8, 15, 'Posted 9 days ago'), salary: part(5, 10, 'Salary isn’t shown, so half the points') } },
]
export const demoJobs: Job[] = DEMO.map(({ days, have, missing, flags = [], parts, ...j }, i) => {
  const score = Object.values(parts).reduce((n, p) => n + p.points, 0)
  return { ...j, number: i + 1, source: 'greenhouse', salary: null, posted_at: new Date(Date.now() - days * 864e5).toISOString(), url: '', apply_url: null, route: 'FORM', state: 'OPEN', shortlisted: false, flags, application_id: null, application_status: null,
    score, breakdown: { score, scam: [], why: '', gap: missing.join(', '), parts: { ...parts, skills: { ...parts.skills, matched: have, missing } } } }
})
export const demoKeywords: Report['keywords'] = [['Python', 4, 'GOOD'], ['FastAPI', 3, 'GOOD'], ['PostgreSQL', 2, 'GOOD'], ['Docker', 1, 'ONCE'], ['Kafka', 0, 'MISSING']].map(([keyword, used, status]) => ({ keyword: String(keyword), used: Number(used), status: String(status), in_jd_as: String(keyword), required: true }))
export const demoChecks = ['Every line traced to the profile', 'Fits on one page', 'Text can be read by applicant systems']
export const demoApplications = [
  { id: 1, title: 'Backend Engineer', company: 'Example Payments', status: 'INTERVIEW', next: 'Interview on Tuesday' },
  { id: 2, title: 'Data Engineer', company: 'Example Retail', status: 'SUBMITTED', next: 'Follow up in 4 working days' },
  { id: 3, title: 'Machine Learning Engineer', company: 'Example Health', status: 'READY FOR REVIEW', next: 'Waiting for your approval' },
  { id: 4, title: 'Platform Engineer', company: 'Example Cloud', status: 'NEEDS YOU', next: 'One question to answer' },
]
