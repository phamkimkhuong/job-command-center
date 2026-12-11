import type { AiAnalysisResult, JobEnrichedRow } from "./types";

const GEMINI_MODEL_FALLBACKS = [
  "gemini-2.5-flash-lite",
  "gemini-3.5-flash-lite",
  "gemini-3.5-flash",
  "gemini-3.6-flash",
  "gemini-3.8-flash",
  "gemini-3-flash-preview",
];

const RETRYABLE_HTTP_CODES = new Set([404, 429, 500, 503]);

export const CANDIDATE_CV_PROFILE = `
Ứng viên: Phạm Kim Khương
Mục tiêu: Junior / Fresher Software Developer (<= 2 năm kinh nghiệm; hiện có > 1 năm kinh nghiệm thực tế)
Khu vực mong muốn: TP. Hồ Chí Minh hoặc Remote (làm được từ Việt Nam)
Tech stack cốt lõi:
- Mobile: React Native, Expo, TypeScript, REST API, Push Notifications, Offline storage
- Web Frontend: React.js, Next.js (App Router), TypeScript, JavaScript, Tailwind CSS
- Backend: NestJS, Node.js, PostgreSQL, Prisma/TypeORM, REST API, Docker cơ bản
Ưu tiên: Fullstack, Backend JS/TS, Frontend Web React/Next, Mobile React Native.
Không lọc theo mức lương; tránh vị trí Senior/Lead/Manager/Staff yêu cầu >= 3 năm kinh nghiệm.
`.trim();

function getGeminiApiKey(): string | null {
  return process.env.GEMINI_API_KEY?.trim() || null;
}

