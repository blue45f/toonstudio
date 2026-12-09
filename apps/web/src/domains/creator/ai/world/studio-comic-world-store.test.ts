// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { deviceKey, records } from "../../planning/__tests__/planning-device-database";
import { browserStudioComicWorldStore, emptyStudioComicWorldLocalSnapshot, studioComicWorldStorageKey } from "./studio-comic-world-store";
import { worldDocument } from "./studio-comic-world-test-support";

describe("세계관 기기 저장 CAS", () => {
  it("guest와 A·B의 자료를 분리하고 guest 기록을 자동으로 계정에 복사하지 않는다", async () => {
    await browserStudioComicWorldStore.write({ ...emptyStudioComicWorldLocalSnapshot(null), document: worldDocument, dirty: true }, 0, () => true);
    expect((await browserStudioComicWorldStore.read("actor-a")).document.places).toHaveLength(0);
    expect((await browserStudioComicWorldStore.read("actor-b")).document.places).toHaveLength(0);
    expect((await browserStudioComicWorldStore.read(null)).document).toEqual(worldDocument);
  });

  it("다른 창의 저장을 CAS로 보존하고 오래된 입력도 오류에 남긴다", async () => {
    const initial = emptyStudioComicWorldLocalSnapshot("actor-a");
    const saved = await browserStudioComicWorldStore.write({ ...initial, document: worldDocument }, 0, () => true);
    await expect(browserStudioComicWorldStore.write(initial, 0, () => true)).rejects.toMatchObject({ latest: saved });
    expect((await browserStudioComicWorldStore.read("actor-a")).document).toEqual(worldDocument);
  });

  it("저장 큐가 시작할 때 인증 세대가 바뀌면 쓰지 않는다", async () => {
    await expect(browserStudioComicWorldStore.write({ ...emptyStudioComicWorldLocalSnapshot("actor-a"), document: worldDocument }, 0, () => false)).rejects.toThrow("계정");
    expect(records.size).toBe(0);
  });

  it("손상되거나 계정이 다른 저장본을 빈 자료실로 덮지 않는다", async () => {
    const key = deviceKey("studio-comic-world-library", studioComicWorldStorageKey("actor-a"));
    const raw = JSON.stringify(emptyStudioComicWorldLocalSnapshot("actor-b"));
    records.set(key, raw);
    await expect(browserStudioComicWorldStore.read("actor-a")).rejects.toThrow("덮지 않았어요");
    await expect(browserStudioComicWorldStore.write(emptyStudioComicWorldLocalSnapshot("actor-a"), 0, () => true)).rejects.toThrow();
    expect(records.get(key)).toBe(raw);
  });

  it("공용 식별자가 객체 메타키여도 canonical instance를 손상시키지 않는다", async () => {
    const confirmedInstances = Object.fromEntries([["__proto__", "instance"]]);
    await browserStudioComicWorldStore.write({ ...emptyStudioComicWorldLocalSnapshot("작가:가람"), confirmedInstances }, 0, () => true);
    expect((await browserStudioComicWorldStore.read("작가:가람")).confirmedInstances["__proto__"]).toBe("instance");
  });
});
