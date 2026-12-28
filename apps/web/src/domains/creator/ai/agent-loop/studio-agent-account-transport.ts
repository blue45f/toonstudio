import { COMIC_WORLD_SERVER_PATH, StudioComicWorldSnapshotSchema } from "@toonstudio/contracts/studio-comic-world";
import { redactCreatorSensitiveText } from "@toonstudio/contracts/studio-pii-redactor";

import type { PageState } from "../../project/page-state";
import type { StudioAiAssistToolId } from "../studio-ai-assist-ux";
import type { StudioAiComicDirectorApiClient } from "../studio-ai-comic-director-api";
import { createStudioAiComicDirectorSession } from "../studio-ai-comic-director-session";
import { hydrateStudioComicCreationSettings } from "../studio-comic-creation-settings";
import type { StudioAgentToolTransport } from "./studio-agent-plan-runner";
import {
  executeLocalStoryboardAssemblyStep,
  type StoryboardStepContextDeps,
} from "./studio-agent-storyboard-step";
import {
  compileStoryPromptForAgent,
  getAgentToolDefinition,
  runLocalPreflightCheck,
  runLocalReverseCheck,
} from "./studio-agent-tool-registry";

import { withCsrfProtection } from "@/shared/lib/csrf";

const MAX_GENERATED_TEXT_CHARS = 12_000;

