<div align="center">

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="frontend/public/brand/jobhunt-logo-dark.svg">
  <source media="(prefers-color-scheme: light)" srcset="frontend/public/brand/jobhunt-logo-light.svg">
  <img alt="JobHunt" src="frontend/public/brand/jobhunt-logo-light.svg" height="72">
</picture>

**Find the right role. Make every application count.**

JobHunt reads employers' own job boards, scores each job against your profile, writes a one-page resume and answers for the best ones, fills the application form, and stops. You read it and press Submit.

![Python](https://img.shields.io/badge/Python-3.10%2B-7B1F2E?logo=python&logoColor=white)
![FastAPI](https://img.shields.io/badge/FastAPI-backend-7B1F2E?logo=fastapi&logoColor=white)
![React](https://img.shields.io/badge/React-19-7B1F2E?logo=react&logoColor=white)
![TypeScript](https://img.shields.io/badge/TypeScript-strict-7B1F2E?logo=typescript&logoColor=white)
![Turso](https://img.shields.io/badge/Turso-libSQL-7B1F2E?logo=turso&logoColor=white)
![Kotlin](https://img.shields.io/badge/Android-Kotlin-7B1F2E?logo=kotlin&logoColor=white)

[Quick start](#quick-start) · [What it does every day](#what-it-does-every-day) · [Android app](#android-app) · [Settings](#settings) · [Security](#security)

</div>

![The Overview page: today's numbers, best matches and the daily run](.github/images/overview.png)

*Every name, company and job in these pictures is invented.*

## What it does

| | |
|---|---|
| **Finds jobs** | Reads 91 companies' public boards on Greenhouse, Lever, Ashby and SmartRecruiters. LinkedIn and Naukri jobs arrive through your Gmail alerts |
| **Scores them** | Out of 100: skills 40, experience 20, city and work mode 15, freshness 15, salary 10. Every point is explained, and you can change the weights |
| **Warns you** | Marks stretch roles, old postings, jobs you already applied to, and posts that ask for money |
| **Writes the resume** | One page, for that job, as PDF and Word. Each line is checked against your profile, so nothing is invented |
| **Answers questions** | Drafts answers from your profile. What only you know waits for you |
| **Fills the form** | Opens the employer's page in Chrome, fills it, and shows you a review |
| **Keeps track** | Statuses, follow-ups after 6 working days, recruiter mail, reply rates, and an Excel download |

<table>
  <tr>
    <td width="50%"><img src=".github/images/jobs.png" alt="Discover Jobs: today's numbered list with scores and missing skills"></td>
    <td width="50%"><img src=".github/images/job.png" alt="One job with its score explained"></td>
  </tr>
  <tr>
    <td><img src=".github/images/resume.png" alt="A resume made for one job, with its checks"></td>
    <td><img src=".github/images/application.png" alt="Answers ready to paste into a form"></td>
  </tr>
</table>

## What it does every day

Once you confirm your profile, JobHunt runs by itself once a day, at 8:00 unless you change it.

1. It searches every company on your list.
2. It prepares the best new matches: 5 a day at most, scoring 60 or more.
3. It fills the forms whose answers are all ready.
4. It stops. The forms wait under **Applications** for you to read and submit.

The backend has to be running. If the computer was off at 8:00, the run starts when the backend does. A failed run is tried again, up to three times. **Settings, Automation** has a switch for each step, the time and the lowest score.

It never submits by itself, ticks a consent box, solves a CAPTCHA, enters a password or one-time code, or pays a fee.

## Quick start

You need Python 3.10 or later, Node.js 20.19 or 22.12 or later, Google Chrome, and a free [Turso](https://turso.tech) database. Commands are for Windows PowerShell. On macOS or Linux use `.venv/bin/` in place of `.venv\Scripts\`.

**1. Install**

```powershell
git clone https://github.com/RiteshKumar2e/JOB-HUNTING-ENGINE.git
cd JOB-HUNTING-ENGINE\backend
python -m venv .venv
.venv\Scripts\python -m pip install -r requirements.txt
copy .env.example .env

cd ..\frontend
npm install
copy .env.example .env
```

**2. Connect Turso**

Create a database in the Turso dashboard, or with `turso db create jobhunt`. Get its address with `turso db show --url jobhunt` and a token with `turso db tokens create jobhunt`. Put them in `backend/.env` as `TURSO_DATABASE_URL` and `TURSO_AUTH_TOKEN`. The tables are made on the first start.

**3. Run**, in two terminals

```powershell
cd backend
.venv\Scripts\python -m uvicorn app.main:app --port 8000
```

```powershell
cd frontend
npm run dev
```

**4. Start**

Open http://localhost:5173 and choose **Get started**. Upload your resume, add your target roles and cities, read every line, and confirm it. The first search starts straight away.

## How it fits together

```text
Browser ── http://localhost:5173 ── Vite (web app, passes /api on)
                                      │
                                      ▼
                              FastAPI, port 8000 ── Turso (all data)
                                 │        │
              public job boards ─┘        └─ Gmail (optional), local Chrome (form filling)
```

| Folder | What's in it |
|---|---|
| `backend/app/routers` | HTTP endpoints. `accounts.py` is used only with accounts |
| `backend/app/services` | Discovery, scoring, resumes, answers, form filling, the daily run, Gmail, tracking |
| `backend/app/providers` | Greenhouse, Lever, Ashby and SmartRecruiters |
| `backend/app/migrations` | Database tables. New files are applied when the backend starts |
| `backend/private` | Your own resumes. Ignored by git |
| `frontend/src/site` | Public pages: landing, docs, privacy, terms, 404 |
| `frontend/src/pages` | The dashboard, under `/app` |
| `frontend/src/theme` | Colours, type and spacing for the Astryx design system |
| `frontend/public/brand` | Logo files |
| `mobile app` | Android app, in Kotlin and Jetpack Compose |

## Android app

<p align="center">
  <img src=".github/images/app-overview.png" width="23%" alt="App: overview and the daily run">
  <img src=".github/images/app-jobs.png" width="23%" alt="App: jobs with their scores">
  <img src=".github/images/app-job.png" width="23%" alt="App: one job's score explained">
  <img src=".github/images/app-application.png" width="23%" alt="App: a prepared application">
</p>

The app shows the same jobs, resumes and tracker on your phone. It talks to the backend on your computer, so both must be on the same network.

1. Start the backend so your phone can reach it: `.venv\Scripts\python -m uvicorn app.main:app --host 0.0.0.0 --port 8000`. If Windows asks, allow private networks only.
2. Install the APK from this repository's [Releases](https://github.com/RiteshKumar2e/JOB-HUNTING-ENGINE/releases) page, or build it as shown below.
3. The backend prints an address and a code in its terminal when it starts. Type both into the app and choose **Connect**. The code stays the same until you make a new one. To scan a code instead, open **Settings**, then **Phone**, on the computer.

Forms are still filled and submitted on the computer. The connection uses plain http on your own network, so use one you trust.

To build it yourself you need JDK 17 or later and the Android SDK:

```powershell
cd "mobile app"
.\gradlew testDebugUnitTest assembleDebug
```

`assembleRelease` signs the APK when `mobile app/keystore.properties` has `storeFile`, `storePassword`, `keyAlias` and `keyPassword`. Keep that file and the key safe and out of git. Updates only install over an app signed with the same key.

## Settings

`backend/.env`

| Name | Needed | Purpose |
|---|---|---|
| `TURSO_DATABASE_URL`, `TURSO_AUTH_TOKEN` | Yes | The database |
| `TOKEN_ENCRYPTION_KEY` | For Gmail | Encrypts Gmail tokens. `.env.example` has the command that makes one |
| `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `GOOGLE_REDIRECT_URI` | For Gmail | The Google OAuth client |
| `APP_ACCESS_TOKEN` | Outside this computer | The dashboard asks for it before it opens |
| `ENFORCE_HTTPS` | On a server | Sends http to https |
| `FRONTEND_ORIGIN` | No | Address of the web app. Default `http://localhost:5173` |
| `BROWSER_CHANNEL`, `BROWSER_HEADLESS`, `TIMEZONE` | No | Form filling and dates |

`frontend/.env` (public, so never put secrets here)

| Name | Purpose |
|---|---|
| `VITE_API_URL` | Where the backend runs |
| `VITE_SITE_URL` | Public address, used in the sitemap and link previews |
| `VITE_GA_ID` | Optional Google Analytics. Public pages only, and only after a visitor allows it |

## Gmail

LinkedIn and Naukri don't allow automated reading, so their jobs arrive through the alert emails you set up on those sites.

1. In [Google Cloud](https://console.cloud.google.com), create a project and enable the Gmail API.
2. Set up the OAuth consent screen and add yourself as a test user.
3. Create an OAuth client of type **Web application** with the redirect address `http://localhost:8000/api/gmail/callback`.
4. Put the client ID, the secret and a `TOKEN_ENCRYPTION_KEY` in `backend/.env`, then restart the backend.
5. In the app, open **Integrations** and connect.

JobHunt reads mail. Saving drafts is a separate permission. It has no code that sends mail.

## Commands

Press Ctrl+K in the dashboard.

| Command | What it does |
|---|---|
| `SETUP` | Shows what your profile still needs |
| `RUN` | Finds and scores new jobs |
| `PREPARE 1,3` | Makes resumes and answers for jobs 1 and 3 on today's list |
| `FILL 1` | Fills the form for job 1 and stops before submitting |
| `REVIEW` | Opens forms waiting for your approval |
| `SUBMIT 1` | Submits job 1, only after you have read its review |
| `TRACKER` | Opens your applications |
| `STOP` | Stops whatever is running |

## Accounts for several people

JobHunt is made for one person, without a sign-in. With `MULTI_USER=true` it becomes a site where people register, verify their email and sign in.

- Each account gets **a Turso database of its own**. A request can reach only the database of whoever is signed in, and a request from nobody reaches none.
- Searches, daily runs, Gmail, phones and settings all belong to one account.
- People can see and end their sessions, download everything, and delete their account with its database.
- The **Service** page shows counts and can pause every daily run. It can't open anyone's data.

| Name | Purpose |
|---|---|
| `MULTI_USER` | Turns accounts on |
| `ACCOUNTS_DATABASE_URL`, `ACCOUNTS_AUTH_TOKEN` | A separate Turso database for accounts and sessions |
| `TURSO_API_TOKEN`, `TURSO_ORG`, `TURSO_GROUP` | Makes a database for each new account |
| `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASSWORD`, `MAIL_FROM` | Sends verification and password links. Registration stays closed without it |
| `TOKEN_ENCRYPTION_KEY` | Encrypts each account's database token |
| `OWNER_EMAIL` | This address keeps the existing database and can open **Service** |

On a server nobody can see the browser window, so a form that needs a CAPTCHA or a sign-in is left for the person to fill with the Paste Pack. For Gmail, Google must first verify your OAuth app, because reading mail is a restricted permission.

## Tests

```powershell
cd backend
.venv\Scripts\python -m pip install -r requirements-dev.txt
.venv\Scripts\python -m pytest -n 4

cd ..\frontend
npm run build
```

`tests/test_browser.py` fills a local test page in real Chrome. The other tests use a stand-in for Turso. To run them against a real libSQL server instead, set `LIBSQL_TEST_URL`. **They delete every table there, so never point it at your own database.** Use one server at a time, without `-n`.

After editing `frontend/src/theme/jobhunt.ts`, run `npm run theme`. `npm run doctor` checks the Astryx setup.

## Troubleshooting

| Problem | What to do |
|---|---|
| The page has no spacing, or everything is stacked at the left | The dev server started before packages were updated. Stop it and run `npm run dev` again |
| "The backend isn't responding" | Start it on the port in `VITE_API_URL` |
| "Found another Vite dev process" | Another copy is running. Close it first |
| A new page or setting is missing | Restart the backend so that it loads the new code and tables |
| Turso rejected the auth token | Make a new token and restart the backend |
| A form stops at a sign-in or CAPTCHA | Finish it in the Chrome window, then choose **Fill** again |

## Security

- Without `APP_ACCESS_TOKEN`, the API answers only requests from this computer. Anyone who can use this computer can open the dashboard.
- Job posts, emails and web pages are treated as plain data. Instructions inside them are never followed.
- JobHunt never ticks consent boxes, answers legal declarations, solves CAPTCHAs, or enters passwords and one-time codes.
- An application is called submitted only when the site confirms it. An unclear result is never retried.
- Keep `.env` files and `backend/private` out of git. Both are already ignored.

## Putting it on a server

Serve `frontend/dist` and pass `/api` to the backend from the same https address. Unknown paths should return `index.html`. Set `APP_ACCESS_TOKEN`, `ENFORCE_HTTPS=true`, `FRONTEND_ORIGIN` and `VITE_SITE_URL`. Form filling opens a Chrome window on the computer that runs the backend, so that part needs a desktop.
