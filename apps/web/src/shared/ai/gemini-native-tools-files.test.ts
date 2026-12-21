// @vitest-environment jsdom

import { afterEach, describe, expect, it, vi } from "vitest";

import { getFreeAiRuntimeBudgetSnapshot, resetFreeAiRuntimeBudget } from "./free-ai-runtime-budget";
import {
  auditManuscriptFileWithGemini,
  buildOfflineHistoricalPropChecklist,
  deleteGeminiTempFile,
  GEMINI_FILES_MAX_BYTES,
  GEMINI_GROUNDING_FILES_ANCHOR,
  GEMINI_GROUNDING_MAX_RESPONSE_BYTES,
  GEMINI_SEARCH_GROUNDING_COST_NOTICE_KO,
  runGeminiGroundedFactCheck,
  sanitizePublicHttpsUrls,
  uploadGeminiTempFile,
} from "./gemini-native-tools-files";
import type { UserAiConnection } from "./user-ai-types";

const FREE_KEY = ["AIza", "SyToolsFreeKey000001"].join("");
const BYOK_KEY = ["AIza", "SyToolsByokKey000002"].join("");

function makeConn(overrides: Partial<UserAiConnection> = {}): UserAiConnection {
  return {
    id: "gemini-tools-test",
    label: "Google Gemini",
    baseUrl: "https://generativelanguage.googleapis.com/v1beta/openai",
    apiKey: FREE_KEY,
    textModel: "gemini-2.5-flash",
    imageModel: "",
    imageGenerationPath: "/images/generations",
    imageEditPath: "/images/edits",
    chatCompletionsPath: "/chat/completions",
    costPolicy: "provider-free-tier",
    enabled: true,
    priority: 10,
    ...overrides,
  };
}

afterEach(() => {
  resetFreeAiRuntimeBudget();
  vi.restoreAllMocks();
});

