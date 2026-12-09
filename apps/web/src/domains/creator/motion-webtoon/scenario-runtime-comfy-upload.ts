import {
  inspectComfyInputRasterBytes,
  normalizeComfyUploadFileName,
  parseComfyUploadResponsePayload,
  type ComfyInputRasterMime,
} from "@toonstudio/contracts/scenario-node-pipeline";

import {
  isolatedRuntimeHeaders,
  readRuntimeJson,
  requireRuntimeSuccess,
  runtimeFailure,
  sanitizeEndpointUrl,
  SCENARIO_RUNTIME_LIMITS,
  withRuntimeResponse,
  type ScenarioFetchFn,
} from "./scenario-runtime-http";
import { validatedScenarioImage } from "./scenario-runtime-media";

export type ScenarioComfyUploadSource =
  | { readonly kind: "file"; readonly file: File }
  | {
      readonly kind: "data-url";
      readonly dataUrl: string;
      readonly suggestedFileName: string;
    };

export type ScenarioComfyUploadResult =
  | {
      readonly ok: true;
      readonly savedName: string;
      readonly mime: ComfyInputRasterMime;
      readonly width: number;
      readonly height: number;
      readonly byteLength: number;
    }
  | {
      readonly ok: false;
      readonly reasonKo: string;
    };

export function decodeScenarioImageDataUrl(
  dataUrl: string
): Uint8Array<ArrayBuffer> {
  const trimmed = dataUrl.trim();
  const match = /^data:image\/(?:png|jpeg|webp);base64,([A-Za-z0-9+/=]+)$/u.exec(
    trimmed
  );
  if (!match?.[1]) {
    throw new Error("유효한 PNG·JPEG·WebP 데이터 URL이 아니에요.");
  }
  const b64 = match[1];
  const estimatedBytes = Math.floor((b64.length * 3) / 4);
  if (
    estimatedBytes < 1 ||
    estimatedBytes > SCENARIO_RUNTIME_LIMITS.imageBytes
  ) {
    throw new Error("업로드 이미지는 16MB 이하의 파일만 허용돼요.");
  }
  let binary: string;
  try {
    binary = atob(b64);
  } catch {
    throw new Error("이미지 Base64 데이터를 복원하지 못했어요.");
  }
  if (binary.length < 1 || binary.length > SCENARIO_RUNTIME_LIMITS.imageBytes) {
    throw new Error("업로드 이미지는 16MB 이하의 파일만 허용돼요.");
  }
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    out[i] = binary.charCodeAt(i);
  }
  return out;
}

export async function uploadLiveComfyInputImage(
  params: {
    readonly comfyUiUrl: string;
    readonly bearerToken: string;
    readonly source: ScenarioComfyUploadSource;
    readonly overwrite?: boolean;
    readonly uniqueTag?: string;
    readonly signal?: AbortSignal;
  },
  fetchImpl: ScenarioFetchFn = (url, init) => fetch(url, init)
): Promise<ScenarioComfyUploadResult> {
  const base = sanitizeEndpointUrl(params.comfyUiUrl);
  if (!base) {
    return {
      ok: false,
      reasonKo: "유효한 ComfyUI 서버 주소를 먼저 입력해 주세요.",
    };
  }

  try {
    params.signal?.throwIfAborted();
    let bytes: Uint8Array<ArrayBuffer>;
    let rawName: string;

    if (params.source.kind === "file") {
      const { file } = params.source;
      if (file.size < 1 || file.size > SCENARIO_RUNTIME_LIMITS.imageBytes) {
        throw new Error("업로드 이미지는 16MB 이하의 파일만 허용돼요.");
      }
      bytes = new Uint8Array(await file.arrayBuffer());
      rawName = file.name || "studio_input.png";
    } else {
      bytes = decodeScenarioImageDataUrl(params.source.dataUrl);
      rawName = params.source.suggestedFileName || "rendered_conti.png";
    }

    params.signal?.throwIfAborted();
    const inspected = inspectComfyInputRasterBytes(bytes);
    await validatedScenarioImage(bytes, inspected.mime, params.signal);
    params.signal?.throwIfAborted();

    const uploadFileName = normalizeComfyUploadFileName(
      rawName,
      inspected.mime,
      params.uniqueTag ?? crypto.randomUUID().slice(0, 8)
    );

    const form = new FormData();
    form.append(
      "image",
      new Blob([bytes], { type: inspected.mime }),
      uploadFileName
    );
    form.append("type", "input");
    form.append("overwrite", params.overwrite ? "true" : "false");

    const savedName = await withRuntimeResponse(
      fetchImpl,
      `${base}/upload/image`,
      {
        method: "POST",
        headers: isolatedRuntimeHeaders(params.bearerToken, false),
        body: form,
      },
      async (response) => {
        requireRuntimeSuccess(response);
        const payload = await readRuntimeJson(response);
        return parseComfyUploadResponsePayload(payload);
      },
      params.signal
    );

    params.signal?.throwIfAborted();
    return {
      ok: true,
      savedName,
      mime: inspected.mime,
      width: inspected.width,
      height: inspected.height,
      byteLength: bytes.byteLength,
    };
  } catch (error) {
    return runtimeFailure(
      error,
      "ComfyUI 서버로 입력 이미지를 업로드하지 못했어요."
    );
  }
}
