// @vitest-environment jsdom
import { act, cleanup, renderHook, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createStudioOpfsAssetStore } from "../storage/opfs-asset-store";
import { createStudioOpfsMemoryFileSystem } from "../wasm64/core-runtime/studio-opfs-filesystem";
import { createMotionEpisodeDeviceRepository } from "./motion-webtoon-device-storage";
import { parseMotionEpisode } from "./motion-episode-validation";
import { SAMPLE_CUT_IMAGE_URIS } from "./motion-webtoon-sample-art";
import type { MotionEpisode } from "./motion-webtoon-model";
import { useMotionEpisodeAutosave } from "./use-motion-episode-autosave";
import { auditEpisodeProvenanceAndRights } from "./episode-provenance-rights-audit";

const IMAGE = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+j+XcAAAAASUVORK5CYII=";
function episode(id = "episode"): MotionEpisode { return {
  id, titleKo: "저장 원고", titleEn: "Saved draft", characters: [{ id: "char", nameKo: "해설", nameEn: "Narrator", presetId: "narrator" }],
  cuts: [{ id: "cut", imageUrl: IMAGE, altKo: "그림", altEn: "Image", direction: { cameraMove: "zoom-in", durationSeconds: 3, intensity: .4 },
    transitionIn: "fade", bgm: { sceneMood: "daily", crossfadeSeconds: .2 }, dialogues: [{ id: "line", text: "대사", characterId: "char", startOffsetSeconds: 0 }] }],
}; }
function harness() {
  const values = new Map<string, string>();
  const set = vi.fn(async (key: string, value: string) => { values.set(key, value); });
  const kv = { get: async (key: string) => values.get(key) ?? null, set, delete: async (key: string) => { values.delete(key); } };
  const fs = createStudioOpfsMemoryFileSystem();
  const cas = createStudioOpfsAssetStore({ fs });
  const options = { acquireMetadata: async () => kv, acquireAssets: async () => cas };
  return { values, set, cas, fs, options, repository: createMotionEpisodeDeviceRepository(options) };
}
function deferred<T>() { let resolve: (value: T) => void = () => undefined; const promise = new Promise<T>((done) => { resolve = done; }); return { promise, resolve }; }
afterEach(() => { cleanup(); vi.restoreAllMocks(); });

