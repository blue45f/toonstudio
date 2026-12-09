import { emptyStudioComicWorldDocument, type StudioComicWorldDocument, type StudioComicWorldPlace } from "@toonstudio/contracts/studio-comic-world";
import { describe, expect, it } from "vitest";

import { normalizeComicWorldDocument } from "./me-comic-world-normalize";

const before = "2026-12-08T00:00:00.000Z";
const now = "2026-12-09T00:00:00.000Z";
const place: StudioComicWorldPlace = { id: "station", instanceId: "old-instance", name: "달빛역", aliases: ["역"], description: "파란 기둥", visualAnchors: [], referenceImage: null, rightsStatus: "allowed", canSendToExternalProvider: true, active: true, locked: true, revision: 7, createdAt: before, updatedAt: before };
const document: StudioComicWorldDocument = { version: 1, places: [place], rules: [] };

describe("서버 장소 정본 메타데이터", () => {
  it("신규 장소는 입력의 시각·버전·인스턴스를 사용하지 않는다", () => {
    const result = normalizeComicWorldDocument(document, emptyStudioComicWorldDocument(), now, () => "new-instance");
    expect(result.places[0]).toEqual({ ...place, instanceId: "new-instance", revision: 1, createdAt: now, updatedAt: now });
    expect(place.revision).toBe(7);
  });
  it("본문이 같으면 위조한 메타데이터와 객체 키 순서에도 기존 메타데이터를 유지한다", () => {
    const reordered = Object.fromEntries(Object.entries({ ...place, instanceId: "spoofed", revision: 999, createdAt: now, updatedAt: now }).reverse());
    const requested = { ...document, places: [reordered as unknown as StudioComicWorldPlace] };
    expect(normalizeComicWorldDocument(requested, document, now).places[0]).toEqual(place);
  });
  it.each([
    { name: "새 이름" }, { active: false }, { locked: false }, { referenceImage: "/new.png" },
    { rightsStatus: "blocked" as const, canSendToExternalProvider: false },
  ])("내용·활성·잠금·이미지·권리 변경은 장소 버전을 한 번 올린다", (patch) => {
    const result = normalizeComicWorldDocument({ ...document, places: [{ ...place, ...patch }] }, document, now);
    expect(result.places[0]).toEqual({ ...place, ...patch, revision: 8, updatedAt: now });
    expect(document.places[0]).toEqual(place);
  });
  it("잠긴 장소도 권리를 철회할 수 있고 다른 장소·규칙은 바꾸지 않는다", () => {
    const second = { ...place, id: "library", instanceId: "library-instance", name: "도서관" };
    const previous: StudioComicWorldDocument = { ...document, places: [place, second], rules: [{ id: "moon", text: "두 개의 달", active: true }] };
    const result = normalizeComicWorldDocument({ ...previous, places: [{ ...place, rightsStatus: "blocked", canSendToExternalProvider: false }, second] }, previous, now);
    expect(result.places[0]).toMatchObject({ locked: true, rightsStatus: "blocked", revision: 8 });
    expect(result.places[1]).toEqual(second);
    expect(result.rules).toEqual(previous.rules);
  });
  it("삭제한 ID를 복원해도 이전 snapshot과 다른 인스턴스로 만든다", () => {
    const removed = normalizeComicWorldDocument(emptyStudioComicWorldDocument(), document, now);
    const restored = normalizeComicWorldDocument(document, removed, now, () => "restored-instance");
    expect(restored.places[0]).toMatchObject({ id: place.id, revision: 1, instanceId: "restored-instance" });
    expect(restored.places[0]?.instanceId).not.toBe(place.instanceId);
  });
  it("장소 버전 상한을 넘기는 변경은 정본을 바꾸지 않는다", () => {
    const maximum = { ...place, revision: 2_147_483_647 };
    expect(() => normalizeComicWorldDocument({ ...document, places: [{ ...maximum, name: "변경" }] }, { ...document, places: [maximum] }, now)).toThrow("버전 상한");
    expect(normalizeComicWorldDocument({ ...document, places: [maximum] }, { ...document, places: [maximum] }, now).places[0]).toEqual(maximum);
  });
});