/** 브라우저 주입형 계정/로컬 전송 어댑터. Node/FS 모듈 없이 기존 API 계약만 호출한다. */
export function createStudioAgentAccountTransport(input: {
  readonly directorApi?: StudioAiComicDirectorApiClient;
  readonly fetchImpl?: typeof fetch;
  readonly sessionToken?: string | null;
  readonly activePage?: PageState | null;
  readonly getActivePage?: () => PageState | null;
  readonly storyboardContext?: StoryboardStepContextDeps;
} = {}): StudioAgentToolTransport {
  const fetchImpl = input.fetchImpl ?? globalThis.fetch.bind(globalThis);

  async function fetchJson(path: string, init: RequestInit, signal: AbortSignal) {
    const headers: Record<string, string> = {
      "Content-Type": "application/json",
      ...(input.sessionToken ? { "x-user-id": input.sessionToken } : {}),
      ...(init.headers as Record<string, string> | undefined),
    };
    const response = await fetchImpl(
      path,
      withCsrfProtection({ credentials: "include", ...init, headers, signal }),
    );
    const data: unknown = await response.json().catch(() => null);
    return { response, data };
  }

  return {
    async invoke({ toolName, args, operationId, dryRun, signal }) {
      if (toolName === "studio.local.preflight_check") {
        const result = runLocalPreflightCheck({
          prompt: String(args.prompt ?? ""),
          activeTool: args.activeTool as StudioAiAssistToolId,
          imageConfigured: args.imageConfigured === true,
          freeImageConfigured: args.freeImageConfigured === true,
          freeReferenceImageConfigured: args.freeReferenceImageConfigured === true,
          textConfigured: args.textConfigured === true,
          connectionLabel: String(args.connectionLabel ?? "연결 상태 미확인"),
          connectionOk: args.connectionOk === true,
        });
        const summaryKo = `${result.preflight.processingRoute} · ${result.preflight.costCategory} · ${result.safety.summaryKo}`;
        if (result.safety.verdict === "blocked") {
          return {
            ok: false,
            code: "preflight_blocked",
            messageKo: summaryKo,
          };
        }
        return {
          ok: true,
          summaryKo,
          diffLines: [
            `외부 전송: ${result.preflight.externalTransfer ? "실행 시 있음" : "없음"}`,
            `원본 보호: ${result.preflight.sourceNonDestructivePolicy}`,
          ],
          output: {
            verdict: result.safety.verdict,
            available: result.preflight.available,
            costCategory: result.preflight.costCategory,
          },
          estimatedCredits: 0,
        };
      }

      if (toolName === "studio.local.reverse_check") {
        const checked = runLocalReverseCheck(String(args.scriptText ?? ""));
        return { ok: true, summaryKo: checked.summaryKo, output: checked, estimatedCredits: 0 };
      }

      if (toolName === "studio.local.assemble_storyboard_cuts") {
        return executeLocalStoryboardAssemblyStep({
          args,
          dryRun,
          activePage: input.getActivePage ? input.getActivePage() : (input.activePage ?? null),
          contextDeps: input.storyboardContext,
        });
      }

      if (dryRun) {
        if (toolName === "studio.account.generate_text") {
          const compiled = compileStoryPromptForAgent({
            presetId: String(args.presetId ?? ""),
            language: String(args.language ?? "ko"),
            values: (args.values as Record<string, string>) ?? {},
          });
          if (!compiled.ok) return { ok: false, code: compiled.code, messageKo: compiled.messageKo };
          return {
            ok: true,
            summaryKo: `외부 전송 미리보기: 마스킹 후 ${compiled.userCharCount}자 · 상한 ${String(args.maxCredits ?? 0)}크레딧 (추정치는 단가 확정이 아니에요)`,
            diffLines: [
              `프리셋: ${compiled.presetId} (${compiled.language})`,
              `개인정보 가림: ${compiled.inputRedacted ? `${compiled.redactedCount}건 자동 가림` : "감지 없음"}`,
            ],
            externalCharCount: compiled.userCharCount,
            estimatedCredits: 0,
          };
        }
        return {
          ok: true,
          summaryKo: `${getAgentToolDefinition(toolName).labelKo} 미리보기 완료 · 실제 저장/호출 전 대기 중이에요.`,
          diffLines: [`대상: ${getAgentToolDefinition(toolName).targetLabelKo}`],
          estimatedCredits: 0,
        };
      }

      if (toolName === "studio.account.status") {
        const { response, data } = await fetchJson("/api/studio-ai/status", { method: "GET" }, signal);
        if (response.status === 401) {
          return { ok: false, code: "not_authenticated", messageKo: "로그인이 필요해요. 기기 안 점검은 로그인 없이 쓸 수 있어요." };
        }
        if (!response.ok) {
          return { ok: false, code: `http_${response.status}`, messageKo: `계정 상태를 확인하지 못했어요 (HTTP ${response.status}).`, httpStatus: response.status };
        }
        const enforced = (data as { creditLimit?: { enforced?: boolean } } | null)?.creditLimit?.enforced === true;
        return {
          ok: true,
          summaryKo: enforced ? "계정 연결 확인 · 요청별 크레딧 상한 집행 중이에요." : "계정 연결 확인 · 크레딧 상한 지원 정보를 확인하세요.",
          output: { enforced },
        };
      }

      if (toolName === "studio.account.list_projects") {
        const { response, data } = await fetchJson("/api/studio-project-library", { method: "GET" }, signal);
        if (!response.ok) return { ok: false, code: `http_${response.status}`, messageKo: "작품 목록을 불러오지 못했어요.", httpStatus: response.status };
        const count = Array.isArray((data as { projects?: unknown[] } | null)?.projects) ? (data as { projects: unknown[] }).projects.length : 0;
        return { ok: true, summaryKo: `계정 작품 ${count}건을 확인했어요.`, output: { count } };
      }

      if (toolName === "studio.account.list_sessions") {
        const limit = typeof args.limit === "number" ? args.limit : 20;
        const { response, data } = await fetchJson(`/api/studio-ai/comic-director/sessions?limit=${limit}`, { method: "GET" }, signal);
        if (!response.ok) return { ok: false, code: `http_${response.status}`, messageKo: "콘티 세션 목록을 불러오지 못했어요.", httpStatus: response.status };
        const count = Array.isArray(data) ? data.length : 0;
        return { ok: true, summaryKo: `콘티 세션 ${count}건을 확인했어요.`, output: { count } };
      }

      if (toolName === "studio.account.get_session") {
        if (!input.directorApi) return { ok: false, code: "director_api_unavailable", messageKo: "콘티 API 연결이 준비되지 않았어요." };
        const result = await input.directorApi.getSession(String(args.sessionId ?? ""));
        if (!result.ok) return { ok: false, code: result.code, messageKo: result.message, serverRevision: result.currentRevision };
        return { ok: true, summaryKo: `콘티 세션(${result.data.title}) revision ${result.data.revision}을 확인했어요.`, savedRevision: result.data.revision, output: { id: result.data.id, revision: result.data.revision } };
      }

      if (toolName === "studio.account.get_world") {
        const { response, data } = await fetchJson(COMIC_WORLD_SERVER_PATH, { method: "GET" }, signal);
        if (!response.ok) return { ok: false, code: `http_${response.status}`, messageKo: "세계관 자료실을 불러오지 못했어요.", httpStatus: response.status };
        const parsed = StudioComicWorldSnapshotSchema.safeParse(data);
        if (!parsed.success) return { ok: false, code: "invalid_response", messageKo: "세계관 응답 형식이 올바르지 않아요." };
        return { ok: true, summaryKo: `세계관 자료실 revision ${parsed.data.revision} (장소 ${parsed.data.document.places.length}개)를 확인했어요.`, savedRevision: parsed.data.revision, output: { revision: parsed.data.revision } };
      }

      if (toolName === "studio.account.save_world") {
        const { response, data } = await fetchJson(
          COMIC_WORLD_SERVER_PATH,
          { method: "PUT", body: JSON.stringify({ expectedOwnerId: args.expectedOwnerId, baseRevision: args.baseRevision, document: args.document }) },
          signal,
        );
        if (response.status === 409) {
          const latestRev = (data as { latest?: { revision?: number } } | null)?.latest?.revision ?? null;
          return { ok: false, code: "conflict", messageKo: "충돌 감지 — 다시 불러온 뒤 비교하세요.", httpStatus: 409, serverRevision: latestRev };
        }
        if (!response.ok) return { ok: false, code: `http_${response.status}`, messageKo: "세계관 저장에 실패했어요.", httpStatus: response.status };
        const parsed = StudioComicWorldSnapshotSchema.safeParse(data);
        if (!parsed.success) return { ok: false, code: "invalid_response", messageKo: "저장된 세계관 revision을 확인하지 못했어요." };
        return { ok: true, summaryKo: `세계관 revision ${parsed.data.revision} 저장 완료`, savedRevision: parsed.data.revision, output: { revision: parsed.data.revision } };
      }

      if (toolName === "studio.account.save_story") {
        if (!input.directorApi) return { ok: false, code: "director_api_unavailable", messageKo: "콘티 API 연결이 준비되지 않았어요." };
        const sessionId = String(args.sessionId);
        const expectedRevision = Number(args.expectedRevision);
        if (expectedRevision === 0) {
          const creationSettings = hydrateStudioComicCreationSettings({
            version: 1,
            artStyleId: args.artStyleId,
            dialogueLanguage: args.language,
          });
          if (!creationSettings) {
            return {
              ok: false,
              code: "invalid_creation_settings",
              messageKo: "지원하지 않는 화풍 또는 대사 언어예요.",
            };
          }
          const baseSession = createStudioAiComicDirectorSession({
            id: sessionId,
            title: String(args.title),
            entrySource: "short-story",
            storyText: String(args.storyText),
            creationSettings,
          });
          const created = await input.directorApi.createSession(baseSession);
          if (!created.ok) return { ok: false, code: created.code, messageKo: created.message, httpStatus: created.code === "conflict" ? 409 : undefined, serverRevision: created.currentRevision };
          return { ok: true, summaryKo: `콘티 세션 생성 revision ${created.data.revision}`, savedRevision: created.data.revision, output: { id: created.data.id, revision: created.data.revision } };
        }
        const existing = await input.directorApi.getSession(sessionId);
        if (!existing.ok) return { ok: false, code: existing.code, messageKo: existing.message, httpStatus: existing.code === "conflict" ? 409 : undefined, serverRevision: existing.currentRevision };
        if (existing.data.revision !== expectedRevision) {
          return { ok: false, code: "conflict", messageKo: "충돌 감지 — 다시 불러온 뒤 비교하세요.", httpStatus: 409, serverRevision: existing.data.revision };
        }
        const updated = await input.directorApi.updateSession({ ...existing.data, title: String(args.title), storyText: String(args.storyText) }, expectedRevision);
        if (!updated.ok) return { ok: false, code: updated.code, messageKo: updated.message, httpStatus: updated.code === "conflict" ? 409 : undefined, serverRevision: updated.currentRevision };
        return { ok: true, summaryKo: `저장 revision ${expectedRevision} → ${updated.data.revision} 확인 완료`, savedRevision: updated.data.revision, output: { id: updated.data.id, revision: updated.data.revision } };
      }

      if (toolName === "studio.account.generate_text") {
        const compiled = compileStoryPromptForAgent({
          presetId: String(args.presetId ?? ""),
          language: String(args.language ?? "ko"),
          values: (args.values as Record<string, string>) ?? {},
        });
        if (!compiled.ok) return { ok: false, code: compiled.code, messageKo: compiled.messageKo };
        const { response, data } = await fetchJson(
          "/api/studio-ai/chat",
          {
            method: "POST",
            headers: { "Idempotency-Key": operationId },
            body: JSON.stringify({
              task: "assistant",
              promptVersion: 1,
              provider: "auto",
              allowTrainingProviders: false,
              system: compiled.system,
              user: compiled.user,
              maxCredits: args.maxCredits,
            }),
          },
          signal,
        );
        if (!response.ok) return { ok: false, code: `http_${response.status}`, messageKo: `텍스트 생성 요청이 거절됐어요 (HTTP ${response.status}).`, httpStatus: response.status };
        const body = data as { content?: unknown; billing?: unknown } | null;
        const rawContent = typeof body?.content === "string" ? body.content.trim() : "";
        if (!rawContent) return { ok: false, code: "empty_response", messageKo: "응답 내용이 비어 있어요." };
        const redacted = redactCreatorSensitiveText(rawContent);
        const boundedContent = redacted.sanitizedText.slice(0, MAX_GENERATED_TEXT_CHARS);
        const truncated = redacted.sanitizedText.length > MAX_GENERATED_TEXT_CHARS;
        return {
          ok: true,
          summaryKo: truncated
            ? `텍스트 초안 ${boundedContent.length}자(상한 ${MAX_GENERATED_TEXT_CHARS}자 적용)를 받았어요. 적용 전 직접 검토해 주세요.`
            : `텍스트 초안 ${boundedContent.length}자를 받았어요. 적용 전 직접 검토해 주세요.`,
          output: {
            content: boundedContent,
            charCount: boundedContent.length,
            redactedCount: redacted.redactedCount,
            truncated,
          },
          billing: body?.billing,
        };
      }

      return { ok: false, code: "unsupported_tool", messageKo: "지원하지 않는 도구예요." };
    },
    async readRevision(target) {
      if (target.kind === "session" && target.id && input.directorApi) {
        const result = await input.directorApi.getSession(target.id);
        return result.ok ? { ok: true, revision: result.data.revision } : { ok: false, code: result.code };
      }
      if (target.kind === "world") {
        const { response, data } = await fetchJson(COMIC_WORLD_SERVER_PATH, { method: "GET" }, target.signal);
        if (!response.ok) return { ok: false, code: `http_${response.status}` };
        const parsed = StudioComicWorldSnapshotSchema.safeParse(data);
        return parsed.success ? { ok: true, revision: parsed.data.revision } : { ok: false, code: "invalid_response" };
      }
      return { ok: false, code: "unavailable" };
    },
  };
}