describe("gemini-native-tools-files", () => {
  it("sanitizePublicHttpsUrls는 공개 https URL 최대 3개만 허용하고 로컬·사설망·자격증명·비HTTPS를 차단한다", () => {
    expect(GEMINI_GROUNDING_FILES_ANCHOR).toBe("gemini-grounding-files");
    const res = sanitizePublicHttpsUrls([
      "https://sillok.history.go.kr/main/main.do",
      "https://museum.go.kr/site/main/home",
      "https://law.go.kr/lsInfoP.do",
      "https://extra.example.org/fourth",
      "http://example.org/insecure",
      "javascript:alert(1)",
      "https://localhost/admin",
      "https://127.0.0.1/secret",
      "https://[::1]/loopback",
      "https://10.0.0.5/rfc1918",
      "https://172.16.0.9/rfc1918",
      "https://192.168.1.20/rfc1918",
      "https://169.254.169.254/latest/meta-data",
      "https://[fe80::1]/link-local",
      "https://printer.local/doc",
      ["https://", "user", ":", "pass", "@example.org/private"].join(""),
      "https://@example.org/empty-cred",
    ]);
    expect(res.validUrls).toEqual([
      "https://sillok.history.go.kr/main/main.do",
      "https://museum.go.kr/site/main/home",
      "https://law.go.kr/lsInfoP.do",
    ]);
    expect(res.truncatedCount).toBe(1);
    expect(res.rejected.length).toBe(13);
  });

  it("buildOfflineHistoricalPropChecklist는 네트워크·저장소 쓰기 0건으로 4대 분야 5항목 체크리스트와 드라이런 JSON을 반환한다", () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch");
    const storageSpy = vi.spyOn(Storage.prototype, "setItem");

    for (const era of ["joseon-historical", "modern-seoul-professions", "fantasy-architecture", "legal-medical-accuracy"] as const) {
      const checklist = buildOfflineHistoricalPropChecklist("포도청 호패", era, {
        referenceUrls: ["https://sillok.history.go.kr/"],
      });
      expect(checklist.checkpointsKo).toHaveLength(5);
      expect(checklist.costNoticeKo).toBe(GEMINI_SEARCH_GROUNDING_COST_NOTICE_KO);
      expect(checklist.dryRunPayload.endpoint).toBe("https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent");
      expect(checklist.dryRunPayload.body.tools).toEqual([{ google_search: {} }, { url_context: {} }]);
    }

    const noUrl = buildOfflineHistoricalPropChecklist("법정 좌석", "legal-medical-accuracy");
    expect(noUrl.dryRunPayload.body.tools).toEqual([{ google_search: {} }]);
    expect(fetchSpy).not.toHaveBeenCalled();
    expect(storageSpy).not.toHaveBeenCalled();
  });

  it("runGeminiGroundedFactCheck는 보안 fetch 헤더·tools·안전 https 출처 필터·키 마스킹·256KiB 상한을 강제한다", async () => {
    const fetchSpy = vi.fn(async () =>
      new Response(
        JSON.stringify({
          candidates: [{
            content: { parts: [{ text: `조선 후기 호패는 16세 이상 남성이 패용했어요. leak=${FREE_KEY}` }] },
            groundingMetadata: {
              webSearchQueries: ["조선 후기 호패 규격", `query ${FREE_KEY}`],
              groundingChunks: [
                { web: { uri: "https://sillok.history.go.kr/id/kna_101", title: "조선왕조실록" } },
                { web: { uri: "http://insecure.example.org/drop", title: "차단 HTTP" } },
                { web: { uri: "javascript:alert(1)", title: "차단 JS" } },
                { web: { uri: "https://127.0.0.1/internal", title: "차단 로컬" } },
              ],
            },
          }],
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      ),
    );

    const res = await runGeminiGroundedFactCheck({
      topic: "조선 후기 호패 규격",
      eraOrGenre: "joseon-historical",
      referenceUrls: ["https://museum.go.kr/home", "http://127.0.0.1/bad"],
      model: "gemini-2.5-flash",
      connection: makeConn(),
      fetchImpl: fetchSpy as unknown as typeof fetch,
    });

    expect(res.ok).toBe(true);
    expect(res.costNoticeKo).toContain("검색 쿼리당");
    expect(res.answerTextKo).toContain("16세 이상");
    expect(res.answerTextKo).not.toContain(FREE_KEY);
    expect(res.webSearchQueries[1]).not.toContain(FREE_KEY);
    expect(res.citations).toEqual([{ uri: "https://sillok.history.go.kr/id/kna_101", title: "조선왕조실록" }]);

    const [url, init] = fetchSpy.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent");
    expect(url).not.toContain("?key=");
    expect((init.headers as Record<string, string>)["x-goog-api-key"]).toBe(FREE_KEY);
    expect(init.credentials).toBe("omit");
    expect(init.redirect).toBe("error");
    expect(init.referrerPolicy).toBe("no-referrer");
    expect(init.cache).toBe("no-store");
    const sentBody = JSON.parse(String(init.body)) as { tools: unknown[] };
    expect(sentBody.tools).toEqual([{ google_search: {} }, { url_context: {} }]);

    // 256 KiB 응답 상한 초과 차단 검증
    const hugeFetch = vi.fn(async () => new Response("a".repeat(GEMINI_GROUNDING_MAX_RESPONSE_BYTES + 2048), { status: 200 }));
    const hugeRes = await runGeminiGroundedFactCheck({
      topic: "용량 상한 테스트",
      eraOrGenre: "modern-seoul-professions",
      connection: makeConn(),
      fetchImpl: hugeFetch as unknown as typeof fetch,
    });
    expect(hugeRes.ok).toBe(false);
    expect(hugeRes.errorKo).toContain("용량");
  });

  it("user-funded-byok는 명시 동의 전 fail-closed 차단하고, 무료 티어 402 응답 시 예산 잠금을 기록해 재호출을 막는다", async () => {
    const fetchSpy = vi.fn(async () => new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: "확인 완료" }] } }] }), { status: 200 }));
    const byok = makeConn({ costPolicy: "user-funded-byok", apiKey: BYOK_KEY });

    const blocked = await runGeminiGroundedFactCheck({ topic: "법정 절차", eraOrGenre: "legal-medical-accuracy", connection: byok, fetchImpl: fetchSpy as unknown as typeof fetch });
    expect(blocked.ok).toBe(false);
    expect(blocked.status).toBe("paid-consent-required");
    expect(fetchSpy).not.toHaveBeenCalled();

    const allowed = await runGeminiGroundedFactCheck({ topic: "법정 절차", eraOrGenre: "legal-medical-accuracy", connection: byok, allowUserFundedByok: true, fetchImpl: fetchSpy as unknown as typeof fetch });
    expect(allowed.ok).toBe(true);
    expect(fetchSpy).toHaveBeenCalledTimes(1);

    const freeConn = makeConn();
    const fetch402 = vi.fn(async () => new Response("billing required", { status: 402 }));
    const first = await runGeminiGroundedFactCheck({ topic: "관복", eraOrGenre: "joseon-historical", connection: freeConn, fetchImpl: fetch402 as unknown as typeof fetch });
    expect(first.status).toBe("quota-blocked");
    expect(getFreeAiRuntimeBudgetSnapshot(freeConn).blockedReason).toBe("payment-required");

    const fetchAfterLock = vi.fn();
    const second = await runGeminiGroundedFactCheck({ topic: "관복", eraOrGenre: "joseon-historical", connection: freeConn, fetchImpl: fetchAfterLock as unknown as typeof fetch });
    expect(second.status).toBe("budget-blocked");
    expect(fetchAfterLock).not.toHaveBeenCalled();
  });

  it("uploadGeminiTempFile은 버퍼 읽기 전 크기·MIME을 검사하고 오프오리진 x-goog-upload-url SSRF를 차단한다", async () => {
    const hugeFake = { name: "huge.pdf", size: GEMINI_FILES_MAX_BYTES + 1, type: "application/pdf", arrayBuffer: vi.fn() } as unknown as File;
    const hugeRes = await uploadGeminiTempFile({ file: hugeFake, connection: makeConn() });
    expect(hugeRes.ok).toBe(false);
    expect(hugeRes.status).toBe("invalid-input");
    expect(hugeFake.arrayBuffer).not.toHaveBeenCalled();

    const htmlFake = { name: "bad.html", size: 64, type: "text/html", arrayBuffer: vi.fn() } as unknown as File;
    const htmlRes = await uploadGeminiTempFile({ file: htmlFake, connection: makeConn() });
    expect(htmlRes.ok).toBe(false);
    expect(htmlFake.arrayBuffer).not.toHaveBeenCalled();

    const validFile = new File([new Uint8Array([37, 80, 68, 70])], "ep1.pdf", { type: "application/pdf" });
    const abSpy = vi.spyOn(validFile, "arrayBuffer");
    const ssrfFetch = vi.fn(async () => new Response("", { status: 200, headers: { "x-goog-upload-url": "https://evil.example.com/upload?id=1" } }));
    const ssrfRes = await uploadGeminiTempFile({ file: validFile, connection: makeConn(), fetchImpl: ssrfFetch as unknown as typeof fetch });
    expect(ssrfRes.ok).toBe(false);
    expect(ssrfRes.status).toBe("origin-blocked");
    expect(ssrfFetch).toHaveBeenCalledTimes(1);
    expect(abSpy).not.toHaveBeenCalled();
  });

  it("auditManuscriptFileWithGemini는 3단계 Resumable 업로드·구조화 검수 후 성공·실패 모두 finally에서 원격 임시 파일을 자동 삭제한다", async () => {
    const pdf = new File([new Uint8Array([37, 80, 68, 70, 45, 49, 46, 55])], "ep1.pdf", { type: "application/pdf" });
    const calls: { url: string; method: string }[] = [];
    const okFetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      const method = init?.method ?? "GET";
      calls.push({ url, method });
      if (calls.length === 1) {
        return new Response("", { status: 200, headers: { "x-goog-upload-url": "https://generativelanguage.googleapis.com/upload/v1beta/files?upload_id=abc123" } });
      }
      if (calls.length === 2) {
        return new Response(JSON.stringify({ file: { name: "files/tmp_ep1_ok", uri: "https://generativelanguage.googleapis.com/v1beta/files/tmp_ep1_ok", mimeType: "application/pdf" } }), { status: 200 });
      }
      if (calls.length === 3) {
        return new Response(
          JSON.stringify({
            candidates: [{
              content: {
                parts: [{
                  text: JSON.stringify({
                    summaryKo: `도입 컷 호흡이 안정적이에요 (${FREE_KEY})`,
                    hookStrengthScore: 88,
                    pacingNotesKo: ["3컷째 여백이 좋음"],
                    balloonOrSubtitleIssuesKo: ["5컷 대사가 34자로 길어 분할 권장"],
                    recommendedFixesKo: ["5컷 말풍선을 2개로 분리"],
                  }),
                }],
              },
            }],
          }),
          { status: 200 },
        );
      }
      return new Response("{}", { status: 200 });
    });

    const okRes = await auditManuscriptFileWithGemini({ file: pdf, connection: makeConn(), fetchImpl: okFetch as unknown as typeof fetch });
    expect(okRes.ok).toBe(true);
    expect(okRes.remoteFileDeleted).toBe(true);
    expect(okRes.remoteFileName).toBe("files/tmp_ep1_ok");
    expect(okRes.report?.hookStrengthScore).toBe(88);
    expect(okRes.report?.summaryKo).not.toContain(FREE_KEY);
    expect(calls.map((c) => c.method)).toEqual(["POST", "POST", "POST", "DELETE"]);
    expect(calls[3]?.url).toBe("https://generativelanguage.googleapis.com/v1beta/files/tmp_ep1_ok");

    // Step 3 실패 시에도 finally 자동 삭제가 반드시 실행됨을 검증
    let step = 0;
    const failStep3Fetch = vi.fn(async () => {
      step += 1;
      if (step === 1) return new Response("", { status: 200, headers: { "x-goog-upload-url": "https://generativelanguage.googleapis.com/upload/v1beta/files?upload_id=fail99" } });
      if (step === 2) return new Response(JSON.stringify({ file: { name: "files/tmp_fail_clean", uri: "https://generativelanguage.googleapis.com/v1beta/files/tmp_fail_clean", mimeType: "application/pdf" } }), { status: 200 });
      if (step === 3) return new Response("server exploded", { status: 500 });
      return new Response("{}", { status: 200 });
    });
    const failRes = await auditManuscriptFileWithGemini({ file: pdf, connection: makeConn(), fetchImpl: failStep3Fetch as unknown as typeof fetch });
    expect(failRes.ok).toBe(false);
    expect(failRes.status).toBe("http-error");
    expect(failRes.remoteFileDeleted).toBe(true);
    expect(failStep3Fetch).toHaveBeenCalledTimes(4);

    // deleteGeminiTempFile 경로 이탈 차단 검증
    const badDelFetch = vi.fn();
    const badDel = await deleteGeminiTempFile({ fileName: "../files/hack?key=1", apiKey: FREE_KEY, fetchImpl: badDelFetch as unknown as typeof fetch });
    expect(badDel.deleted).toBe(false);
    expect(badDelFetch).not.toHaveBeenCalled();
  });
});
