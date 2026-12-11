export type RecruitmentChannel =
  | 'ats_api'
  | 'sitemap_xml'
  | 'schema_jsonld'
  | 'html_ssr'
  | 'crawl4ai'
  | 'board_only'
  | 'unknown';

export type ProfileStatus = 'pending' | 'profiled' | 'failed' | 'manual';

export type ApplicationStatus =
  | 'new'
  | 'saved'
  | 'applied'
  | 'interview'
  | 'rejected'
  | 'ignored';

export interface PlatformRow {
  code: string;
  name: string;
  platform_group: 'company_web' | 'domestic_board' | 'international_board' | 'ats_platform';
  region: 'domestic' | 'international';
  base_url: string | null;
  scan_method: 'brave_pd' | 'ats_api' | 'rss_api' | 'sitemap_html' | 'crawl4ai' | 'manual';
  is_tracked: boolean;
  last_scanned_at: string | null;
  notes: string | null;
  sightings_count?: number;
  live_jobs_count?: number;
  tracked_companies_count?: number;
}

export interface CompanyOverview {
  total_companies: number;
  active_crawl_companies: number;
  channel_ats_api: number;
  channel_sitemap_xml: number;
  channel_html_schema: number;
  channel_crawl4ai: number;
  channel_board_only: number;
  pending_profile: number;
  crawled_last_24h: number;
  failing_companies: number;
}

export interface CompanyRow {
  id: number;
  slug: string;
  name: string;
  website_url: string | null;
  website_domain: string | null;
  careers_url: string | null;
  sitemap_url: string | null;
  recruitment_channel: RecruitmentChannel;
  ats_provider: string | null;
  ats_account_slug: string | null;
  profile_status: ProfileStatus;
  last_profiled_at: string | null;
  profile_notes: Record<string, unknown>;
  crawl_enabled: boolean;
  crawl_delay_seconds: number;
  crawl_interval_minutes: number;
  last_crawled_at: string | null;
  last_content_hash: string | null;
  open_jobs_count: number;
  consecutive_failures: number;
  last_error: string | null;
  discovery_source: string | null;
  is_vietnam_company: boolean;
  hq_city: string | null;
  metadata: Record<string, unknown>;
  created_at: string;
  updated_at: string;
  fresh_jobs_21d?: number;
}

export interface JobSighting {
  platform_code: string;
  platform_name: string;
  region: 'domestic' | 'international';
  platform_group: string;
  external_url: string | null;
  last_seen_at: string | null;
  is_live: boolean;
}

export interface JobEnrichedRow {
  id: number;
  source_id: number | null;
  company_id: number | null;
  first_seen_platform: string | null;
  dedupe_key: string;
  cross_source_key: string | null;
  source_platform: string;
  external_job_id: string | null;
  job_url: string;
  apply_url: string | null;
  title: string;
  company_name: string | null;
  location_raw: string | null;
  location_city: string | null;
  work_mode: string | null;
  employment_type: string | null;
  salary_raw: string | null;
  tech_tags: string[] | null;
  description_text: string | null;
  posted_at: string | null;
  ai_score: number | null;
  ai_reason: string | null;
  ai_scored_at: string | null;
  notified_telegram: boolean;
  application_status: ApplicationStatus;
  is_active: boolean;
  first_seen_at: string;
  last_seen_at: string;
  tracked_company_name: string | null;
  company_channel: RecruitmentChannel | null;
  company_careers_url: string | null;
  sightings: JobSighting[];
}

export interface CrawlRunRow {
  id: number;
  run_type: string;
  batch_size: number;
  companies_checked: number;
  companies_changed: number;
  companies_failed: number;
  jobs_found: number;
  new_jobs: number;
  details: Record<string, unknown>;
  started_at: string;
  finished_at: string | null;
}

export interface DiscoveryRunRow {
  id: number;
  workflow_name: string;
  status: string;
  total_queries: number;
  total_web_results: number;
  valid_candidates: number;
  upserted_sources: number;
  stats: Record<string, unknown>;
  started_at: string;
  finished_at: string | null;
}

export interface ProbeJobPreview {
  external_job_id: string | null;
  title: string;
  job_url: string;
  apply_url: string | null;
  location_raw: string | null;
  location_city: string | null;
  work_mode: string | null;
  employment_type: string | null;
  salary_raw: string | null;
  posted_at: string | null;
  description_text: string | null;
  tech_tags: string[];
  dedupe_key: string;
  cross_source_key: string;
  kept: boolean;
  filter_reason: string;
  is_fresh_21d: boolean;
  age_days: number | null;
  already_in_db?: boolean;
}

export interface ProbeResult {
  ok: boolean;
  inputUrl: string;
  canonicalUrl: string;
  websiteDomain: string;
  websiteUrl: string;
  careersUrl: string;
  sitemapUrl: string | null;
  companySlug: string;
  companyName: string;
  platformCode: string;
  detectedChannel: RecruitmentChannel;
  atsProvider: string | null;
  atsAccountSlug: string | null;
  crawlDelaySeconds: number;
  robotsFound: boolean;
  robotsAllowed: boolean;
  sitemapUrlsChecked: string[];
  schemaJsonLdCount: number;
  contentHash: string;
  blockedReason: string | null;
  notes: string[];
  stats: {
    totalExtracted: number;
    keptCount: number;
    droppedCount: number;
    fresh21dCount: number;
    alreadyInDbCount: number;
    newVsDbCount: number;
    durationMs: number;
  };
  jobs: ProbeJobPreview[];
}

export interface AiAnalysisResult {
  match_score: number;
  verdict: string;
  summary: string;
  matched_skills: string[];
  gaps_or_risks: string[];
  cv_tailoring_tips: string[];
  interview_prep: string[];
  model_used: string;
}
