import type { VoiceCoachLocale, VoiceCoachPersona } from "./voice-coach-types";

export const GEMINI_LIVE_DEFAULT_MODEL = "models/gemini-live-2.5-flash";
export const GEMINI_LIVE_EPHEMERAL_WS_ENDPOINT =
  "wss://generativelanguage.googleapis.com/ws/google.ai.generativelanguage.v1alpha.GenerativeService.BidiGenerateContentConstrained";
export const GEMINI_LIVE_DEFAULT_LOCAL_PROXY_URL = "ws://127.0.0.1:8787/gemini-live";
export const GEMINI_LIVE_DIRECTOR_TOOL_NAMES = Object.freeze([
  "adjust_camera_angle",
  "tighten_dialogue",
  "toggle_9x16_safe_zone",
  "add_review_pin",
] as const);

export type GeminiLiveDirectorToolName = (typeof GEMINI_LIVE_DIRECTOR_TOOL_NAMES)[number];
export type GeminiLiveBridgeTransport = "local-proxy" | "ephemeral-token";

export interface GeminiLiveFunctionDeclaration {
  readonly name: GeminiLiveDirectorToolName;
  readonly description: string;
  readonly parameters: { readonly type: "OBJECT"; readonly properties: Readonly<Record<string, Readonly<Record<string, unknown>>>>; readonly required: readonly string[] };
}

export interface GeminiLiveSetupMessage {
  readonly setup: {
    readonly model: string;
    readonly generationConfig: {
      readonly responseModalities: readonly ["AUDIO"];
      readonly speechConfig: { readonly voiceConfig: { readonly prebuiltVoiceConfig: { readonly voiceName: string } } };
    };
    readonly systemInstruction: { readonly parts: readonly [{ readonly text: string }] };
    readonly tools: readonly [{ readonly functionDeclarations: readonly GeminiLiveFunctionDeclaration[] }];
  };
}

export interface GeminiLiveAudioChunk { readonly mimeType: string; readonly base64Data: string; readonly estimatedBytes: number; }
export interface GeminiLiveToolCallItem { readonly id: string; readonly name: string; readonly args: Readonly<Record<string, unknown>>; readonly isKnownDirectorTool: boolean; }

export type GeminiLiveParsedServerEvent =
  | { readonly kind: "setup-complete" }
  | { readonly kind: "model-turn"; readonly text: string; readonly audioChunks: readonly GeminiLiveAudioChunk[]; readonly turnComplete: boolean; readonly interrupted: boolean }
  | { readonly kind: "tool-call"; readonly calls: readonly GeminiLiveToolCallItem[] }
  | { readonly kind: "unknown"; readonly keys: readonly string[] }
  | { readonly kind: "invalid"; readonly errorCode: "invalid-json" | "invalid-payload" };

export interface GeminiLiveBridgeConfig {
  readonly transport: GeminiLiveBridgeTransport;
  readonly model: string;
  readonly websocketUrl: string | null;
  readonly readyToConnect: boolean;
  readonly permanentKeyRejected: boolean;
  readonly securityGuidance: string;
  readonly cspStatus: {
    readonly directWssAllowedInCurrentCsp: false;
    readonly allowedHttpsRestOrigin: "https://generativelanguage.googleapis.com";
    readonly summary: string;
  };
}

const PERMANENT_GEMINI_KEY_RE = /\bAIza[0-9A-Za-z_-]{10,}/u;
const PERSONA_VOICE_MAP: Readonly<Record<VoiceCoachPersona, string>> = Object.freeze({
  "warm-mentor": "Aoede",
  director: "Fenrir",
  "calm-assistant": "Kore",
});
const isRecord = (value: unknown): value is Record<string, unknown> => Boolean(value) && typeof value === "object" && !Array.isArray(value);

