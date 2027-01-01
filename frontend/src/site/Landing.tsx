import { Button } from '@astryxdesign/core/Button'
import { Collapsible } from '@astryxdesign/core/Collapsible'
import { Heading } from '@astryxdesign/core/Heading'
import { Link } from '@astryxdesign/core/Link'
import { List, ListItem } from '@astryxdesign/core/List'
import { Text } from '@astryxdesign/core/Text'
import type { ReactNode } from 'react'
import { KeywordTable } from '../components/KeywordTable'
import { SkillGroups } from '../components/Match'
import { Panel, Tag } from '../components/ui'
import { demoJobs, demoKeywords } from './demo'
import { usePageMeta } from './meta'
import { ApplicationList, HeroPreview, ProductPreview } from './Preview'
import { Site, WIDTH } from './Site'

const Title = ({ children }: { children: ReactNode }) => <Heading level={2} textWrap="balance" className="max-w-[22ch] text-[clamp(1.75rem,3.4vw,2.6rem)] leading-[1.15]">{children}</Heading>
const Lead = ({ children }: { children: ReactNode }) => <Text as="p" display="block" color="secondary" className="max-w-[58ch] text-lg leading-relaxed">{children}</Text>
const Section = ({ id, tint, children }: { id?: string; tint?: boolean; children: ReactNode }) => <section id={id} className={`scroll-mt-16 border-t border-border py-16 md:py-24 ${tint ? 'bg-surface' : ''}`}><div className={WIDTH}>{children}</div></section>

const VALUES = ['Engineering jobs read from employers’ own job boards', 'A match score you can check, part by part', 'A separate resume for each job, built only from your facts', 'One tracker for replies, interviews and follow-ups', 'Nothing submitted until you approve it']

const SOURCES = [['Greenhouse, Lever, Ashby, SmartRecruiters', 'Public job boards of the companies you choose'], ['LinkedIn and Naukri', 'Only through the alert emails they send to your Gmail'], ['Any other job', 'Paste a link, the text or a screenshot']] as const
const FEATURES: { title: string; text: string; show: ReactNode }[] = [
  { title: 'Look where companies post first', text: 'JobHunt checks the career portals of 91 employers to begin with, and you can add more. It keeps the roles and cities you asked for and drops old postings.', show: <Panel title="Where jobs come from" flush><List hasDividers>{SOURCES.map(([l, d]) => <ListItem key={l} label={<Text weight="semibold">{l}</Text>} description={d} />)}</List></Panel> },
  { title: 'See what fits and what’s missing', text: 'Every score is made of five parts: skills, experience, place, freshness and salary. Each part says why, so you can decide whether the job is worth your time.', show: <Panel title="Backend Engineer, Example Payments" action={<Tag label="Demo data" />}><SkillGroups parts={demoJobs[0].breakdown.parts} /></Panel> },
  { title: 'A resume for this job, not for every job', text: 'It picks the work that answers the posting, keeps to one page, and gives you PDF and Word files that applicant systems can read. A skill you don’t have is reported as missing, never added.', show: <Panel title="Keyword coverage" action={<Tag label="Demo data" />} flush><KeywordTable stacked keywords={demoKeywords} /></Panel> },
]
const MORE: { title: string; text: string; show: ReactNode }[] = [
  { title: 'Forms, already filled', text: 'Answers come from your profile and your saved wording. If a fact is missing, JobHunt asks you.', show: <List hasDividers><ListItem label="Why this role?" description="Written for the job from your projects" endContent={<Tag tone="good" label="Ready" />} /><ListItem label="Notice period" description="Not in your profile yet" endContent={<Tag tone="warn" label="Needs you" />} /></List> },
  { title: 'Every application in one place', text: 'Status, recruiter, notes and history, with a follow-up date six working days after you apply.', show: <ApplicationList /> },
  { title: 'You approve, then it submits', text: 'You see each answer beside what the form really holds. Consent boxes, captchas and declarations are always left to you.', show: <List hasDividers><ListItem label="Email" description="Same in the form and your profile" endContent={<Tag tone="good" label="Matches" />} /><ListItem label="Privacy consent" description="Only you can tick this" endContent={<Tag label="Left for you" />} /></List> },
]
const STEPS = [['Build your profile', 'Import your resume, correct it, and confirm that every line is true.'], ['Discover relevant jobs', 'Run a search. Matches arrive ranked, each with its reasons.'], ['Prepare tailored applications', 'Get a resume and answers for the job, ready for you to edit.'], ['Review, approve and track', 'Check the filled form, approve it, and follow what happens next.']] as const
const CONTROL = [['You send every application', 'Submitting needs your approval for that one form. If the form changes, you’re asked again.'], ['Nothing is made up', 'Each resume line is traced back to your profile. A line with no proof is refused.'], ['Connections you can end', 'Gmail is optional and can’t send mail from JobHunt. Its tokens are encrypted, and you can disconnect at any time.'], ['A record of everything', 'Searches, resumes, approvals and status changes are all logged for you to read.']] as const
const FAQ: [string, ReactNode][] = [
  ['What is JobHunt?', 'A job search workspace for engineers that you run yourself. It finds jobs, scores them against your profile, prepares a resume and answers for each one, and tracks your applications.'],
  ['How are jobs discovered?', 'It reads the public job boards of companies that use Greenhouse, Lever, Ashby or SmartRecruiters. If you connect Gmail, it also reads your LinkedIn and Naukri alert emails. You can add any other job by link, text or screenshot.'],
  ['Can I customize my resume?', 'Yes. You can edit every section of the version made for a job, and each change is saved as a new version. Lines that your profile doesn’t support are refused.'],
  ['Does JobHunt automatically submit applications?', 'No. It can fill a supported form in a Chrome window that you can see, then it stops. It submits only after you have reviewed the form and approved it.'],
  ['Can I track applications?', 'Yes. Each one has a status, history, notes, a recruiter and a follow-up date. Applications you send by hand can be tracked too.'],
  ['Which integrations are supported?', 'Greenhouse, Lever, Ashby and SmartRecruiters job boards, Gmail for alerts and recruiter mail, and a Turso database that belongs to you.'],
]

