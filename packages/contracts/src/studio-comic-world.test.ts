import { describe, expect, it } from "vitest";

import {
  COMIC_WORLD_REFERENCE_MAX_CHARS,
  SaveStudioComicWorldSchema,
  StudioComicWorldDocumentSchema,
  StudioComicWorldPlaceSchema,
  canSendStudioComicWorldPlace,
  emptyStudioComicWorldDocument,
  type StudioComicWorldPlace,
} from "./studio-comic-world";

const place: StudioComicWorldPlace = {
  id: "station", instanceId: "local-station", name: "달빛역", aliases: ["역"], description: "푸른 기둥이 있는 작은 역",
  visualAnchors: ["왼쪽의 시계탑"], referenceImage: null, rightsStatus: "allowed", canSendToExternalProvider: true,
  active: true, locked: false, revision: 1, createdAt: "2026-12-09T00:00:00.000Z", updatedAt: "2026-12-09T00:00:00.000Z",
};
const document = { ...emptyStudioComicWorldDocument(), places: [place], rules: [{ id: "moon", text: "밤에는 달이 두 개 보인다.", active: true }] };

describe("세계관 계정 자료실 공용 계약", () => {
  it("독립 빈 문서·명시 계정·최초 생성 버전을 받으며 원문을 보존한다", () => {
    expect(StudioComicWorldDocumentSchema.parse(emptyStudioComicWorldDocument())).toEqual({ version: 1, places: [], rules: [] });
    expect(SaveStudioComicWorldSchema.parse({ expectedOwnerId: "owner-a", baseRevision: 0, document }).document).toEqual(document);
    expect(StudioComicWorldPlaceSchema.parse({ ...place, name: "😀".repeat(80) }).name).toHaveLength(160);
  });

  it("활성·잠금 기본값은 외부 전송 권한을 대신 부여하지 않는다", () => {
    const parsed = StudioComicWorldPlaceSchema.parse({ ...place, active: undefined, locked: undefined, referenceImage: undefined, rightsStatus: "review_required", canSendToExternalProvider: false });
    expect(parsed).toMatchObject({ active: true, locked: false, referenceImage: null });
    expect(canSendStudioComicWorldPlace(parsed)).toBe(false);
    expect(canSendStudioComicWorldPlace({ ...place, locked: true })).toBe(true);
    for (const patch of [{ active: false }, { rightsStatus: "blocked" as const }, { canSendToExternalProvider: false }]) {
      expect(canSendStudioComicWorldPlace({ ...place, locked: true, ...patch })).toBe(false);
    }
    expect(StudioComicWorldPlaceSchema.safeParse({ ...place, rightsStatus: undefined }).success).toBe(false);
    expect(StudioComicWorldPlaceSchema.safeParse({ ...place, canSendToExternalProvider: undefined }).success).toBe(false);
  });

  it.each(["blocked", "review_required"])("권리 상태 %s에서 외부 전송 동의가 켜진 모순을 거절한다", (rightsStatus) => {
    expect(StudioComicWorldPlaceSchema.safeParse({ ...place, rightsStatus }).success).toBe(false);
    expect(StudioComicWorldPlaceSchema.safeParse({ ...place, rightsStatus, canSendToExternalProvider: false }).success).toBe(true);
  });

  it.each(["blob:https://example.test/local", "javascript:alert(1)", "data:image/svg+xml;base64,PHN2Zz4=", "//example.test/image.png", "https://name:password@example.test/image.png"])("영속 자료실에 임시·실행·자격 증명 주소를 저장하지 않는다: %s", (referenceImage) => {
    expect(StudioComicWorldPlaceSchema.safeParse({ ...place, referenceImage }).success).toBe(false);
  });
  it.each(["/assets/station.webp", "https://example.test/station.png", "data:image/png;base64,aGVsbG8="])("이동 가능한 이미지 주소를 보존한다: %s", (referenceImage) => {
    expect(StudioComicWorldPlaceSchema.parse({ ...place, referenceImage }).referenceImage).toBe(referenceImage);
  });

  it("중복 장소·인스턴스·규칙 ID를 거절하고 서로 다른 장소의 동음 별칭은 보존한다", () => {
    for (const duplicate of [place, { ...place, id: "other" }]) {
      expect(StudioComicWorldDocumentSchema.safeParse({ ...document, places: [place, duplicate] }).success).toBe(false);
    }
    expect(StudioComicWorldDocumentSchema.safeParse({ ...document, rules: [document.rules[0], document.rules[0]] }).success).toBe(false);
    expect(StudioComicWorldPlaceSchema.safeParse({ ...place, aliases: ["HOME", " home "] }).success).toBe(false);
    expect(StudioComicWorldDocumentSchema.parse({ ...document, places: [place, { ...place, id: "other", instanceId: "other-instance" }] }).places).toHaveLength(2);
  });

  it("컬렉션·문자·이미지·전체 UTF-8 크기 상한과 CAS를 검사한다", () => {
    expect(StudioComicWorldDocumentSchema.safeParse({ ...document, places: Array.from({ length: 65 }, (_, index) => ({ ...place, id: `place-${index}`, instanceId: `instance-${index}` })) }).success).toBe(false);
    expect(StudioComicWorldDocumentSchema.safeParse({ ...document, rules: Array.from({ length: 33 }, (_, index) => ({ id: `rule-${index}`, text: "규칙", active: true })) }).success).toBe(false);
    for (const patch of [{ name: "가".repeat(81) }, { aliases: Array.from({ length: 9 }, (_, i) => `별칭 ${i}`) }, { description: "가".repeat(4_001) }, { visualAnchors: ["가".repeat(161)] }, { visualAnchors: Array.from({ length: 17 }, () => "고정 요소") }, { referenceImage: "data:image/png;base64," + "a".repeat(COMIC_WORLD_REFERENCE_MAX_CHARS) }]) {
      expect(StudioComicWorldPlaceSchema.safeParse({ ...place, ...patch }).success).toBe(false);
    }
    const large = "data:image/png;base64," + "a".repeat(1_048_576);
    expect(StudioComicWorldDocumentSchema.safeParse({ ...document, places: Array.from({ length: 8 }, (_, i) => ({ ...place, id: `place-${i}`, instanceId: `instance-${i}`, referenceImage: large })) }).success).toBe(false);
    for (const extra of [{ baseRevision: -1 }, { baseRevision: "1" }, { baseRevision: 2_147_483_647 }, { expectedOwnerId: undefined }, { userId: "other" }]) {
      expect(SaveStudioComicWorldSchema.safeParse({ expectedOwnerId: "owner-a", baseRevision: 1, document, ...extra }).success).toBe(false);
    }
  });
});