function buildDirectorSystemInstruction(persona: VoiceCoachPersona, locale: VoiceCoachLocale): string {
  if (locale === "en") {
    const style = persona === "director"
      ? "Speak in concise, rhythmic story-director cues focused on framing and pacing."
      : persona === "calm-assistant"
        ? "Keep cues calm, minimal, and focused on canvas safety and continuity checks."
        : "Guide the creator warmly with short breathing pauses while protecting drawing focus.";
    return `You are the hands-free ToonStudio Webtoon Director connected over Gemini Live (BidiGenerateContent). ${style} Never overwrite artwork silently; emit declared tool calls only when requested.`;
  }
  const styleKo = persona === "director"
    ? "컷 구도와 세로 스크롤 호흡 중심으로 또렷하고 간결하게 연출 지시를 전하세요."
    : persona === "calm-assistant"
      ? "몰입을 방해하지 않도록 차분하고 짧은 문장으로 안전 영역과 검수 포인트만 안내하세요."
      : "작가의 작업 리듬을 존중하며 따뜻한 호흡과 짧은 한국어 문장으로 핸즈프리 연출을 도와주세요.";
  return `당신은 ToonStudio 웹툰 작업실의 핸즈프리 Gemini Live(BidiGenerateContent) 연출 디렉터입니다. ${styleKo} 원고를 임의로 덮어쓰지 말고, 작가가 요청할 때만 선언된 도구(adjust_camera_angle, tighten_dialogue, toggle_9x16_safe_zone, add_review_pin)를 호출하세요.`;
}

function buildDirectorTools(locale: VoiceCoachLocale): readonly GeminiLiveFunctionDeclaration[] {
  const ko = locale === "ko";
  return Object.freeze([
    Object.freeze({
      name: "adjust_camera_angle",
      description: ko ? "현재 컷 또는 3D 무대의 카메라 샷과 각도를 조정합니다." : "Adjust active panel or 3D stage camera shot and angles.",
      parameters: { type: "OBJECT" as const, properties: { shotType: { type: "STRING", enum: ["close-up", "medium", "wide", "low-angle", "high-angle", "dutch-tilt"] }, pitchDeg: { type: "NUMBER" }, yawDeg: { type: "NUMBER" }, reason: { type: "STRING" } }, required: ["shotType"] },
    }),
    Object.freeze({
      name: "tighten_dialogue",
      description: ko ? "모바일 세로 스크롤 가독성에 맞춰 말풍선 대사 글자 수를 다듬습니다." : "Tighten speech balloon dialogue length for mobile readability.",
      parameters: { type: "OBJECT" as const, properties: { panelId: { type: "STRING" }, maxChars: { type: "INTEGER" }, preserveHonorific: { type: "BOOLEAN" } }, required: ["panelId", "maxChars"] },
    }),
    Object.freeze({
      name: "toggle_9x16_safe_zone",
      description: ko ? "숏폼 예고편 및 모바일 미리보기용 9:16 안전 영역 오버레이를 켜거나 끕니다." : "Toggle the 9:16 vertical safe-zone guide overlay.",
      parameters: { type: "OBJECT" as const, properties: { enabled: { type: "BOOLEAN" }, platformPreset: { type: "STRING", enum: ["naver", "kakao", "shorts-9x16"] } }, required: ["enabled"] },
    }),
    Object.freeze({
      name: "add_review_pin",
      description: ko ? "특정 컷에 구도·대사·연속성 검수 메모 핀을 남깁니다." : "Place a non-destructive review pin on a target panel.",
      parameters: { type: "OBJECT" as const, properties: { panelIndex: { type: "INTEGER" }, category: { type: "STRING", enum: ["composition", "dialogue", "continuity", "lighting"] }, note: { type: "STRING" } }, required: ["panelIndex", "category", "note"] },
    }),
  ]);
}

