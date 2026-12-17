# CRM template

A complete, ready-to-brand CRM: a drag-and-drop deals board, contacts, a full activity timeline (notes, tasks, calls, texts, emails, meetings), Gmail sending and logging, email and text templates, sequences, a public booking page, a Google Calendar on the dashboard, in-app e-signatures for agreements, Quo (OpenPhone) texting and call summaries, team invites, and an AI-assistant connector (Claude, ChatGPT and others).

It ships with **no data**: no contacts, deals, templates or company details. Everything company-specific lives in one file.

Stack: Next.js 15 · Postgres (Supabase) via Drizzle ORM · Auth.js (Google sign-in + email/password) · Tailwind CSS 4. Hosted on Netlify.

---

## 1. Make it yours: `brand.config.ts`

Open **`brand.config.ts`** (top folder) and change the values. That's the only file you need to edit.

| Setting | What it changes |
| --- | --- |
| `brand.name`, `legalName`, `appName`, `headerText` | Company name everywhere: top bar, sign-in page, emails, agreements, PDFs, booking page |
| `brand.logo` | Logo file. Replace `public/logo.svg` with your own (SVG or PNG; square works best) |
| `brand.phone`, `website`, `exampleEmail` | Public phone shown on signing pages and agreement emails (leave `""` to hide) |
| `brand.colors` | Buttons, links, top bar, email buttons, agreement PDFs, calendar colours |
| `brand.font` | Any Google Font name, e.g. `"Montserrat"`, `"Lato"` |
| `brand.currency`, `timeZone`, `timeZoneLabel`, `holidays` | Money format, the time zone every date is shown in, which holidays sequences skip |
| `terms` | Industry words: what you call the people who sign agreements, your role on agreements, the default agreement name and email message |
| `pipeline` | Starting pipeline stages (you can also rename and reorder them in the app later) |
| `automationStages` | Which stage a deal moves to when a meeting is booked, an agreement is sent, and an agreement is signed |
| `valueTiers`, `lifetimeValue` | How the dashboard values the pipeline |
| `contactGroups`, `leadSources`, `noFirstNameGroups` | Starting contact groups and lead sources (both editable in the app later) |
| `dealTypes`, `growthGoal` | The dashboard growth goal tracker (target, dates, split by deal type) |
| `features.propertyFields` | Turns on real-estate fields on deals (property type, bedrooms, bathrooms, guests, parking, furnishing) |

The browser-tab icon is `src/app/icon.svg`; swap it for your own.

Starter agreement: a short placeholder service agreement is created the first time someone opens **Agreements > Agreement templates**. Replace it with your own (you can upload a Word file there). Have a lawyer review the agreement you actually use.

---

## 2. Set it up (about an hour, once per company)

You need free accounts on **GitHub**, **Supabase**, **Netlify** and **Google Cloud**. Optional: **Quo** (texting/calls) and an **Anthropic API key** (call summaries).

### a. Database (Supabase)
1. Create a new Supabase project. Save the database password.
2. Project settings > Database > Connection string > **Transaction pooler**. Copy it; this is `DATABASE_URL` (put your password in it).
3. On a computer with Node.js 20+ and this repository:
   ```bash
   cp .env.example .env        # paste DATABASE_URL into .env
   npm install
   npm run db:migrate          # creates every table (Row Level Security on)
   SEED_USER_EMAIL=you@yourcompany.com SEED_USER_NAME="Your Name" npm run db:seed
   ```
   `db:seed` adds the pipeline, groups and lead sources from `brand.config.ts`, plus your first user. It is safe to run again.

   No computer handy? Paste each `drizzle/*.sql` file, in number order (`0000_init.sql` first), into the Supabase **SQL editor** and run it instead of `db:migrate`, then run `db:seed` later from anywhere.

### b. Google sign-in, Gmail and Calendar (Google Cloud console)
1. Create a project. **APIs & Services > Library**: enable the **Gmail API** and **Google Calendar API**.
2. **OAuth consent screen**: set it up (Internal if you use Google Workspace, otherwise External and add your team as test users or publish it). Add these scopes:
   `gmail.send`, `gmail.readonly`, `gmail.settings.basic`, `calendar.events`, `calendar.freebusy`, `calendar.calendarlist.readonly`.
3. **Credentials > Create OAuth client ID > Web application**. Authorized redirect URIs (use your real site address):
   - `https://YOUR-SITE.netlify.app/api/auth/callback/google`
   - `https://YOUR-SITE.netlify.app/api/gmail/callback`
