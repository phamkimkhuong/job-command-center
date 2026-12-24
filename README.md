<div align="center">

# IT Job Command Center (`Săn Việc IT`)

**An end-to-end automated IT job aggregation, ATS probing, AI CV-matching, and application tracking platform.**

[![English](https://img.shields.io/badge/lang-English-111827?style=flat-square)](./README.md)
[![Tiếng Việt](https://img.shields.io/badge/lang-Ti%E1%BA%BFng%20Vi%E1%BB%87t-059669?style=flat-square)](./README.vi.md)
![Next.js 16](https://img.shields.io/badge/Next.js-16.5-000000?style=flat-square&logo=nextdotjs)
![TypeScript](https://img.shields.io/badge/TypeScript-5.x-3178C6?style=flat-square&logo=typescript&logoColor=white)
![PostgreSQL](https://img.shields.io/badge/PostgreSQL-pg_pool-4169E1?style=flat-square&logo=postgresql&logoColor=white)
![Gemini AI](https://img.shields.io/badge/Google_Gemini-Multi--Model_Fallback-8E75B2?style=flat-square)
![Docker & Coolify](https://img.shields.io/badge/Deploy-Docker_%2B_Coolify-2496ED?style=flat-square&logo=docker&logoColor=white)

> Built to solve real job-search friction: **capturing openings directly from company career pages and public ATS APIs before (or alongside) job boards**, filtering out stale/senior noise automatically, deduplicating cross-posted roles, and scoring every JD against a candidate CV using Google Gemini AI.

</div>

---

## Table of Contents

- [Why This Project Exists](#why-this-project-exists)
- [System Architecture](#system-architecture)
- [Core Features](#core-features)
- [Engineering Cases & Real Problems Solved](#engineering-cases--real-problems-solved)
- [Tech Stack](#tech-stack)
- [API Endpoints](#api-endpoints)
- [Project Structure](#project-structure)
- [Local Development & Docker Deployment](#local-development--docker-deployment)

---

## Why This Project Exists

Traditional job boards create three practical bottlenecks for Junior/Fullstack developers:
1. **Delayed or missing listings**: Many tech companies publish openings on their own careers page or ATS (Greenhouse, Lever, Ashby, Workable, SmartRecruiters, Recruitee, Manatal) days before reposting on public job boards—or never repost at all.
2. **High noise-to-signal ratio**: Feeds are flooded with Senior/Lead/Manager listings, expired 1–2 month-old posts, wrong tech stacks, or cross-posted duplicates across 3–4 portals.
3. **Lack of closed-loop visibility**: Without knowing *which companies are actively tracked*, *how their site exposes jobs*, and *where each job was sighted*, automated scrapers degrade silently.

**IT Job Command Center** combines an **n8n automation backbone** with a **Next.js 16 + PostgreSQL + Gemini AI Command Center** to close that loop: discover companies → classify how each company publishes jobs → poll batches reliably via Round-Robin → deduplicate multi-platform sightings → pre-filter with deterministic rules → score & summarize with Gemini AI → alert via Telegram and manage applications in one dashboard.

---

## System Architecture

This repository (`job-command-center`) houses the **Next.js 16 Web Dashboard, Extraction/Probing Engine, Round-Robin Poller API, and AI Copilot**, working in tandem with PostgreSQL and scheduled **n8n workflows** deployed on Coolify VPS.

```mermaid
flowchart TB
    subgraph Automation["n8n Scheduled Automation Layer (Coolify VPS)"]
        WF01["WF01: Company Discovery (Brave Search 20-Wave Sweep)"]
        WF03["WF03: Domestic Boards (VietnamWorks API + Brave Past-Day/Month)"]
        WF05["WF05: Community Feeds (GitHub awesome-jobs + HN Who Is Hiring)"]
        RR_CRON["n8n Cron Trigger (POST /api/poll via x-cron-secret)"]
        WF04["WF04: Batch AI Scorer + Telegram Job Alerts"]
        ERR["Central Error Workflow -> Telegram Failure Alert"]
    end

    subgraph App["Next.js 16 Command Center (This Repository)"]
        AUTH["src/proxy.ts (HMAC-SHA256 Cookie Auth + Cron Bypass)"]
        UI["App Router UI (Overview, Companies & Live Probe, Jobs, Platforms)"]
        PROBE["Probe Engine (src/lib/probe.ts: ATS APIs, JSON-LD, Sitemap, HTML)"]
        FILTER["Deterministic Pre-Filter (src/lib/job-filters.ts)"]
        AI["Gemini Fallback Engine (src/lib/gemini.ts)"]
    end

    subgraph Data["Persistence & External Services"]
        PG["PostgreSQL (companies, platforms, jobs, job_sightings, crawl_runs)"]
        GEMINI["Google Gemini API (6-Model Flash/Lite Cascade)"]
        TG["Telegram Bot Alerts"]
    end

    WF01 --> PG
    WF03 --> PG
    WF05 --> PG
    RR_CRON --> AUTH --> PROBE
    UI --> AUTH --> PROBE
    PROBE --> FILTER --> PG
    WF04 --> PG
    WF04 --> GEMINI
    WF04 --> TG
    UI --> AI --> GEMINI
    WF01 -. on error .-> ERR
    WF03 -. on error .-> ERR
    WF04 -. on error .-> ERR
    WF05 -. on error .-> ERR
    RR_CRON -. on error .-> ERR
```

---

## Core Features

### 1. Live Company Probe (`Companies` Page & `/api/companies/probe`)
Paste any company careers URL or ATS board URL and inspect how the company hires in real time before saving:
- Auto-detects **ATS public APIs** (**Greenhouse** US/EU, **Lever** US/EU, **Ashby**, **Workable**, **SmartRecruiters**, **Recruitee**) and recognizes **Manatal** (`careers-page.com` / `apply.manatal.com`), **Workday**, **Personio**, and **Base E-Hiring**.
- Falls back cleanly on custom 1st-party websites: parses `robots.txt` (`Crawl-delay`, `Disallow`/`Allow`), scans for **embedded ATS iframes**, extracts **Schema.org `JobPosting` JSON-LD**, traverses `sitemap.xml` / `sitemap_index.xml` prioritizing recruitment sitemaps, and extracts child career links with Cheerio.
- Flags which openings are **already tracked in PostgreSQL** (`already_in_db`) vs. **brand new**, and lets you switch from **Preview** to **Save & Track** with one click.

### 2. Scheduled & On-Demand Round-Robin Batch Poller (`POST /api/poll`)
- Instead of hitting hundreds of sites simultaneously, selects the stalest `crawl_enabled = TRUE` companies (`ORDER BY last_crawled_at ASC NULLS FIRST`) in configurable batches (`1–50` per run).
- Records per-run audit telemetry (`companies_checked`, `companies_changed`, `companies_failed`, `jobs_found`, `new_jobs`, per-company JSON breakdown) in `crawl_runs`.
- Triggerable both from the **Platforms UI** and automatically from **n8n Cron** via constant-time `CRON_SECRET` header authentication.

### 3. Unified Job Board & Multi-Sighting Attribution (`Jobs` Page & `/api/jobs`)
- Filters openings by freshness (`24h`, `3d`, `7d`, `21d`), location (`TP.HCM + Remote VN` / specific cities), AI match score, application stage (`new`, `saved`, `applied`, `interview`, `rejected`, `ignored`), platform, or **exclusive 1st-party company website jobs**.
- Displays every platform sighting badge (`job_sightings`) so you can see whether a job was found exclusively on the company website or also reposted on job boards.

### 4. AI CV Match Analyzer & Grounded Database Copilot (`/api/ai/analyze`, `/api/ai/chat`)
- **JD Deep Analyzer**: Evaluates any stored job (or ad-hoc JD) against the target candidate profile (`Phạm Kim Khương — Junior/Fresher <= 2 yrs | React Native, React, Next.js, NestJS, TypeScript | HCM & Remote`), returning a `1–10` score, verdict, matched skills, risks/gaps, CV tailoring tips, and 3 interview prep topics.
- **Database Copilot**: Answers natural-language recruiting questions strictly grounded in live PostgreSQL `v_company_overview`, platform counts, and top job rows to prevent fabricated links or numbers.

---

## Engineering Cases & Real Problems Solved

Key real-world bugs and architectural constraints encountered during production operation—and how each was resolved in code:

| Challenge / Failure Mode | Root Cause Found | Implemented Solution |
| --- | --- | --- |
| **Cloudflare WAF & Turnstile false positives / blocks** | Direct scraping on domestic portals hit Cloudflare Managed Challenges (`403/503`), while some normal company pages embedded Turnstile only inside candidate application forms (`HTTP 200`). | Implemented `detectAntiBotHtml()` in [`src/lib/probe.ts`](./src/lib/probe.ts) to bail out safely on challenge interstitials while allowing `HTTP 200` job pages >700 chars with form-only Turnstile widgets. Kept Cloudflare-protected job boards indirect via n8n Brave Search workflows (`WF03`). |
| **Cross-platform duplicate job alerts** | The same role is often listed on both a company website/ATS and regional job boards under slightly different URLs. | Generated SHA-256 `dedupe_key` + normalized `cross_source_key` (`company::title`) matched within a 45-day window inside [`saveProbeResultToDb()`](./src/lib/persistence.ts), updating a single canonical `jobs` row and recording each channel in `job_sightings`. |
| **Multi-tenant ATS host unique-key collisions (`idx_companies_domain`)** | Probing multiple companies hosted on shared domains (e.g., `careers-page.com/<company>` or `apply.manatal.com/<company>`) failed `UNIQUE (website_domain)` in batch polling. | Added Manatal / `careers-page.com` slug extraction in [`detectAtsFromUrl()`](./src/lib/probe.ts) and added a pre-insert collision check (`LOWER(website_domain) = LOWER($1) AND slug <> $2`) in [`src/lib/persistence.ts`](./src/lib/persistence.ts). |
| **Legacy `ats_*` platform rows splitting analytics counts** | Earlier probes wrote `ats_lever` / `ats_greenhouse` alongside canonical codes `lever` / `greenhouse`, splitting platform counts on the UI. | Consolidated both formats dynamically in SQL via `fetchConsolidatedPlatforms()` in [`src/lib/platform-queries.ts`](./src/lib/platform-queries.ts). |
| **Dead ATS endpoints slowing down batch runs** | Decommissioned `404` or forbidden `403` company boards kept being retried indefinitely in Round-Robin batches. | Added adaptive circuit-breaking in [`POST /api/poll`](./src/app/api/poll/route.ts): disables `crawl_enabled` after **2 strikes** on terminal `HTTP 403/404/410` errors and **5 strikes** on transient network failures. |
| **Free-tier Gemini `429`/`503` rate-limit interruptions** | Single-model LLM endpoints fail frequently under free-tier `RPM`/`RPD` spikes or batch scoring. | Combined zero-token pre-filtering ([`classifyJobRelevance()`](./src/lib/job-filters.ts)) with a 6-model fallback chain (`2.5-flash-lite` → `3.5-flash-lite` → `3.5-flash` → `3.6-flash` → `3.8-flash` → `3-flash-preview`) and strict JSON `responseSchema` in [`src/lib/gemini.ts`](./src/lib/gemini.ts). |
| **SSRF risks on user-submitted career URLs & redirects** | Live Probe accepts arbitrary external URLs and follows HTTP redirects, creating risk of probing loopback/private Docker network hosts. | Built [`normalizeExternalUrl()`](./src/lib/url-safety.ts) and post-redirect `finalUrl` checks inside [`fetchTextSafe()`](./src/lib/probe.ts) blocking `localhost`, RFC1918 (`10.x`, `172.16-31.x`, `192.168.x`), `169.254.x.x`, IPv6 ULA/link-local, and embedded credentials. |
| **React 19 / Next.js 16 StrictMode `AbortError` noise & `pg` `AggregateError`** | `AbortController.abort()` on unmount threw noisy dev warnings in Next.js 16 StrictMode; dual-stack Postgres connection failures (`::1` + `127.0.0.1`) surfaced blank `Error.message` strings; pool singletons cached stale `.env.local` credentials. | Replaced effect aborts with a clean cancellation boolean in [`useQueryFetch.ts`](./src/hooks/useQueryFetch.ts), flattened `AggregateError` SQL diagnostics in [`src/lib/db.ts`](./src/lib/db.ts), and keyed the global `Pool` instance by `connectionString + ssl`. |
| **Dual human + cron authentication & public showcase isolation** | Portfolio demos need public read access for recruiters without exposing Postgres writes, scraping triggers, or Gemini API quota to anonymous internet bots. | Built `getRequestAccessState()` + `authorizeMutationRequest()` in [`src/lib/auth.ts`](./src/lib/auth.ts) and [`src/proxy.ts`](./src/proxy.ts) supporting `PUBLIC_READ_ONLY=true` showcase mode: public `GET` reads require zero login while all `POST`/`PATCH` mutations & AI endpoints fail closed (`401`) unless authenticated with an HMAC-SHA256 `jcc_session` cookie (or `x-cron-secret` on `/api/poll`). |

---

## Tech Stack

| Layer | Technologies Used |
| --- | --- |
| **Frontend & App Framework** | Next.js `16.5.1` (App Router, `standalone` output), React `19.3.1`, TypeScript `5.x`, Tailwind CSS `4.3.3` (`@tailwindcss/turbopack`), Lucide React |
| **HTML & Structured Data Parsing** | Cheerio `1.2.0`, JSON-LD (`Schema.org/JobPosting`), XML Sitemap traversal, `robots.txt` directive parser |
| **Database** | PostgreSQL via `pg` `8.23.1` (transactions, pooled queries, SQL views `v_company_overview` & `v_jobs_enriched`) |
| **AI & Prompting** | Google Gemini REST API (`generateContent`, JSON `responseSchema`, automatic multi-model failover) |
| **Orchestration & External Feeds** | Companion n8n workflows (`WF01`–`WF05` + Round-Robin cron + Error handler), Brave Search API, ATS Public JSON APIs, VietnamWorks API, GitHub Issues API, HN Algolia API, Telegram Bot API |
| **Security & DevOps** | Web Crypto HMAC-SHA256 auth, SSRF guard, Multi-stage `node:20-alpine` Docker image, Docker `HEALTHCHECK`, Coolify PaaS (push-to-deploy) |

---

## API Endpoints

| Method & Route | Auth | Purpose |
| --- | --- | --- |
| `GET /api/health` | Public | Liveness (`?liveness=1`) and readiness check (PostgreSQL connection, V3 schema verification, auth/public-read-only flags). |
| `POST /api/auth/login` & `logout` | Public | Verifies `ADMIN_PASSWORD` with constant-time check and issues/clears `jcc_session` HTTP-only HMAC cookie. |
| `GET /api/auth/session` | Public | Reports effective `authEnabled`, `publicReadOnly`, `authenticated`, and `canMutate` UI capabilities. |
| `GET /api/overview` | Session | Returns `v_company_overview`, job freshness buckets (`0-3d`, `4-7d`, `8-21d`, `>21d`), consolidated platforms, recent crawl/discovery runs, and top jobs. |
| `GET` / `POST /api/companies` | Session | Lists/filters tracked companies with 21-day open job counts, or manually registers a company URL. |
| `PATCH /api/companies/[id]` | Session | Toggles `crawl_enabled`, edits channel/URL/interval, or resets consecutive failure counters. |
| `POST /api/companies/probe` | Session | Runs live extraction (`preview` or transactional `save` mode) honoring `robots.txt` and annotating DB duplicates. |
| `GET /api/jobs` | Session | Queries `v_jobs_enriched` by freshness, city, AI score, application status, platform, exclusive company-web flag, and search text. |
| `PATCH /api/jobs/[id]` | Session | Updates candidate application pipeline status or AI score/summary. |
| `GET` / `PATCH /api/platforms` | Session | Lists consolidated domestic/international recruitment platforms & live sighting counts; toggles tracking status. |
| `POST /api/poll` | Session or `CRON_SECRET` | Executes a Round-Robin batch crawl across due companies (`batchSize` 1–50), updates company state, and logs telemetry to `crawl_runs`. |
| `POST /api/ai/analyze` | Session | Generates structured Gemini AI CV match scoring, skill gaps, CV tailoring tips, and interview prep for a JD. |
| `POST /api/ai/chat` | Session | Answers database-grounded recruiting questions using live PostgreSQL overview + top job context. |

---

## Project Structure

```text
job-command-center/
├── Dockerfile                     # Multi-stage Node 20 Alpine standalone build + healthcheck
├── .env.example                   # Environment template (DB, Auth, Cron, Gemini, n8n)
├── next.config.ts                 # Standalone output + Tailwind CSS v4 Turbopack config
└── src/
    ├── proxy.ts                   # Next.js 16 route guard (session cookie + CRON_SECRET bypass)
    ├── hooks/
    │   └── useQueryFetch.ts       # StrictMode-safe async fetch hook with stale-response cancellation
    ├── lib/
    │   ├── auth.ts                # HMAC-SHA256 stateless token & timingSafeStringEqual helpers
    │   ├── db.ts                  # Dynamic-reloading pg Pool, transactions, AggregateError formatting
    │   ├── gemini.ts              # 6-model Gemini fallback engine (JD analyzer + DB Copilot)
    │   ├── job-filters.ts         # Deterministic seniority/stack/location/freshness rules & keys
    │   ├── labels.ts              # Vietnamese UI formatting & application status labels
    │   ├── persistence.ts         # Transactional company/job/sighting upserts + domain collision guard
    │   ├── platform-queries.ts    # SQL consolidation for canonical + legacy ats_* platforms
    │   ├── probe.ts               # Multi-channel ATS/JSON-LD/Sitemap/HTML scraper & anti-bot guard
    │   ├── types.ts               # Shared domain TypeScript interfaces
    │   └── url-safety.ts          # SSRF protection, tracking-param stripping, ATS URL builders
    ├── app/
    │   ├── page.tsx               # Overview dashboard
    │   ├── companies/page.tsx     # Company directory + Live Company Probe
    │   ├── jobs/page.tsx          # Filterable jobs board + AI analyzer modal
    │   ├── platforms/page.tsx     # Domestic/global platform coverage + Round-Robin runner
    │   ├── login/page.tsx         # Admin authentication screen
    │   └── api/...                # Route handlers documented above
    └── components/
        ├── AppShell.tsx           # Shared navigation & session controls
        ├── AuthSessionProvider.tsx# Client session/read-only state context
        ├── OverviewClient.tsx     # KPI cards, platform split, runs feed, AI Copilot chat
        ├── CompaniesClient.tsx    # Live probe workbench & company crawl manager
        ├── JobsClient.tsx         # Multi-filter job list, pipeline selector, Gemini JD breakdown
        ├── PlatformsClient.tsx    # Batch Round-Robin runner & platform tracking toggles
        └── StatusBadges.tsx       # Channel, freshness, AI score, and relative timestamp pills
```

---

## Local Development & Docker Deployment

### Prerequisites
- Node.js `20+`
- A running PostgreSQL instance initialized with the Command Center schema (`companies`, `platforms`, `jobs`, `job_sightings`, `crawl_runs`, `discovery_runs`, `v_company_overview`, `v_jobs_enriched`)
- Optional: Google AI Studio `GEMINI_API_KEY` for AI JD analysis and Copilot features

### 1. Local Setup

```bash
git clone https://github.com/phamkimkhuong/job-command-center.git
cd job-command-center
npm install
cp .env.example .env.local
```

Configure `.env.local` (leave `ADMIN_PASSWORD` blank during local dev if you want to skip the login gate):

```env
DATABASE_URL=postgresql://YOUR_DB_USER:YOUR_DB_PASSWORD@localhost:5432/job_aggregator
PGSSL=false
ADMIN_PASSWORD=your-strong-admin-password
PUBLIC_READ_ONLY=false
AUTH_SECRET=your-32-char-random-secret
CRON_SECRET=your-cron-secret-for-n8n
GEMINI_API_KEY=your-google-ai-studio-key
```

Run checks and start the development server:

```bash
npx tsc --noEmit
npm run lint
npm run dev
```

Open [http://localhost:3000](http://localhost:3000) (or verify health via `GET /api/health`).

### 2. Production Docker / Coolify Deployment

The included [`Dockerfile`](./Dockerfile) builds a minimal Next.js standalone runtime (`node:20-alpine`, non-root `nextjs` user, port `3000`) with a built-in container `HEALTHCHECK` against `/api/health?liveness=1`.

To trigger automated Round-Robin batches from **n8n** (or any cron runner):
```bash
curl -X POST https://your-deployment-domain/api/poll \
  -H "Content-Type: application/json" \
  -H "x-cron-secret: YOUR_CRON_SECRET" \
  -d '{"batchSize": 25, "channelFilter": "all"}'
```

---

<div align="center">

Built by **Phạm Kim Khương** · [GitHub Profile](https://github.com/phamkimkhuong)

</div>