async function callGeminiWithFallback(payload: Record<string, unknown>): Promise<{
  ok: boolean;
  text?: string;
  modelUsed?: string;
  error?: string;
}> {
  const apiKey = getGeminiApiKey();
  if (!apiKey) {
    return {
      ok: false,
      error: "Thiếu biến môi trường GEMINI_API_KEY trong cấu hình server.",
    };
  }

  let lastError = "Không thể kết nối Gemini API";

  for (const model of GEMINI_MODEL_FALLBACKS) {
    const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`;
    try {
      const response = await fetch(endpoint, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-goog-api-key": apiKey,
        },
        body: JSON.stringify(payload),
        signal: AbortSignal.timeout(25_000),
      });

      if (!response.ok) {
        const bodyText = await response.text().catch(() => "");
        lastError = `Model ${model} HTTP ${response.status}: ${bodyText.slice(0, 180)}`;
        if (RETRYABLE_HTTP_CODES.has(response.status)) {
          continue;
        }
        return { ok: false, error: lastError };
      }

      const data = (await response.json()) as {
        candidates?: Array<{
          content?: { parts?: Array<{ text?: string }> };
        }>;
      };
      const text = data.candidates?.[0]?.content?.parts?.[0]?.text;
      if (!text) {
        lastError = `Model ${model} trả về rỗng`;
        continue;
      }

      return { ok: true, text, modelUsed: model };
    } catch (error) {
      lastError = error instanceof Error ? error.message : "Timeout/network error";
    }
  }

  return { ok: false, error: lastError };
}

/**
 * Generates structured CV match & tailoring suggestions for Phạm Kim Khương on a specific JD.
 */
export async function analyzeJobForCandidate(params: {
  title: string;
  companyName: string;
  locationRaw: string | null;
  techTags: string[] | null;
  descriptionText: string | null;
  jobUrl: string;
}): Promise<{ ok: boolean; data?: AiAnalysisResult; error?: string }> {
  const prompt = `Bạn là cố vấn tuyển dụng kỹ thuật (Tech Recruiter) đánh giá mức độ phù hợp của JD với hồ sơ ứng viên.

HỒ SƠ ỨNG VIÊN:
${CANDIDATE_CV_PROFILE}

THÔNG TIN JOB:
- Công ty: ${params.companyName}
- Vị trí: ${params.title}
- Địa điểm: ${params.locationRaw || "Không ghi rõ"}
- Tech tags phát hiện: ${(params.techTags || []).join(", ") || "Chưa rõ"}
- URL: ${params.jobUrl}
- Nội dung JD (cắt gọn):
${(params.descriptionText || "Chưa có nội dung JD chi tiết — hãy đánh giá dựa trên tiêu đề, công ty và tags.").slice(0, 4500)}

Hãy phân tích thẳng thắn, thực tế bằng tiếng Việt: chấm điểm 1-10 (match_score), kết luận ngắn gọn (verdict), tóm tắt 2 câu, kỹ năng đã khớp (matched_skills), khoảng trống hoặc rủi ro (gaps_or_risks), mẹo chỉnh CV cụ thể (cv_tailoring_tips), và 3 câu hỏi/chủ đề nên ôn phỏng vấn (interview_prep).`;

  const response = await callGeminiWithFallback({
    contents: [{ parts: [{ text: prompt }] }],
    generationConfig: {
      temperature: 0.2,
      responseMimeType: "application/json",
      responseSchema: {
        type: "OBJECT",
        properties: {
          match_score: { type: "INTEGER" },
          verdict: { type: "STRING" },
          summary: { type: "STRING" },
          matched_skills: { type: "ARRAY", items: { type: "STRING" } },
          gaps_or_risks: { type: "ARRAY", items: { type: "STRING" } },
          cv_tailoring_tips: { type: "ARRAY", items: { type: "STRING" } },
          interview_prep: { type: "ARRAY", items: { type: "STRING" } },
        },
        required: [
          "match_score",
          "verdict",
          "summary",
          "matched_skills",
          "gaps_or_risks",
          "cv_tailoring_tips",
          "interview_prep",
        ],
      },
    },
  });

  if (!response.ok || !response.text) {
    return { ok: false, error: response.error || "Gemini không phản hồi" };
  }

  try {
    const parsed = JSON.parse(response.text) as Omit<AiAnalysisResult, "model_used">;
    return {
      ok: true,
      data: {
        ...parsed,
        model_used: response.modelUsed || "gemini",
      },
    };
  } catch {
    return { ok: false, error: "Không thể parse JSON từ Gemini" };
  }
}

/**
 * Read-only database copilot grounded strictly in queried PostgreSQL snapshot rows.
 */
export async function answerCopilotQuestion(params: {
  question: string;
  overviewJson: Record<string, unknown>;
  sampleJobs: Array<
    Pick<
      JobEnrichedRow,
      | "id"
      | "title"
      | "company_name"
      | "location_city"
      | "ai_score"
      | "posted_at"
      | "job_url"
      | "company_channel"
    >
  >;
}): Promise<{ ok: boolean; answer?: string; modelUsed?: string; error?: string }> {
  const prompt = `Bạn là Trợ lý AI của hệ thống IT Job Command Center dành cho ứng viên Phạm Kim Khương (Junior <= 2 năm: React Native, React, Next.js, NestJS, Node.js, TP.HCM hoặc Remote VN).

CHỈ sử dụng số liệu thực tế trong CONTEXT JSON bên dưới để trả lời. Tuyệt đối KHÔNG bịa thêm công ty, số liệu hay đường link không có trong dữ liệu. Nếu dữ liệu chưa đủ, hãy nói rõ phần nào chưa có trong DB.

SỐ LIỆU TỔNG QUAN HỆ THỐNG:
${JSON.stringify(params.overviewJson, null, 2)}

DANH SÁCH JOB MỚI/NỔI BẬT TRONG DB (${params.sampleJobs.length} mẫu):
${JSON.stringify(params.sampleJobs, null, 2)}

CÂU HỎI CỦA NGƯỜI DÙNG:
${params.question}

Trả lời ngắn gọn, rõ ràng bằng tiếng Việt, gạch đầu dòng thực tế kèm ID job hoặc link nếu có.`;

  const response = await callGeminiWithFallback({
    contents: [{ parts: [{ text: prompt }] }],
    generationConfig: {
      temperature: 0.2,
    },
  });

  if (!response.ok || !response.text) {
    return { ok: false, error: response.error };
  }

  return {
    ok: true,
    answer: response.text,
    modelUsed: response.modelUsed,
  };
}