4. Copy the client ID and secret into `AUTH_GOOGLE_ID` and `AUTH_GOOGLE_SECRET`.

### c. Hosting (Netlify)
1. **Add new site > Import an existing project** and pick this GitHub repository. Netlify detects Next.js.
2. **Site configuration > Environment variables**: add the values from `.env.example`. Required: `DATABASE_URL`, `AUTH_SECRET` (run `npx auth secret` to make one), `AUTH_GOOGLE_ID`, `AUTH_GOOGLE_SECRET`, `ALLOWED_EMAILS` (the admins' emails, comma-separated).
3. Deploy. Sign in with an admin's Google account, then open **Settings** to connect Gmail and Google Calendar, add a signature, set up the booking page, and invite your team (**Settings > Team**).
4. Background jobs (task reminders, scheduled emails, sequences, Quo syncing, call summaries) run automatically as Netlify scheduled functions (`netlify/functions/`). Nothing to set up.
5. Saving build credits: see the comment in `netlify.toml`.

### d. Quo texting and calls (optional)
1. Quo > Settings > API: create a key, set `QUO_API_KEY`. Set `QUO_DEFAULT_FROM` to the number texts should come from (e.g. `+15555555555`).
2. Quo > Settings > Integrations > Webhooks: add `https://YOUR-SITE/api/webhooks/quo` with message and call events; put its signing secret in `QUO_WEBHOOK_SECRET`.
3. In the CRM, **Settings > Texting** picks each person's Quo number. CRM contacts are copied into Quo automatically so names show when texting.

### e. Call summaries (optional)
Set `ANTHROPIC_API_KEY` (console.anthropic.com). Quo call transcripts get a short summary, "promised to send" items and next steps.

### f. Website leads (optional)
Send form submissions to `POST https://YOUR-SITE/api/intake` with header `x-intake-secret: <INTAKE_SECRET>`:
```json
{ "name": "Jane Doe", "email": "jane@example.com", "phone": "+15555550100", "message": "Looking for a quote", "createDeal": true }
```
Contacts are matched by email, then phone; blanks are filled and nothing is overwritten. Zapier, website form plugins and chat widgets can all post here.

After changing environment variables in Netlify, trigger a new deploy so they take effect.

---

## 3. Run it on your computer (developers)

```bash
cp .env.example .env      # DATABASE_URL to a local Postgres; AUTH_DISABLED=true skips sign-in
npm install
npm run db:migrate && npm run db:seed
npm run dev               # http://localhost:3000
npm run typecheck
```

Changing the database: edit `src/db/schema.ts`, run `npm run db:generate` to create a new file in `drizzle/`, then `npm run db:migrate`.

## Where things are
- `brand.config.ts`: company, colours, words, pipeline, goals, features
- `src/db/schema.ts`: tables · `drizzle/`: database setup files
- `src/app/`: pages and API routes · `src/components/`: UI · `src/lib/`: server logic
- `netlify/functions/`: scheduled background jobs
- `scripts/seed.ts`: first-time data (stages, groups, lead sources, first user)

## Backups
Every Sunday (09:00 UTC) all data is zipped (CSV + restorable JSON) into the "<app name> backups" folder of an admin's Google Drive; the newest 12 are kept. Admin > Backups has **Back up now** and the history. Needs the Google Drive API enabled in the Google Cloud project, and the admin to click **Reconnect Google** and allow Drive. Restore steps are in each zip's README.txt.

## Deploying
Netlify's own Git builds are off; deploys run from GitHub Actions (`.github/workflows/deploy-netlify.yml`) with this company's Netlify token, so anyone with access to the repository can deploy. Pushing to `main` does **not** deploy (each production deploy uses 15 Netlify credits). To deploy: GitHub > **Actions > Deploy to Netlify > Run workflow**, or push a tag starting with `deploy-`. One-time setup (repository owner): secrets `NETLIFY_AUTH_TOKEN` and `NETLIFY_SITE_ID`, then Netlify > **Build settings > Stop builds**; see the top of the workflow file.

**Database changes:** when a change adds a file in `drizzle/`, run **Actions > Migrate database > Run workflow** before deploying. Needs the secret `SUPABASE_DB_URL` (Supabase > **Connect > Session pooler** string, password filled in), added by the repository owner.

## Working on it with someone else
- **Invite a collaborator to this repository:** on GitHub, open the repository > **Settings > Collaborators > Add people**, and enter their GitHub username or email.
- **Give a company its own copy:** on GitHub use **Settings > Transfer ownership** (moves the repository to their account), or have them create an empty repository and push this code to it. Each company should have its own Supabase project and Netlify site.
