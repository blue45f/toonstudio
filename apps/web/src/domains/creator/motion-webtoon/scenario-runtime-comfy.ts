import { assertGenerativeAiOn, isGenerativeAiOffError } from "@/shared/ai/generative-ai-switch";

import {
  validatedScenarioImage,
  validatedScenarioVideo,
} from "./scenario-runtime-media";
import {
  isolatedRuntimeHeaders,
  readRuntimeBytes,
  readRuntimeJson,
  record,
  requireRuntimeSuccess,
  runtimeFailure,
  sanitizeEndpointUrl,
  SCENARIO_RUNTIME_LIMITS,
  waitForRuntimePoll,
  withRuntimeResponse,
  type ScenarioFetchFn,
} from "./scenario-runtime-http";

export type ScenarioComfyResult =
  | {
      readonly ok: true;
      readonly status: "complete";
      readonly promptId: string;
      readonly imageDataUrl: string;
    }
  | {
      readonly ok: true;
      readonly status: "complete-video";
      readonly promptId: string;
      readonly videoObjectUrl: string;
      readonly contentType: string;
      readonly byteLength: number;
    }
  | { readonly ok: true; readonly status: "pending"; readonly promptId: string }
  | {
      readonly ok: false;
      readonly reasonKo: string;
      readonly promptId?: string;
      readonly submitted?: boolean;
    };

