-- ============================================================
-- IT JOB COMMAND CENTER - SAFE REVERSIBLE CLEANUP (Audit V4)
-- Runs non-destructive UPDATEs only (zero DELETEs).
-- Safe to re-run multiple times (idempotent).
-- ============================================================

BEGIN;

-- 1. Tắt theo dõi các sàn việc làm bị WF01 cũ nhét nhầm vào bảng companies
UPDATE companies
SET
  crawl_enabled = FALSE,
  recruitment_channel = 'board_only',
  profile_status = 'manual',
  last_error = 'Audit V4: sàn/aggregator việc làm, không phải website công ty gốc',
  updated_at = NOW()
WHERE LOWER(COALESCE(website_domain, '')) ~ '(^|\.)(itfinder\.vn|hatonet\.vn|jooble\.org|vlance\.vn|totaljobs\.com|careerbox\.vn|careerbuilder\.vn|vietnamworks\.com|topdev\.vn|topcv\.vn|itviec\.com|itviec\.vn|glints\.com)$'
   OR LOWER(COALESCE(website_domain, '')) ~ '(^|\.)(glassdoor|indeed)\.'
   OR LOWER(COALESCE(careers_url, '')) ~ 'https?://[^/]*(itfinder\.vn|hatonet\.vn|glassdoor\.|indeed\.|jooble\.org|vlance\.vn|totaljobs\.com|careerbox\.vn|careerbuilder\.vn)';

-- 2. Tắt theo dõi domain giáo dục / nhà nước / cửa hàng phi IT
UPDATE companies
SET
  crawl_enabled = FALSE,
  profile_status = 'manual',
  last_error = 'Audit V4: domain edu/gov hoặc ngoài nhóm công ty IT mục tiêu',
  updated_at = NOW()
WHERE LOWER(COALESCE(website_domain, '')) ~ '\.(edu|gov|ac)(\.[a-z]{2})?$'
   OR LOWER(COALESCE(website_domain, '')) IN ('bancaythongnoel.com.vn', 'n2clinic.vn', 'vinaconex.com.vn', 'doji.vn', 'tuyendung.doji.vn', 'tuyendung.mia.vn');

-- 3. Nâng cấp các board Breezy.hr (36 cty) và Teamtailor (11 cty) sang ats_api để Round-Robin kéo feed trực tiếp
UPDATE companies
SET
  ats_provider = 'breezy',
  ats_account_slug = SPLIT_PART(REGEXP_REPLACE(LOWER(careers_url), '^https?://(?:www\.)?', ''), '.', 1),
  recruitment_channel = 'ats_api',
  crawl_enabled = TRUE,
  consecutive_failures = 0,
  last_error = NULL,
  updated_at = NOW()
WHERE careers_url ~* '^https?://[a-z0-9-]+\.breezy\.hr';

UPDATE companies
SET
  ats_provider = 'teamtailor',
  ats_account_slug = SPLIT_PART(REGEXP_REPLACE(LOWER(careers_url), '^https?://(?:www\.)?', ''), '.', 1),
  recruitment_channel = 'ats_api',
  crawl_enabled = TRUE,
  consecutive_failures = 0,
  last_error = NULL,
  updated_at = NOW()
WHERE careers_url ~* '^https?://[a-z0-9-]+\.teamtailor\.com';

-- 4. Hạ các trang html_ssr rỗng ("Chưa tìm thấy danh sách job con") sang crawl4ai và tạm tắt
--    để Round-Robin không đốt thời gian quét vô ích ~104 trang rỗng mỗi 30 phút
UPDATE companies
SET
  recruitment_channel = 'crawl4ai',
  crawl_enabled = FALSE,
  profile_notes = COALESCE(profile_notes, '{}'::jsonb) || jsonb_build_object('probe_outcome', 'empty_parser', 'raw_jobs_seen', 0),
  updated_at = NOW()
WHERE recruitment_channel = 'html_ssr'
  AND open_jobs_count = 0
  AND profile_notes::text LIKE '%Chưa tìm thấy danh sách job con%';

-- 5. Tắt các ATS slug lỗi có khoảng trắng hoặc ký tự '&'
UPDATE companies
SET
  crawl_enabled = FALSE,
  profile_status = 'failed',
  last_error = 'Audit V4: ATS slug không hợp lệ (chứa khoảng trắng hoặc ký tự &)',
  updated_at = NOW()
WHERE ats_account_slug ~ '[\s&]'
   OR careers_url ~ 'jobs\.(lever\.co|ashbyhq\.com)/[^/]*(\s|&|%20)';

-- 6. Sửa tên công ty bị nhận diện nhầm do og:site_name lỗi & sửa URL danh sách VNPT
UPDATE companies
SET name = 'VNPAY', updated_at = NOW()
WHERE LOWER(COALESCE(website_domain, '')) = 'tuyendung.vnpay.vn' AND name = 'Laravel';

UPDATE companies
SET name = 'CyberLogitec Vietnam', updated_at = NOW()
WHERE LOWER(COALESCE(website_domain, '')) = 'cyberlogitec.com.vn' AND name ~* '^PHP_';

UPDATE companies
SET name = 'NashTech Vietnam', updated_at = NOW()
WHERE LOWER(COALESCE(website_domain, '')) = 'careers.nashtechglobal.com' AND LOWER(name) = 'careers';

UPDATE companies
SET
  name = 'VNPT',
  careers_url = 'https://tuyendung.vnpt.vn/viec-lam/tp-ho-chi-minh-l2.html',
  recruitment_channel = 'html_ssr',
  crawl_enabled = TRUE,
  last_crawled_at = NULL,
  updated_at = NOW()
WHERE LOWER(COALESCE(website_domain, '')) = 'tuyendung.vnpt.vn';

-- 7. Ẩn mềm (is_active = FALSE) các job rác đang bị điểm cao 7-9/10 từ Audit V4
--    (trang skill-tag của Itfinder, tin đã đóng, tin cũ từ 2023 / đầu 2026)
UPDATE jobs
SET
  is_active = FALSE,
  updated_at = NOW()
WHERE is_active = TRUE
  AND (
    -- Các trang tag kỹ năng của sàn Itfinder (không phải tin tuyển dụng)
    LOWER(COALESCE(job_url, '')) ~ 'itfinder\.vn/'
    AND LOWER(TRIM(title)) IN ('react native', 'reactjs', 'react', 'full stack', 'fullstack', 'javascript', 'typescript', 'redux', 'front end developer 2')
    -- Tin đã đóng / tiêu đề lỗi parser Hacker News
    OR LOWER(title) ~ '(applications?\s+closed|position\s+(is\s+)?filled|remote,\s*almost\s*anywhere)'
    -- Tin quá cũ > 90 ngày nhưng vẫn đang dính is_active = TRUE trong nhóm điểm >= 7
    OR (ai_score >= 7 AND posted_at IS NOT NULL AND posted_at < NOW() - INTERVAL '90 days')
  );

-- 8. Kiểm tra nhanh kết quả sau khi dọn
SELECT * FROM v_company_overview;
SELECT COUNT(*) AS active_scored_7_plus
FROM jobs
WHERE is_active = TRUE AND ai_score >= 7;

COMMIT;
