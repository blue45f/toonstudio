/**
 * 3D 펜선 식별자(획 · 짝 · 레이어). 브라우저의 보안 난수만 쓴다. 보안 난수가 없으면 null 을 돌려주고, 부른 쪽이
 * 알림을 띄운 뒤 아무것도 저장하지 않는다(예측 가능한 난수로 식별자를 만들지 않는다).
 */
export type CharacterSurfaceInkIdKind = "ink" | "layer";

export function createCharacterSurfaceInkId(kind: CharacterSurfaceInkIdKind = "ink"): string | null {
  try {
    const random = globalThis.crypto;
    if (typeof random?.randomUUID === "function") return `${kind}:${random.randomUUID()}`;
    if (typeof random?.getRandomValues !== "function") return null;
    const bytes = random.getRandomValues(new Uint8Array(16));
    return `${kind}:${Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("")}`;
  } catch {
    return null;
  }
}