/** Gemini Live API(`BidiGenerateContent`) 초기 핸드셰이크 `setup` JSON 페이로드를 생성한다. */
export function buildGeminiLiveSetupMessage(options: { readonly model?: string; readonly persona?: VoiceCoachPersona; readonly locale?: VoiceCoachLocale; readonly voiceName?: string } = {}): GeminiLiveSetupMessage {
  const persona = options.persona ?? "director";
  const locale = options.locale ?? "ko";
  const rawModel = options.model?.trim() || GEMINI_LIVE_DEFAULT_MODEL;
  const model = rawModel.startsWith("models/") ? rawModel : `models/${rawModel}`;
  const voiceName = options.voiceName?.trim() || PERSONA_VOICE_MAP[persona];
  return Object.freeze({
    setup: {
      model,
      generationConfig: { responseModalities: ["AUDIO"] as const, speechConfig: { voiceConfig: { prebuiltVoiceConfig: { voiceName } } } },
      systemInstruction: { parts: [{ text: buildDirectorSystemInstruction(persona, locale) }] as const },
      tools: [{ functionDeclarations: buildDirectorTools(locale) }] as const,
    },
  });
}

/** Gemini Live WebSocket 서버 메시지(`setupComplete`, `serverContent.modelTurn`, `toolCall.functionCalls`)를 안전하게 파싱한다. */
export function parseGeminiLiveServerEvent(input: string | unknown): GeminiLiveParsedServerEvent {
  let payload: unknown = input;
  if (typeof input === "string") {
    try { payload = JSON.parse(input); } catch { return Object.freeze({ kind: "invalid", errorCode: "invalid-json" }); }
  }
  if (!isRecord(payload)) return Object.freeze({ kind: "invalid", errorCode: "invalid-payload" });
  if ("setupComplete" in payload) return Object.freeze({ kind: "setup-complete" });

  if (isRecord(payload.toolCall) && Array.isArray(payload.toolCall.functionCalls)) {
    const knownSet = new Set<string>(GEMINI_LIVE_DIRECTOR_TOOL_NAMES);
    const calls = payload.toolCall.functionCalls
      .filter(isRecord)
      .map((item, idx): GeminiLiveToolCallItem => {
        const name = typeof item.name === "string" ? item.name.trim() : "";
        const id = typeof item.id === "string" && item.id.trim() ? item.id.trim() : `call-${idx + 1}`;
        const args = isRecord(item.args) ? Object.freeze({ ...item.args }) : Object.freeze({});
        return Object.freeze({ id, name, args, isKnownDirectorTool: knownSet.has(name) });
      })
      .filter((call) => call.name.length > 0);
    return Object.freeze({ kind: "tool-call", calls: Object.freeze(calls) });
  }

  if (isRecord(payload.serverContent)) {
    const sc = payload.serverContent;
    const modelTurn = isRecord(sc.modelTurn) ? sc.modelTurn : null;
    const parts = modelTurn && Array.isArray(modelTurn.parts) ? modelTurn.parts : [];
    const textParts: string[] = [];
    const audioChunks: GeminiLiveAudioChunk[] = [];
    for (const part of parts) {
      if (!isRecord(part)) continue;
      if (typeof part.text === "string" && part.text.length > 0) textParts.push(part.text);
      if (isRecord(part.inlineData) && typeof part.inlineData.data === "string") {
        audioChunks.push(Object.freeze({
          mimeType: typeof part.inlineData.mimeType === "string" ? part.inlineData.mimeType : "audio/pcm",
          base64Data: part.inlineData.data,
          estimatedBytes: Math.floor((part.inlineData.data.length * 3) / 4),
        }));
      }
    }
    if (modelTurn || typeof sc.turnComplete === "boolean" || typeof sc.interrupted === "boolean") {
      return Object.freeze({ kind: "model-turn", text: textParts.join("").trim(), audioChunks: Object.freeze(audioChunks), turnComplete: sc.turnComplete === true, interrupted: sc.interrupted === true });
    }
  }
  return Object.freeze({ kind: "unknown", keys: Object.freeze(Object.keys(payload)) });
}

