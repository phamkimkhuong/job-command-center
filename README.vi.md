<div align="center">

# IT Job Command Center (`Săn Việc IT`)

**Hệ thống tự động thu thập việc làm IT đa kênh, kiểm tra trang tuyển dụng doanh nghiệp, chấm điểm độ hợp CV bằng Gemini AI và theo dõi tiến độ ứng tuyển.**

[![English](https://img.shields.io/badge/lang-English-111827?style=flat-square)](./README.md)
[![Tiếng Việt](https://img.shields.io/badge/lang-Ti%E1%BA%BFng%20Vi%E1%BB%87t-059669?style=flat-square)](./README.vi.md)
![Next.js 16](https://img.shields.io/badge/Next.js-16.5-000000?style=flat-square&logo=nextdotjs)
![TypeScript](https://img.shields.io/badge/TypeScript-5.x-3178C6?style=flat-square&logo=typescript&logoColor=white)
![PostgreSQL](https://img.shields.io/badge/PostgreSQL-pg_pool-4169E1?style=flat-square&logo=postgresql&logoColor=white)
![Gemini AI](https://img.shields.io/badge/Google_Gemini-Multi--Model_Fallback-8E75B2?style=flat-square)
![Docker & Coolify](https://img.shields.io/badge/Deploy-Docker_%2B_Coolify-2496ED?style=flat-square&logo=docker&logoColor=white)

> Được xây dựng để giải quyết bài toán thực tế khi tìm việc: **lấy tin trực tiếp từ website tuyển dụng doanh nghiệp & API của các cổng ATS trước (hoặc song song với) các sàn việc làm**, tự lọc tin cũ/vượt cấp bậc, khử trùng tin đăng chéo nhiều sàn và chấm điểm mức độ khớp CV bằng Google Gemini AI.

</div>

---

## Mục lục

- [Bài toán thực tế & Giá trị hệ thống](#bài-toán-thực-tế--giá-trị-hệ-thống)
- [Kiến trúc tổng thể](#kiến-trúc-tổng-thể)
- [Tính năng nổi bật](#tính-năng-nổi-bật)
- [Các Case kỹ thuật thực tế đã giải quyết](#các-case-kỹ-thuật-thực-tế-đã-giải-quyết)
- [Công nghệ sử dụng](#công-nghệ-sử-dụng)
- [Danh sách API Endpoints](#danh-sách-api-endpoints)
- [Cấu trúc thư mục](#cấu-trúc-thư-mục)
- [Hướng dẫn chạy Local & Deploy Docker/Coolify](#hướng-dẫn-chạy-local--deploy-dockercoolify)

---

## Bài toán thực tế & Giá trị hệ thống

Khi tìm việc lập trình viên Junior / Fullstack, các sàn tuyển dụng truyền thống thường gặp 3 vấn đề lớn:
1. **Tin trễ hoặc thiếu nguồn gốc**: Nhiều công ty công nghệ đăng vị trí mới trên website riêng (`/careers`, `/tuyen-dung`) hoặc cổng ATS (Greenhouse, Lever, Ashby, Workable, SmartRecruiters, Recruitee, Manatal) sớm hơn vài ngày so với sàn việc làm — hoặc không đăng lên sàn.
2. **Nhiễu tin quá lớn**: Quá nhiều tin Senior/Lead/Manager, tin cũ từ 1–2 tháng trước vẫn còn hiển thị, lệch tech stack, hoặc cùng 1 công việc bị đăng lặp lại ở 3–4 nơi.
3. **Không kiểm soát được độ phủ thật sự**: Các script cào tin rời rạc rất khó biết đang theo dõi bao nhiêu công ty, trang web nào đọc được/đang lỗi, và tin tuyển dụng xuất hiện trên những kênh nào.

**IT Job Command Center** kết hợp **chuỗi workflow tự động hóa n8n** với **Dashboard Next.js 16 + PostgreSQL + Gemini AI** để khép kín toàn bộ quy trình: tìm công ty mới → tự phân loại cách lấy tin của từng công ty → quét xoay vòng Round-Robin theo lô → khử trùng đa nguồn & ghi nhận dấu vết trên từng sàn → lọc rule miễn phí → AI phân tích khớp CV → báo Telegram và quản lý tiến độ nộp hồ sơ.

---

## Kiến trúc tổng thể

Repository này (`job-command-center`) chứa **Next.js 16 Dashboard, Engine kiểm tra & bóc tách tuyển dụng (Probe Engine), API quét xoay vòng Round-Robin và Trợ lý AI Copilot**, hoạt động đồng bộ cùng PostgreSQL và các **workflow n8n** tự động chạy trên Coolify VPS.

```mermaid
flowchart TB
    subgraph Automation["Lớp tự động hóa n8n (Coolify VPS)"]
        WF01["WF01: Tìm kiếm công ty mới (Brave Search 20 đợt xoay vòng)"]
        WF03["WF03: Săn tin sàn VN (VietnamWorks API + Brave Search theo ngày/tháng)"]
        WF05["WF05: Nguồn cộng đồng (GitHub awesome-jobs + HN Who Is Hiring)"]
        RR_CRON["n8n Lịch quét xoay vòng (POST /api/poll kèm x-cron-secret)"]
        WF04["WF04: AI chấm điểm theo lô + Bắn thông báo Telegram"]
        ERR["Workflow xử lý lỗi tập trung -> Cảnh báo Telegram"]
    end

    subgraph App["Next.js 16 Command Center (Repository này)"]
        AUTH["src/proxy.ts (Xác thực Cookie HMAC-SHA256 + Cron Secret)"]
        UI["Giao diện App Router (Tổng quan, Công ty & Live Probe, Việc làm, Nguồn tin)"]
        PROBE["Probe Engine (src/lib/probe.ts: ATS APIs, JSON-LD, Sitemap, HTML)"]
        FILTER["Bộ lọc rule xác định (src/lib/job-filters.ts)"]
        AI["Gemini Fallback Engine (src/lib/gemini.ts)"]
    end

    subgraph Data["Lưu trữ & Dịch vụ ngoài"]
        PG["PostgreSQL (companies, platforms, jobs, job_sightings, crawl_runs)"]
        GEMINI["Google Gemini API (Xoay tua 6 model Flash/Lite)"]
        TG["Telegram Bot Cảnh báo"]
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
    WF01 -. khi lỗi .-> ERR
    WF03 -. khi lỗi .-> ERR
    WF04 -. khi lỗi .-> ERR
    WF05 -. khi lỗi .-> ERR
    RR_CRON -. khi lỗi .-> ERR
```

---

## Tính năng nổi bật

### 1. Kiểm tra nhanh trang tuyển dụng — Live Company Probe (`/companies` & `/api/companies/probe`)
Dán bất kỳ đường dẫn trang tuyển dụng công ty hoặc link cổng ATS để kiểm tra trực tiếp trước khi lưu theo dõi:
- Tự nhận diện **6 cổng ATS mở JSON API công khai** (**Greenhouse** US/EU, **Lever** US/EU, **Ashby**, **Workable**, **SmartRecruiters**, **Recruitee**) và nhận diện **Manatal** (`careers-page.com` / `apply.manatal.com`), **Workday**, **Personio**, **Base E-Hiring**.
- Với website công ty tự host: tự đọc `robots.txt` (tôn trọng `Crawl-delay`, `Disallow`/`Allow`), tìm **ATS nhúng iframe**, bóc **Schema.org `JobPosting` JSON-LD**, duyệt `sitemap.xml` / `sitemap_index.xml` ưu tiên sitemap tuyển dụng, và trích xuất liên kết việc làm bằng Cheerio.
- Đối chiếu trực tiếp với PostgreSQL để gắn nhãn việc đã có (`already_in_db`) hay tin mới hoàn toàn, hỗ trợ chế độ **Xem thử (Preview)** hoặc **Lưu & Theo dõi**.

### 2. Quét xoay vòng Round-Robin theo lịch & thủ công (`POST /api/poll`)
- Thay vì cào đồng loạt hàng trăm trang gây quá tải hoặc timeout, hệ thống chọn các công ty đang bật theo dõi lâu chưa kiểm tra nhất (`ORDER BY last_crawled_at ASC NULLS FIRST`) theo từng lô (`1–50` công ty/lượt).
- Ghi nhận đầy đủ nhật ký từng lượt vào `crawl_runs` (`companies_checked`, `companies_changed`, `companies_failed`, `jobs_found`, `new_jobs`, chi tiết từng công ty).
- Kích hoạt được cả từ giao diện web lẫn tự động theo lịch từ **n8n Cron** qua header `x-cron-secret`.

### 3. Bảng việc làm tổng hợp & Dấu vết đa sàn (`/jobs` & `/api/jobs`)
- Bộ lọc linh hoạt theo độ mới (`24h`, `3 ngày`, `7 ngày`, `21 ngày`), khu vực (`TP.HCM + Remote VN` hoặc theo thành phố), điểm AI, trạng thái ứng tuyển (`Mới`, `Đã lưu`, `Đã nộp`, `Phỏng vấn`, `Không đạt`, `Bỏ qua`), nền tảng, hoặc **tin độc quyền chỉ có trên website công ty**.
- Hiển thị đầy đủ các badge `job_sightings` cho biết tin đó xuất hiện ở website gốc hay đồng thời trên sàn việc làm nào.

### 4. Phân tích JD theo CV & Trợ lý AI Copilot gắn dữ liệu thật (`/api/ai/analyze`, `/api/ai/chat`)
- **Phân tích JD chuyên sâu**: Chấm điểm `1–10` theo hồ sơ mục tiêu (`Phạm Kim Khương — Junior/Fresher <= 2 năm | React Native, React, Next.js, NestJS, TypeScript | TP.HCM & Remote`), chỉ ra kỹ năng đã khớp, lỗ hổng/rủi ro, gợi ý chỉnh CV và 3 chủ đề ôn phỏng vấn.
- **Trợ lý AI Copilot**: Hỏi đáp trực tiếp dựa trên snapshot dữ liệu PostgreSQL thật (`v_company_overview`, số liệu sàn, top 25 việc làm mới nhất), hạn chế AI bịa số liệu hoặc đường dẫn giả.

---

## Các Case kỹ thuật thực tế đã giải quyết

Những bài toán thực tế phát sinh trong quá trình vận hành và cách xử lý trực tiếp trong mã nguồn:

| Bài toán / Sự cố thực tế | Nguyên nhân gốc | Giải pháp kỹ thuật đã triển khai |
| --- | --- | --- |
| **Tường chống bot Cloudflare & Turnstile gây chặn hoặc báo nhầm** | Một số sàn trong nước bật Cloudflare Challenge (`403/503`), trong khi một số trang tuyển dụng công ty `HTTP 200` chỉ nhúng widget Turnstile ở form nộp CV cuối trang. | Xây dựng `detectAntiBotHtml()` trong [`src/lib/probe.ts`](./src/lib/probe.ts): dừng ngay lập tức khi gặp trang xác minh bot thực sự, nhưng cho phép đọc các trang `HTTP 200` có nội dung tuyển dụng >700 ký tự. Các sàn có Cloudflare được giữ gián tiếp qua Brave Search trên `WF03`. |
| **Trùng lặp tin tuyển dụng giữa website công ty và sàn việc làm** | Cùng một vị trí được công ty đăng trên website gốc, ATS board và đăng chéo lên sàn tuyển dụng với URL khác nhau. | Tạo `dedupe_key` (SHA-256) kết hợp `cross_source_key` (`company::title`) khớp trong cửa sổ 45 ngày tại [`saveProbeResultToDb()`](./src/lib/persistence.ts) để gộp về 1 record `jobs` duy nhất và ghi từng nền tảng vào bảng `job_sightings`. |
| **Lỗi trùng domain `idx_companies_domain` trên cổng ATS đa công ty** | Các trang dùng chung host như `careers-page.com/<ten-cong-ty>` hoặc `apply.manatal.com/<ten-cong-ty>` gây lỗi `unique constraint "idx_companies_domain"` khi lưu hàng loạt. | Bổ sung bóc slug cho Manatal / `careers-page.com` ở [`detectAtsFromUrl()`](./src/lib/probe.ts) và kiểm tra va chạm domain theo slug (`LOWER(website_domain) = LOWER($1) AND slug <> $2`) trong [`src/lib/persistence.ts`](./src/lib/persistence.ts). |
| **Tách đôi số liệu nền tảng do tiền tố `ats_*` cũ** | Dữ liệu cũ từng lưu mã `ats_lever`, `ats_greenhouse` song song với `lever`, `greenhouse` khiến danh sách nền tảng bị nhân đôi. | Gộp truy vấn theo mã chuẩn ở tầng SQL bằng [`fetchConsolidatedPlatforms()`](./src/lib/platform-queries.ts). |
| **Nguồn ATS chết `404/403` làm chậm batch quét xoay vòng** | Các công ty đóng trang ATS (`404`) hoặc chặn truy cập (`403`) bị quét lại liên tục ở mỗi lượt Round-Robin. | Áp dụng cơ chế tự ngắt theo ngưỡng trong [`POST /api/poll`](./src/app/api/poll/route.ts): tự tắt `crawl_enabled` sau **2 lần lỗi** với mã chết `HTTP 403/404/410` và **5 lần lỗi** với lỗi mạng tạm thời. |
| **Gemini API bản miễn phí thường xuyên gặp `429` / `503`** | Gọi 1 model cố định dễ hết hạn mức `RPM`/`RPD` hoặc quá tải khi chấm theo lô. | Lọc bỏ tin Senior/lệch stack/tin cũ >21 ngày miễn phí trước bằng [`classifyJobRelevance()`](./src/lib/job-filters.ts), sau đó xoay tua tự động qua 6 model (`2.5-flash-lite` → `3.5-flash-lite` → `3.5-flash` → `3.6-flash` → `3.8-flash` → `3-flash-preview`) kèm JSON `responseSchema` trong [`src/lib/gemini.ts`](./src/lib/gemini.ts). |
| **Rủi ro SSRF khi người dùng dán URL tự do hoặc bị redirect nội bộ** | Live Probe đọc URL bên ngoài và đi theo HTTP redirect, có nguy cơ bị lợi dụng truy cập IP nội bộ trong mạng Docker. | Kiểm tra hostname và cả `finalUrl` sau redirect trong [`normalizeExternalUrl()`](./src/lib/url-safety.ts) & [`fetchTextSafe()`](./src/lib/probe.ts) để chặn `localhost`, dải private IPv4 (`10.x`, `172.16-31.x`, `192.168.x`), `169.254.x.x` và IPv6 link-local. |
| **Cảnh báo `AbortError` trên React 19 / Next.js 16 StrictMode & lỗi `AggregateError` từ `pg`** | `AbortController.abort()` trong cleanup gây `unhandledRejection` ở chế độ dev; lỗi kết nối dual-stack (`::1` và `127.0.0.1`) trả `AggregateError` rỗng message; singleton Pool giữ lại mật khẩu cũ khi sửa `.env.local`. | Chuyển sang cờ `cancelled` trong [`useQueryFetch.ts`](./src/hooks/useQueryFetch.ts), bóc tách chi tiết `AggregateError` + mã lỗi SQL (`28P01`, `ENOTFOUND`, `ECONNREFUSED`, `3D000`, `42P01`) và tạo khóa `Pool` động theo `DATABASE_URL + PGSSL` trong [`src/lib/db.ts`](./src/lib/db.ts). |
| **Mở xem công khai cho nhà tuyển dụng nhưng vẫn chống spam API & ghi DB** | Cần public dashboard làm portfolio showcase nhưng không được để khách lạ hay bot bấm quét công ty, sửa trạng thái CV hay đốt sạch quota Gemini miễn phí. | Triển khai `getRequestAccessState()` + `authorizeMutationRequest()` trong [`src/lib/auth.ts`](./src/lib/auth.ts) và [`src/proxy.ts`](./src/proxy.ts) hỗ trợ `PUBLIC_READ_ONLY=true`: mở `GET` đọc dữ liệu công khai, khóa `401` toàn bộ API ghi (`POST`/`PATCH`) và endpoint AI nếu chưa có cookie HMAC-SHA256 hợp lệ (hoặc `x-cron-secret` từ n8n trên `/api/poll`). |

---

## Công nghệ sử dụng

| Tầng hệ thống | Công nghệ & Thư viện |
| --- | --- |
| **Frontend & Fullstack** | Next.js `16.5.1` (App Router, `standalone`), React `19.3.1`, TypeScript `5.x`, Tailwind CSS `4.3.3` (`@tailwindcss/turbopack`), Lucide React |
| **Bóc tách dữ liệu Web** | Cheerio `1.2.0`, Schema.org `JobPosting` JSON-LD parser, XML Sitemap crawler, trình đọc `robots.txt` |
| **Cơ sở dữ liệu** | PostgreSQL với `pg` `8.23.1` (transaction, connection pool, views `v_company_overview` & `v_jobs_enriched`) |
| **AI & Tự động hóa** | Google Gemini REST API (`generateContent`, `responseSchema`), n8n workflows (`WF01`–`WF05`, Round-Robin Cron, Error Handler), Brave Search API, ATS Public APIs, Telegram Bot API |
| **Bảo mật & Hạ tầng** | Web Crypto HMAC-SHA256, SSRF Guard, Docker multi-stage `node:20-alpine`, `HEALTHCHECK`, Coolify PaaS (Deploy on push) |

---

## Danh sách API Endpoints

| Method & Route | Xác thực | Chức năng |
| --- | --- | --- |
| `GET /api/health` | Công khai | Kiểm tra container liveness (`?liveness=1`) và trạng thái PostgreSQL / schema V3 / cờ auth & public read-only. |
| `POST /api/auth/login` & `logout` | Công khai | Kiểm tra `ADMIN_PASSWORD` theo constant-time và cấp/xóa HTTP-only HMAC cookie `jcc_session`. |
| `GET /api/auth/session` | Công khai | Trả về trạng thái quyền hiện tại (`authEnabled`, `publicReadOnly`, `authenticated`, `canMutate`) cho UI. |
| `GET /api/overview` | Session | Trả về `v_company_overview`, thống kê độ mới tin (`0-3d`, `4-7d`, `8-21d`, `>21d`), danh sách nền tảng và lịch sử chạy gần nhất. |
| `GET` / `POST /api/companies` | Session | Lọc/tìm kiếm công ty đang theo dõi kèm số tin còn hạn 21 ngày, hoặc thêm công ty thủ công. |
| `PATCH /api/companies/[id]` | Session | Bật/tắt `crawl_enabled`, cập nhật URL/kênh hoặc reset bộ đếm lỗi. |
| `POST /api/companies/probe` | Session | Chạy kiểm tra thực tế một URL trang tuyển dụng (`preview` hoặc `save` vào PostgreSQL). |
| `GET /api/jobs` | Session | Truy vấn `v_jobs_enriched` theo độ mới, thành phố, điểm AI, trạng thái ứng tuyển, nền tảng và bộ lọc tin độc quyền web công ty. |
| `PATCH /api/jobs/[id]` | Session | Cập nhật trạng thái nộp hồ sơ (`application_status`) hoặc điểm AI của tin. |
| `GET` / `PATCH /api/platforms` | Session | Xem độ phủ nền tảng trong nước/quốc tế đã gộp mã chuẩn và bật/tắt theo dõi. |
| `POST /api/poll` | Session hoặc `CRON_SECRET` | Chạy 1 lượt quét xoay vòng Round-Robin (`batchSize` 1–50), cập nhật job mới và ghi log vào `crawl_runs`. |
| `POST /api/ai/analyze` | Session | Phân tích mức độ khớp CV với JD, chỉ ra điểm mạnh/yếu, mẹo sửa CV và câu hỏi ôn phỏng vấn. |
| `POST /api/ai/chat` | Session | Trợ lý AI đọc snapshot PostgreSQL thực tế để trả lời câu hỏi về thị trường/tin tuyển dụng hiện có. |

---

## Cấu trúc thư mục

```text
job-command-center/
├── Dockerfile                     # Docker multi-stage Node 20 Alpine (standalone + healthcheck)
├── .env.example                   # Biến môi trường mẫu (DB, Auth, Cron, Gemini, n8n)
├── next.config.ts                 # Cấu hình output: standalone + Tailwind CSS v4 Turbopack
└── src/
    ├── proxy.ts                   # Lớp bảo vệ route Next.js 16 (Session cookie + CRON_SECRET)
    ├── hooks/
    │   └── useQueryFetch.ts       # Hook fetch JSON an toàn với React 19 StrictMode
    ├── lib/
    │   ├── auth.ts                # Token HMAC-SHA256 không trạng thái & timingSafeStringEqual
    │   ├── db.ts                  # pg Pool tự làm mới theo env, transaction, phân tích AggregateError
    │   ├── gemini.ts              # Engine xoay tua 6 model Gemini + AI Copilot
    │   ├── job-filters.ts         # Rule lọc cấp bậc, stack, khu vực, độ mới & khóa khử trùng
    │   ├── labels.ts              # Bộ nhãn tiếng Việt thân thiện cho người dùng cuối
    │   ├── persistence.ts         # Transaction lưu công ty/job/sightings + chặn trùng domain
    │   ├── platform-queries.ts    # SQL gộp mã nền tảng chuẩn & mã ats_* cũ
    │   ├── probe.ts               # Bộ dò ATS/JSON-LD/Sitemap/HTML & phát hiện chống bot
    │   ├── types.ts               # Kiểu dữ liệu TypeScript dùng chung
    │   └── url-safety.ts          # Chống SSRF, xóa tham số tracking, tạo link ATS chuẩn
    ├── app/
    │   ├── page.tsx               # Trang Tổng quan
    │   ├── companies/page.tsx     # Trang Công ty & Kiểm tra nhanh
    │   ├── jobs/page.tsx          # Trang Việc làm & Phân tích CV
    │   ├── platforms/page.tsx     # Trang Nguồn tin & Quét xoay vòng
    │   ├── login/page.tsx         # Trang Đăng nhập
    │   └── api/...                # Các API Route Handlers
    └── components/
        ├── AppShell.tsx           # Thanh điều hướng & đăng xuất dùng chung
        ├── AuthSessionProvider.tsx# Context quản lý trạng thái đăng nhập / chế độ chỉ xem
        ├── OverviewClient.tsx     # KPI, độ phủ nền tảng, lịch sử quét & Chat AI Copilot
        ├── CompaniesClient.tsx    # Công cụ Live Probe & danh sách công ty
        ├── JobsClient.tsx         # Bảng việc làm, bộ lọc & popup AI phân tích JD
        ├── PlatformsClient.tsx    # Bảng chạy Round-Robin & quản lý sàn tuyển dụng
        └── StatusBadges.tsx       # Badge kênh thu thập, độ mới, điểm AI & thời gian tương đối
```

---

## Hướng dẫn chạy Local & Deploy Docker/Coolify

### Yêu cầu môi trường
- Node.js `20+`
- PostgreSQL đã khởi tạo đầy đủ các bảng và view (`companies`, `platforms`, `jobs`, `job_sightings`, `crawl_runs`, `discovery_runs`, `v_company_overview`, `v_jobs_enriched`)
- Google AI Studio `GEMINI_API_KEY` (tùy chọn, dùng cho tính năng phân tích JD & Trợ lý AI)

### 1. Chạy phát triển trên máy cá nhân

```bash
git clone https://github.com/phamkimkhuong/job-command-center.git
cd job-command-center
npm install
cp .env.example .env.local
```

Cấu hình `.env.local` (nếu bỏ trống `ADMIN_PASSWORD` khi chạy local sẽ bỏ qua màn hình đăng nhập):

```env
DATABASE_URL=postgresql://YOUR_DB_USER:YOUR_DB_PASSWORD@localhost:5432/job_aggregator
PGSSL=false
ADMIN_PASSWORD=your-strong-admin-password
PUBLIC_READ_ONLY=false
AUTH_SECRET=your-32-char-random-secret
CRON_SECRET=your-cron-secret-for-n8n
GEMINI_API_KEY=your-google-ai-studio-key
```

Kiểm tra tĩnh và khởi chạy:

```bash
npx tsc --noEmit
npm run lint
npm run dev
```

Mở [http://localhost:3000](http://localhost:3000) (hoặc kiểm tra tình trạng kết nối tại `GET /api/health`).

### 2. Triển khai Production bằng Docker / Coolify

File [`Dockerfile`](./Dockerfile) đóng gói bản chạy độc lập Next.js (`node:20-alpine`, user không đặc quyền `nextjs`, cổng `3000`) kèm `HEALTHCHECK` kiểm tra `/api/health?liveness=1`.

Để kích hoạt quét xoay vòng định kỳ từ **n8n** hoặc cron bên ngoài:
```bash
curl -X POST https://your-deployment-domain/api/poll \
  -H "Content-Type: application/json" \
  -H "x-cron-secret: YOUR_CRON_SECRET" \
  -d '{"batchSize": 25, "channelFilter": "all"}'
```

---

<div align="center">

Phát triển bởi **Phạm Kim Khương** · [Trang GitHub cá nhân](https://github.com/phamkimkhuong)

</div>
