# JobHunt

A personal job search workspace for engineers. It reads employers' public job boards, scores each job against your profile, prepares a one-page resume and answers for it, fills the application form, and stops. Nothing is submitted until you approve that form.

It runs on your own computer with your own Turso database. There is no sign-in: it answers only to the computer it runs on.

## How it works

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
| `backend/app/routers` | HTTP endpoints: all in `api.py` |
| `backend/app/services` | Discovery, scoring, resumes, answers, form filling, Gmail, tracking |
| `backend/app/providers` | Greenhouse, Lever, Ashby and SmartRecruiters |
| `backend/app/migrations` | Database tables. New files are applied when the backend starts |
| `backend/private` | Your own resumes. Ignored by git |
| `frontend/src/site` | Public pages: landing, docs, privacy, terms, 404 |
| `frontend/src/pages` | The dashboard, under `/app` |
| `frontend/src/theme` | Colours, type and spacing for the Astryx design system |
| `frontend/public/brand` | Logo files |
| `mobile app` | Android app, in Kotlin and Jetpack Compose |

## What you need

- Python 3.10 or later
- Node.js 20.19 or later, or 22.12 or later (22.13 or later to rebuild the theme)
- Google Chrome
- A [Turso](https://turso.tech) database

## Install

Commands are for Windows PowerShell. On macOS or Linux use `.venv/bin/` in place of `.venv\Scripts\`.

```powershell
cd backend
python -m venv .venv
.venv\Scripts\python -m pip install -r requirements.txt
copy .env.example .env

cd ..\frontend
npm install
copy .env.example .env
```

## Connect Turso

1. Create a database in the Turso dashboard, or run `turso db create jobhunt`.
2. Get its address with `turso db show --url jobhunt` and a token with `turso db tokens create jobhunt`.
3. Put them in `backend/.env` as `TURSO_DATABASE_URL` and `TURSO_AUTH_TOKEN`.

The tables are made on the first start. There is no local database to fall back on, so the app explains what's missing if these are wrong.

## Run

In two terminals:

```powershell
cd backend
.venv\Scripts\python -m uvicorn app.main:app --port 8000
```

```powershell
cd frontend
npm run dev
```

Open http://localhost:5173 and choose **Get started**. Then:

1. In **Master Profile**, upload a resume or fill in the tabs. Target roles and cities are required.
2. Read every line and confirm it. Searching and resumes stay off until you do.
3. In **Discover Jobs**, choose **Find new jobs**. A full search takes about a minute.
4. **Prepare** a job, answer what it asks you, then fill, review and approve the form.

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

## Android app

The app shows the same jobs, resumes and tracker on your phone. It talks to the backend on your computer, so both must be on the same network.

1. Start the backend so your phone can reach it: `.venv\Scripts\python -m uvicorn app.main:app --host 0.0.0.0 --port 8000`. If Windows asks, allow private networks only.
2. Install the APK from this repository's Releases page.
3. In JobHunt on the computer, open **Settings**, then **Phone**, and choose **Connect a phone**. Scan the code with the app.

Forms are still filled and submitted on the computer. The connection uses plain http on your own network, so use one you trust.

To build it yourself you need JDK 17 or later and the Android SDK:

```powershell
cd "mobile app"
.\gradlew testDebugUnitTest assembleDebug
```

`assembleRelease` signs the APK when `mobile app/keystore.properties` has `storeFile`, `storePassword`, `keyAlias` and `keyPassword`. Keep that file and the key safe and out of git. Updates only install over an app signed with the same key.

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