describe("회차 본문과 이미지의 기기 저장", () => {
  it("회차 기준 출처와 체크포인트 불일치 경고를 저장 뒤에도 유지한다", async () => {
    const h = harness(); const source = episode(); const first = source.cuts[0]; if (!first) throw new Error("fixture 누락");
    const value: MotionEpisode = { ...source,
      baselineProvenance: { templateId: "sdxl-base", seed: 0, checkpointName: "season-base", commercialRightsVerified: false },
      cuts: [{ ...first, provenance: { templateId: "sdxl-base", seed: 1, checkpointName: "different-model", commercialRightsVerified: true } }],
    };
    const before = auditEpisodeProvenanceAndRights(value);
    expect(before.issues.some((issue) => issue.code === "baseline-checkpoint-mismatch")).toBe(true);
    expect(parseMotionEpisode(value)).toEqual(value);
    await h.repository.save(value);
    const loaded = await createMotionEpisodeDeviceRepository(h.options).load(value.id);
    expect(loaded).toEqual(value);
    if (!loaded) throw new Error("저장본 누락");
    expect(auditEpisodeProvenanceAndRights(loaded)).toEqual(before);
    const damaged: MotionEpisode = { ...value, baselineProvenance: { templateId: "sdxl-base", seed: -1, checkpointName: "invalid" } };
    await expect(h.repository.save(damaged)).rejects.toThrow();
    expect(await h.repository.load(value.id)).toEqual(value);
  });
  it("최신 생성 출처·권리 미확인·말풍선 안전영역을 저장 왕복에서 그대로 보존한다", async () => {
    const h = harness(); const source = episode(); const first = source.cuts[0]; if (!first) throw new Error("fixture 누락");
    const value: MotionEpisode = { ...source, cuts: [{ ...first,
      provenance: { templateId: "sdxl-base", seed: 0, checkpointName: "", controlNetName: "depth", imageContentHash: "a".repeat(64), commercialRightsVerified: false },
      balloonSafeZone: { layout: "top-right-lead", boxes: [{ xNorm: 0.6, yNorm: 0, widthNorm: 0.4, heightNorm: 0.3, roleKo: "대사" }], subjectFocus: { x: 0.25, y: 0.6 } },
    }] };
    const before = auditEpisodeProvenanceAndRights(value);
    expect(before.issues.some((issue) => issue.code === "rights-review-needed")).toBe(true);
    expect(parseMotionEpisode(value)).toEqual(value);
    await h.repository.save(value);
    const loaded = await createMotionEpisodeDeviceRepository(h.options).load(value.id);
    expect(loaded).toEqual(value);
    if (!loaded) throw new Error("저장본 누락");
    expect(auditEpisodeProvenanceAndRights(loaded)).toEqual(before);
  });
  it("손상된 새 생성 메타데이터는 이전 원고를 덮거나 성공 저장으로 바꾸지 않는다", async () => {
    const h = harness(); const source = episode(); const first = source.cuts[0]; if (!first) throw new Error("fixture 누락");
    await h.repository.save(source);
    const invalid = [
      { provenance: { templateId: "sdxl-base", seed: -1, checkpointName: "model" } },
      { provenance: { templateId: "sdxl-base", seed: 0, checkpointName: "model", commercialRightsVerified: "true" } },
      { provenance: { templateId: "unknown-template", seed: 0, checkpointName: "model" } },
      { balloonSafeZone: { layout: "unknown", boxes: [], subjectFocus: { x: 0.5, y: 0.5 } } },
      { balloonSafeZone: { layout: "none", boxes: [{ xNorm: 1.1, yNorm: 0, widthNorm: 0.5, heightNorm: 0.5, roleKo: "대사" }], subjectFocus: { x: 0.5, y: 0.5 } } },
    ];
    for (const patch of invalid) {
      const damaged = { ...source, cuts: [{ ...first, ...patch }] };
      expect(() => parseMotionEpisode(damaged)).toThrow();
      await expect(h.repository.save(damaged as MotionEpisode)).rejects.toThrow();
      expect(await h.repository.load(source.id)).toEqual(source);
    }
  });
  it("이미지는 CAS에 보존하고 새 저장소에서도 원고·이미지 원문을 복원한다", async () => {
    const h = harness();
    await h.repository.save(episode());
    expect([...h.values.values()].join("")).not.toContain("base64");
    await h.cas.sweep({ graceMs: 0 });
    expect(await createMotionEpisodeDeviceRepository(h.options).load("episode")).toEqual(episode());
    expect(await h.repository.load("missing")).toBeNull();
  });
  it("큐에 들어가기 전 스냅샷을 만들고 동일 회차의 늦은 이전 쓰기를 직렬화한다", async () => {
    const h = harness(); const gate = deferred<void>();
    h.set.mockImplementationOnce(async (key, value) => { await gate.promise; h.values.set(key, value); });
    const first = h.repository.save(episode());
    await waitFor(() => expect(h.set).toHaveBeenCalledTimes(1));
    const edited = { ...episode(), titleKo: "새 제목" };
    const second = h.repository.save(edited); edited.titleKo = "호출 뒤 변형";
    gate.resolve(); await Promise.all([first, second]);
    expect((await h.repository.load("episode"))?.titleKo).toBe("새 제목");
  });
  it("실패한 교체는 이전 원고·이미지를 보존하고 응답만 유실된 쓰기는 실제 저장값으로 확인한다", async () => {
    const h = harness(); await h.repository.save(episode());
    h.set.mockRejectedValueOnce(new Error("저장 공간 부족"));
    await expect(h.repository.save({ ...episode(), titleKo: "실패" })).rejects.toThrow("저장 공간 부족");
    expect((await h.repository.load("episode"))?.titleKo).toBe("저장 원고");
    h.set.mockImplementationOnce(async (key, value) => { h.values.set(key, value); throw new Error("영수증 유실"); });
    await expect(h.repository.save({ ...episode(), titleKo: "성공" })).resolves.toBeUndefined();
    expect((await h.repository.load("episode"))?.titleKo).toBe("성공");
  });
  it("누락 이미지·잘못된 회차 식별자·손상 데이터는 성공으로 복원하지 않는다", async () => {
    const h = harness(); await h.repository.save(episode());
    const [asset] = await h.cas.list(); if (!asset) throw new Error("fixture 누락");
    await h.fs.remove(asset.path);
    await expect(h.repository.load("episode")).rejects.toThrow("이미지");
    const original = h.values.get("episode:episode"); if (!original) throw new Error("fixture 누락");
    h.values.set("episode:other", original);
    await expect(h.repository.load("other")).rejects.toThrow("식별자");
    h.values.set("episode:episode", "{");
    await expect(h.repository.load("episode")).rejects.toThrow();
  });
  it("임의 SVG·실행 URL·손상 raster·중복 컷은 거절하고 내장 샘플은 유지한다", async () => {
    const h = harness(); const source = episode(); const cut = source.cuts[0]; if (!cut) throw new Error("fixture 누락");
    for (const imageUrl of ["javascript:alert(1)", "data:image/svg+xml,<svg/>", "data:image/png;base64,AAAA"]) {
      await expect(h.repository.save({ ...source, cuts: [{ ...cut, imageUrl }] })).rejects.toThrow();
    }
    expect(() => parseMotionEpisode({ ...source, cuts: [cut, cut] })).toThrow();
    const sample = SAMPLE_CUT_IMAGE_URIS[0]; if (!sample) throw new Error("fixture 누락");
    await h.repository.save({ ...source, cuts: [{ ...cut, imageUrl: sample }] });
    expect((await h.repository.load(source.id))?.cuts[0]?.imageUrl).toBe(sample);
  });
});