export async function executeLiveComfyContiRender(
  params: {
    readonly comfyUiUrl: string;
    readonly bearerToken: string;
    readonly workflowJson: string;
    readonly checkpointOverride?: string;
    readonly wanUnetOverride?: string;
    readonly maxPollAttempts?: number;
    readonly pollIntervalMs?: number;
    readonly resumePromptId?: string;
    readonly signal?: AbortSignal;
    readonly onPromptAccepted?: (promptId: string) => void;
  },
  fetchImpl: ScenarioFetchFn = (url, init) => fetch(url, init)
): Promise<ScenarioComfyResult> {
  const base = sanitizeEndpointUrl(params.comfyUiUrl);
  if (!base)
    return { ok: false, reasonKo: "유효한 ComfyUI 서버 주소를 입력해 주세요." };
  const attempts = params.maxPollAttempts ?? 20;
  const waitMs = params.pollIntervalMs ?? 600;
  if (
    !Number.isInteger(attempts) ||
    attempts < 1 ||
    attempts > 60 ||
    !Number.isFinite(waitMs) ||
    waitMs < 0 ||
    waitMs > 5000
  )
    return { ok: false, reasonKo: "작업 확인 횟수와 간격이 올바르지 않아요." };
  let promptId = params.resumePromptId ?? "";
  let submitted = Boolean(promptId);
  try {
    if (
      promptId &&
      (promptId.length > 200 ||
        Array.from(promptId).some((character) => character.charCodeAt(0) < 32))
    )
      throw new Error("ComfyUI 작업 식별자가 올바르지 않아요.");
    if (!promptId) {
      if (params.workflowJson.length > SCENARIO_RUNTIME_LIMITS.jsonBytes)
        throw new Error("ComfyUI 워크플로 크기 제한을 넘었어요.");
      const parsed = record(JSON.parse(params.workflowJson));
      const nodes = record(parsed.workflow);
      if (!Object.keys(nodes).length || Object.keys(nodes).length > 256)
        throw new Error("ComfyUI 워크플로 노드가 올바르지 않아요.");
      const workflow: Record<
        string,
        { class_type: string; inputs: Record<string, unknown> }
      > = {};
      for (const [id, value] of Object.entries(nodes)) {
        const node = record(value);
        if (
          !/^[A-Za-z0-9_-]{1,100}$/u.test(id) ||
          typeof node.class_type !== "string" ||
          !node.class_type ||
          !node.inputs ||
          typeof node.inputs !== "object" ||
          Array.isArray(node.inputs)
        )
          throw new Error("ComfyUI 노드 계약이 올바르지 않아요.");
        workflow[id] = {
          class_type: node.class_type,
          inputs: { ...record(node.inputs) },
        };
      }
      const safeModelName = (raw: string): string => {
        const trimmed = raw.trim();
        if (
          !/^[A-Za-z0-9][A-Za-z0-9_.-]{0,198}$/u.test(trimmed) ||
          trimmed.includes("..")
        )
          throw new Error(
            "모델 파일명에는 경로 구분자(/, \\, ..)나 특수문자를 넣을 수 없어요."
          );
        return trimmed;
      };
      if (workflow["1"]?.class_type === "UNETLoader") {
        if (params.wanUnetOverride?.trim()) {
          workflow["1"].inputs.unet_name = safeModelName(
            params.wanUnetOverride
          );
        }
      } else if (params.checkpointOverride?.trim() && workflow["1"]) {
        workflow["1"].inputs.ckpt_name = safeModelName(
          params.checkpointOverride
        );
      }
      assertGenerativeAiOn();
      submitted = true;
      promptId = await withRuntimeResponse(
        fetchImpl,
        `${base}/prompt`,
        {
          method: "POST",
          headers: isolatedRuntimeHeaders(params.bearerToken, true),
          body: JSON.stringify({
            client_id: crypto.randomUUID(),
            prompt: workflow,
          }),
        },
        async (response) => {
          requireRuntimeSuccess(response);
          const body = record(await readRuntimeJson(response));
          if (
            typeof body.prompt_id !== "string" ||
            !body.prompt_id ||
            body.prompt_id.length > 200
          )
            throw new Error(
              "ComfyUI가 작업 식별자를 반환하지 않았어요. 재제출 전에 서버 대기열을 확인해 주세요."
            );
          return body.prompt_id;
        },
        params.signal
      );
      params.onPromptAccepted?.(promptId);
    }
    for (let attempt = 0; attempt < attempts; attempt += 1) {
      const output = await withRuntimeResponse(
        fetchImpl,
        `${base}/history/${encodeURIComponent(promptId)}`,
        {
          headers: isolatedRuntimeHeaders(params.bearerToken),
        },
        async (response) => {
          requireRuntimeSuccess(response);
          const history = record(await readRuntimeJson(response));
          const entry = record(history[promptId]);
          if (record(entry.status).status_str === "error")
            throw new Error(
              "ComfyUI 작업 실행이 실패했어요. 서버 작업 기록을 확인해 주세요."
            );
          for (const value of Object.values(record(entry.outputs))) {
            const outObj = record(value);
            const candidates = [outObj.videos, outObj.gifs, outObj.images];
            for (const group of candidates) {
              if (!Array.isArray(group)) continue;
              for (const item of group) {
                const data = record(item);
                if (
                  typeof data.filename === "string" &&
                  data.filename.length > 0 &&
                  data.filename.length <= 512
                ) {
                  return {
                    filename: data.filename,
                    subfolder:
                      typeof data.subfolder === "string"
                        ? data.subfolder.slice(0, 1024)
                        : "",
                    type: data.type === "temp" ? "temp" : "output",
                  };
                }
              }
            }
          }
          return null;
        },
        params.signal
      );
      if (output) {
        const asset = await withRuntimeResponse(
          fetchImpl,
          `${base}/view?${new URLSearchParams(output).toString()}`,
          {
            headers: isolatedRuntimeHeaders(params.bearerToken),
          },
          async (response) => {
            requireRuntimeSuccess(response);
            const mime =
              response.headers.get("content-type")?.split(";")[0]?.trim() ?? "";
            if (["video/webm", "video/mp4"].includes(mime)) {
              return {
                kind: "video" as const,
                bytes: await readRuntimeBytes(
                  response,
                  SCENARIO_RUNTIME_LIMITS.videoBytes
                ),
                mime,
              };
            }
            if (!["image/png", "image/jpeg", "image/webp"].includes(mime))
              throw new Error(
                "ComfyUI 결과가 지원되는 PNG·JPEG·WebP·WebM·MP4 형식이 아니에요."
              );
            return {
              kind: "image" as const,
              bytes: await readRuntimeBytes(
                response,
                SCENARIO_RUNTIME_LIMITS.imageBytes
              ),
              mime,
            };
          },
          params.signal
        );
        params.signal?.throwIfAborted();
        if (asset.kind === "video") {
          const videoObjectUrl = await validatedScenarioVideo(
            asset.bytes,
            asset.mime,
            params.signal
          );
          return {
            ok: true,
            status: "complete-video",
            promptId,
            videoObjectUrl,
            contentType: asset.mime,
            byteLength: asset.bytes.length,
          };
        }
        const imageDataUrl = await validatedScenarioImage(
          asset.bytes,
          asset.mime,
          params.signal
        );
        return { ok: true, status: "complete", promptId, imageDataUrl };
      }
      if (attempt + 1 < attempts)
        await waitForRuntimePoll(waitMs, params.signal);
    }
    return { ok: true, status: "pending", promptId };
  } catch (error) {
    return {
      ...runtimeFailure(
        error,
        "ComfyUI 작업을 확인하지 못했어요. 같은 작업 번호로 다시 조회할 수 있어요."
      ),
      ...(promptId ? { promptId } : {}),
      // 꺼 두어서 막힌 요청은 나가지 않았다. «접수 미확인» 영수증을 남기면 다음 접수까지 막는다.
      submitted: submitted && !isGenerativeAiOffError(error),
    };
  }
}
