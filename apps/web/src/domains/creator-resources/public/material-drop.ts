/**
 * 리서치 소재 전달 계약(`toonstudio.material-drop.v1`)의 공개 교차-도메인 경계.
 * 스튜디오 생성 흐름(`/studio/new`)이 리서치 도메인 내부 모듈을 직접 참조하지 않고
 * 이 공개 모듈을 통해 참고 자료를 안전하게 읽고 소비한다.
 */
import {
  MATERIAL_DROP_KEY,
  readMaterialDrop,
} from "../material-discovery/material-search-ux";

export { MATERIAL_DROP_KEY, readMaterialDrop };

export interface MaterialDropPayload {
  readonly schema: "toonstudio.material-drop.v1";
  readonly id: string;
  readonly provider: string;
  readonly kind: string;
  readonly title: string;
  readonly sourceUrl?: string;
  readonly thumbnailUrl?: string;
  readonly tags: readonly string[];
}

function safeDisplayUrl(value: unknown): string | undefined {
  if (typeof value !== "string") return undefined;
  const trimmed = value.trim();
  if (!trimmed || trimmed.length > 512) return undefined;
  if (trimmed.startsWith("/") && !trimmed.startsWith("//")) return trimmed;
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === "https:" || parsed.protocol === "http:" ? parsed.toString() : undefined;
  } catch {
    return undefined;
  }
}

export function parseMaterialDrop(raw: string | null): MaterialDropPayload | null {
  if (!raw || raw.length > 8192) return null;
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return null;
    const record = parsed as Record<string, unknown>;
    if (record.schema !== MATERIAL_DROP_KEY) return null;
    const id = typeof record.id === "string" ? record.id.trim() : "";
    const title = typeof record.title === "string" ? record.title.trim() : "";
    if (!id || !title) return null;
    const provider = typeof record.provider === "string" && record.provider.trim()
      ? record.provider.trim()
      : "research";
    const kind = typeof record.kind === "string" && record.kind.trim()
      ? record.kind.trim()
      : "reference";
    const tags = Array.isArray(record.tags)
      ? record.tags
        .filter((item): item is string => typeof item === "string" && item.trim().length > 0)
        .map((item) => item.trim())
        .slice(0, 8)
      : [];
    return Object.freeze({
      schema: MATERIAL_DROP_KEY,
      id,
      provider,
      kind,
      title: title.slice(0, 120),
      sourceUrl: safeDisplayUrl(record.sourceUrl),
      thumbnailUrl: safeDisplayUrl(record.thumbnailUrl),
      tags: Object.freeze(tags),
    });
  } catch {
    return null;
  }
}

export function clearMaterialDrop(): void {
  try {
    if (typeof window !== "undefined") {
      window.sessionStorage.removeItem(MATERIAL_DROP_KEY);
    }
  } catch {
    // 저장소 접근이 제한된 환경에서는 무시한다.
  }
}