/**
 * 브라우저용 Gemini Live WebSocket 브리지 구성을 생성한다.
 * 영구 API 키(`AIza...`)는 브라우저 쿼리에 넣지 못하도록 거부하고, 로컬 프록시 또는 단기 Ephemeral Token과 현재 CSP 상태를 정직하게 알린다.
 */
export function createGeminiLiveBridgeConfig(options: {
  readonly transport?: GeminiLiveBridgeTransport;
  readonly localProxyUrl?: string;
  readonly ephemeralToken?: string;
  readonly model?: string;
  readonly locale?: VoiceCoachLocale;
} = {}): GeminiLiveBridgeConfig {
  const transport = options.transport ?? "local-proxy";
  const locale = options.locale ?? "ko";
  const model = options.model?.trim() || GEMINI_LIVE_DEFAULT_MODEL;
  const cspStatus = Object.freeze({
    directWssAllowedInCurrentCsp: false as const,
    allowedHttpsRestOrigin: "https://generativelanguage.googleapis.com" as const,
    summary: locale === "ko"
      ? "현재 운영 CSP(connect-src)는 REST(https://generativelanguage.googleapis.com)만 허용하며 직접 wss://generativelanguage.googleapis.com 연결은 포함하지 않아요. 브라우저에서는 로컬·서버 프록시를 경유하거나 CSP에 wss 출처를 별도 허용한 뒤 단기 Ephemeral Token으로 연결하세요."
      : "Current production CSP connect-src allows HTTPS REST (https://generativelanguage.googleapis.com) only and omits direct wss://generativelanguage.googleapis.com. Route through a local/server WebSocket proxy or add the wss origin before using short-lived ephemeral tokens.",
  });

  if (transport === "local-proxy") {
    const candidate = options.localProxyUrl?.trim() || GEMINI_LIVE_DEFAULT_LOCAL_PROXY_URL;
    let websocketUrl: string | null = null;
    try {
      const parsed = new URL(candidate);
      if (parsed.protocol === "ws:" || parsed.protocol === "wss:") websocketUrl = parsed.toString();
    } catch { websocketUrl = null; }
    return Object.freeze({
      transport, model, websocketUrl, readyToConnect: websocketUrl !== null, permanentKeyRejected: false, cspStatus,
      securityGuidance: locale === "ko"
        ? "영구 GEMINI_API_KEY는 로컬·서버 프록시 프로세스에만 보관하고 브라우저에는 노출하지 않아요."
        : "Keep permanent GEMINI_API_KEY strictly on the local/server proxy and never expose it to the browser.",
    });
  }

  const token = options.ephemeralToken?.trim() ?? "";
  if (PERMANENT_GEMINI_KEY_RE.test(token)) {
    return Object.freeze({
      transport, model, websocketUrl: null, readyToConnect: false, permanentKeyRejected: true, cspStatus,
      securityGuidance: locale === "ko"
        ? "영구 API 키(AIza...)는 브라우저 WebSocket에 직접 넣을 수 없어요. 서버에서 발급한 단기 Ephemeral Token(auth_tokens)만 허용해요."
        : "Permanent API keys (AIza...) are rejected for browser WebSockets. Mint a short-lived server ephemeral token (auth_tokens) instead.",
    });
  }
  const hasToken = token.length > 0;
  return Object.freeze({
    transport, model,
    websocketUrl: hasToken ? `${GEMINI_LIVE_EPHEMERAL_WS_ENDPOINT}?access_token=${encodeURIComponent(token)}` : null,
    readyToConnect: hasToken, permanentKeyRejected: false, cspStatus,
    securityGuidance: locale === "ko"
      ? "브라우저 직접 연결에는 서버가 발급한 단기 Ephemeral Token만 사용하세요(영구 키 직접 사용 금지)."
      : "Use only a server-minted short-lived ephemeral token for direct browser sockets; never embed permanent keys.",
  });
}