describe("자동 저장의 편집 세대", () => {
  it("이전 저장 완료는 최신 편집의 미저장 상태를 지우지 않는다", async () => {
    const gate = deferred<void>(); const saveDevice = vi.fn().mockReturnValueOnce(gate.promise).mockResolvedValue(undefined);
    const onSaved = vi.fn();
    const { result } = renderHook(() => useMotionEpisodeAutosave(episode(), { requireDevice: true, saveDevice, onSaved, delayMs: 60_000 }));
    act(() => result.current.schedule({ ...episode(), titleKo: "이전" }));
    let first: Promise<boolean> = Promise.resolve(false); act(() => { first = result.current.flush(); });
    act(() => result.current.schedule({ ...episode(), titleKo: "최신" }));
    await act(async () => { gate.resolve(); await first; });
    expect(result.current.state).toBe("pending"); expect(onSaved).not.toHaveBeenCalled();
    const event = new Event("beforeunload", { cancelable: true }); window.dispatchEvent(event); expect(event.defaultPrevented).toBe(true);
    await act(async () => { await result.current.flush(); });
    expect(result.current.state).toBe("saved"); expect(onSaved).toHaveBeenCalledWith("episode", "device");
  });
  it("기기 원고의 실패는 localStorage 성공으로 숨기지 않고 재시도를 제공한다", async () => {
    const saveDevice = vi.fn().mockRejectedValueOnce(new Error("disk full")).mockResolvedValue(undefined); const saveLegacy = vi.fn(() => true);
    const { result } = renderHook(() => useMotionEpisodeAutosave(episode(), { requireDevice: true, saveDevice, saveLegacy, delayMs: 60_000 }));
    act(() => result.current.schedule(episode()));
    await act(async () => { expect(await result.current.flush()).toBe(false); });
    expect(result.current.state).toBe("error"); expect(saveLegacy).not.toHaveBeenCalled();
    await act(async () => { expect(await result.current.retry()).toBe(true); });
    expect(result.current.state).toBe("saved");
  });
  it("회차 전환 뒤 이전 저장 결과가 새 회차 URL·상태를 바꾸지 않는다", async () => {
    const gate = deferred<void>(); const saveDevice = vi.fn().mockReturnValueOnce(gate.promise).mockResolvedValue(undefined); const onSaved = vi.fn();
    const { result } = renderHook(() => useMotionEpisodeAutosave(episode(), { requireDevice: true, saveDevice, onSaved, delayMs: 60_000 }));
    act(() => result.current.schedule(episode()));
    let old: Promise<boolean> = Promise.resolve(false); act(() => { old = result.current.flush(); });
    act(() => result.current.schedule(episode("new-episode")));
    await act(async () => { gate.resolve(); await old; });
    expect(result.current.state).toBe("pending"); expect(onSaved).not.toHaveBeenCalled();
    await act(async () => { await result.current.flush(); });
    expect(onSaved).toHaveBeenCalledWith("new-episode", "device");
  });
});
