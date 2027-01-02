import { Button } from '@astryxdesign/core/Button'
import { CodeBlock } from '@astryxdesign/core/CodeBlock'
import { Heading } from '@astryxdesign/core/Heading'
import { Link } from '@astryxdesign/core/Link'
import type { ReactNode } from 'react'
import { useHealth } from '../accounts'
import { hasAnalytics } from './consent'
import { usePageMeta } from './meta'
import { REPO, Site } from './Site'

const Article = ({ title, children }: { title: string; children: ReactNode }) => <Site><article className="mx-auto max-w-[760px] space-y-5 px-5 py-12 text-[1.05rem] leading-relaxed md:py-20 [&_li]:mt-1.5 [&_ol]:list-decimal [&_ol]:pl-6 [&_ul]:list-disc [&_ul]:pl-6"><Heading level={1} className="text-[clamp(2rem,4vw,2.75rem)] leading-tight">{title}</Heading>{children}</article></Site>
const H = ({ id, children }: { id?: string; children: ReactNode }) => <Heading level={2} id={id} className="scroll-mt-24 pt-5 text-2xl">{children}</Heading>
const Code = ({ children }: { children: string }) => <CodeBlock language="bash" hasLanguageLabel={false} code={children} />

export function Docs() {
  usePageMeta('Documentation | JobHunt', 'How to set up JobHunt, connect Turso and Gmail, and run a search.')
  return <Article title="Documentation">
    <p>JobHunt runs on your computer: a Python backend, a web app and your own Turso database. The <Link href={REPO} isExternalLink>README on GitHub</Link> covers each step in more detail.</p>
    <H>What you need</H><ul><li>Python 3.10 or later, and Node.js 20.19 or later</li><li>Google Chrome, for filling forms</li><li>A Turso database: its URL and a token</li><li>Optional: a Google OAuth client, for Gmail alerts</li></ul>
    <H>Start the backend</H><p>Copy .env.example to .env in the backend folder and fill in the two Turso values. The tables are created on the first start.</p>
    <Code>{'cd backend\npython -m venv .venv\n.venv\\Scripts\\pip install -r requirements.txt\n.venv\\Scripts\\python -m uvicorn app.main:app --port 8000'}</Code>
    <H>Start the web app</H><Code>{'cd frontend\nnpm install\nnpm run dev'}</Code><p>Open http://localhost:5173 and choose Get started.</p>
    <H>First search</H><ol><li>In Master Profile, import your resume or fill it in. Target roles and cities are required.</li><li>Read every tab, then confirm that it’s true.</li><li>In Discover Jobs, choose Find new jobs. A full search takes about a minute.</li><li>Prepare a job to get its resume and answers.</li></ol>
    <H>Gmail alerts</H><p>LinkedIn and Naukri don’t allow automated reading, so their jobs arrive through the alert emails you set up there. Integrations lists the values to add and the redirect address to register with Google.</p>
  </Article>
}

export function Privacy() {
  const accounts = !!useHealth().data?.accounts
  usePageMeta('Privacy policy | JobHunt', 'What JobHunt stores, where it goes, and how to remove it.')
  return <Article title="Privacy policy">
    <p>JobHunt is software that you run yourself. The person who runs an installation controls its data. The project’s authors don’t receive it.</p>
    <H>What is stored</H><ul><li>Your profile, resumes, saved answers, jobs, applications and notes</li><li>If you connect Gmail: an encrypted access token, and the job alerts and recruiter messages it reads</li></ul><p>All of it is kept in the Turso database set up for this installation.</p>
    <H>Where data is sent</H><ul><li>To Turso, which hosts the database</li><li>To job boards, which are asked for their public postings. Your profile isn’t included.</li><li>To an employer’s form, when you ask JobHunt to fill it. It is submitted only after you approve it.</li><li>To Google, if you connect Gmail</li></ul>
    <H>Gmail</H><p>JobHunt reads job alerts and replies from recruiters. Saving drafts is a separate permission. It has no function that sends mail. You can disconnect it in Integrations, or in your Google account.</p>
    <H>Cookies</H><p>{accounts ? 'A sign-in cookie is set when you sign in, and removed when you sign out.' : 'JobHunt itself sets no cookies.'} {hasAnalytics ? 'If you allow it, Google Analytics counts visits to the public pages and uses its own. It never runs in the dashboard, and you can change your choice from the page footer.' : 'There is no analytics or advertising.'}</p>
    {accounts && <><H>Accounts on this site</H><p>Each account has a database of its own, which other accounts can’t reach. The site keeps your name, email address, a scrambled form of your password and the devices you’re signed in on. One necessary cookie keeps you signed in. In Settings, Account you can download everything or delete your account and its database. The people who run the site see counts only.</p></>}
    <H>Removing your data</H><p>Delete the Turso database to remove everything that JobHunt stored. Anything you submitted to an employer is held by that employer.</p>
  </Article>
}

export function Terms() {
  usePageMeta('Terms | JobHunt', 'The terms for using JobHunt.')
  return <Article title="Terms">
    <p>By using JobHunt you agree to these terms.</p>
    <H>Your part</H><ul><li>Keep your profile true. You are responsible for what you send to employers.</li><li>Read every form before you approve it, and answer legal declarations yourself.</li><li>Follow the rules of the job boards and services you connect.</li><li>Keep the keys in your .env files private.</li></ul>
    <H>What JobHunt doesn’t promise</H><p>Match scores are estimates from the text of a posting. Postings can be wrong, out of date or withdrawn. JobHunt doesn’t promise interviews, offers or that a form will always work.</p>
    <H>The software</H><p>JobHunt is provided as it is, without a warranty, as far as the law allows. Services such as Turso, Google and the job boards have their own terms.</p>
  </Article>
}

export function NotFound() {
  usePageMeta('Page not found | JobHunt', 'This page doesn’t exist.', true)
  return <Site><div className="mx-auto max-w-[620px] space-y-5 px-5 py-24 md:py-36"><Heading level={1} className="text-[clamp(2rem,5vw,3.25rem)] leading-tight">This page isn’t here</Heading><p className="text-lg text-secondary">The address may be mistyped, or the page may have moved.</p><Button variant="primary" size="lg" label="Go to the home page" href="/" /></div></Site>
}