export default function Landing() {
  usePageMeta('JobHunt: job search and application management for engineers', 'Discover relevant engineering roles, prepare tailored applications and keep every opportunity organized in one place. Nothing is submitted without your approval.')
  return <Site>
    <section className={`${WIDTH} grid items-center gap-12 py-12 md:py-20 lg:grid-cols-[1.05fr_1fr] lg:gap-16`}>
      <div className="space-y-7">
        <Heading level={1} textWrap="balance" className="max-w-[14ch] text-[clamp(2.4rem,5.6vw,4.1rem)] leading-[1.06] tracking-tight">Your next opportunity deserves a better search.</Heading>
        <Text as="p" display="block" color="secondary" className="max-w-[46ch] text-xl leading-relaxed">Discover relevant engineering roles, prepare tailored applications and keep every opportunity organized in one place.</Text>
        <div className="flex flex-wrap items-center gap-x-6 gap-y-4"><Button variant="primary" size="lg" className="min-h-11 px-6" label="Get started" href="/register" /><Link href="/#product" weight="semibold">Explore the platform</Link></div>
      </div>
      <HeroPreview />
    </section>

    <section aria-label="What you get" className="border-t border-border bg-surface"><ul className={`${WIDTH} grid gap-x-8 gap-y-6 py-10 sm:grid-cols-2 lg:grid-cols-5`}>{VALUES.map(v => <li key={v} className="border-l-2 border-accent pl-4"><Text>{v}</Text></li>)}</ul></section>

    <Section id="features"><div className="space-y-20 md:space-y-28">
      <div className="space-y-4"><Title>From the first search to the final answer</Title><Lead>Each step uses the same facts about you, so nothing has to be typed twice or remembered.</Lead></div>
      {FEATURES.map((f, i) => <div key={f.title} className="grid items-center gap-8 md:grid-cols-2 lg:gap-16">
        <div className={`space-y-4 ${i % 2 ? 'md:order-2' : ''}`}><Heading level={3} textWrap="balance" className="text-[clamp(1.4rem,2.4vw,1.85rem)] leading-tight">{f.title}</Heading><Lead>{f.text}</Lead></div>
        <div className="min-w-0">{f.show}</div>
      </div>)}
      <div className="grid gap-10 lg:grid-cols-3 lg:gap-0 lg:divide-x lg:divide-border">{MORE.map(f => <div key={f.title} className="flex min-w-0 flex-col gap-4 lg:px-8 lg:first:pl-0 lg:last:pr-0"><Heading level={3} className="text-xl">{f.title}</Heading><Text as="p" display="block" color="secondary" className="lg:min-h-[3lh]">{f.text}</Text><div className="border-y border-border">{f.show}</div></div>)}</div>
    </div></Section>

    <Section id="how" tint><Title>How it works</Title>
      <ol className="mt-12 grid gap-10 sm:grid-cols-2 lg:grid-cols-4 lg:gap-0">{STEPS.map(([t, d], i) => <li key={t} className="space-y-3 border-t-2 border-accent pt-5 lg:pr-8"><span aria-hidden className="block font-heading text-3xl text-accent">0{i + 1}</span><Heading level={3} className="text-xl">{t}</Heading><Text as="p" display="block" color="secondary">{d}</Text></li>)}</ol>
    </Section>

    <Section id="product"><div className="space-y-4 pb-10"><Title>Try the product itself</Title><Lead>These are the real screens, filled with invented jobs. Open a job, shortlist it, or move between the tabs.</Lead></div><ProductPreview /></Section>

    <Section tint><div className="grid gap-12 lg:grid-cols-[1fr_1.6fr]"><div className="space-y-4"><Title>Private, and under your control</Title><Lead>Your data stays in your own database. <Link href="/privacy">Read the privacy policy</Link></Lead></div>
      <dl className="grid gap-x-10 gap-y-8 sm:grid-cols-2">{CONTROL.map(([t, d]) => <div key={t} className="space-y-1.5"><dt className="text-lg font-semibold">{t}</dt><dd className="text-secondary">{d}</dd></div>)}</dl></div></Section>

    <Section id="pricing"><div className="grid items-start gap-8 lg:grid-cols-[1fr_1.6fr]"><Title>Pricing</Title><div className="space-y-4"><Text as="p" display="block" className="font-heading text-2xl">There are no paid plans.</Text><Lead>You run JobHunt on your own computer, so there’s nothing to subscribe to. It needs a Turso database in your name, and Gmail is optional. Any cost there is set by those services.</Lead><Link href="/docs" weight="semibold">See what you need to set it up</Link></div></div></Section>

    <Section id="questions" tint><div className="grid gap-10 lg:grid-cols-[1fr_1.6fr]"><Title>Questions</Title><div className="divide-y divide-border border-y border-border">{FAQ.map(([q, a]) => <Collapsible key={q} defaultIsOpen={false} trigger={<span className="block py-4 text-lg font-semibold">{q}</span>}><Text as="p" display="block" color="secondary" className="max-w-[62ch] pb-5 leading-relaxed">{a}</Text></Collapsible>)}</div></div></Section>

    <Section><div className="flex flex-wrap items-end justify-between gap-8"><Title>Make your next application count.</Title><Button variant="primary" size="lg" className="min-h-11 px-6" label="Start your job search" href="/register" /></div></Section>
  </Site>
}
