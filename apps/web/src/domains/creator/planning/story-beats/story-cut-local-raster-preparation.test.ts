import { describe, expect, it, vi } from "vitest";
import { createPlotrDocumentFromTemplate } from "./story-beat-device-store";
import { applyPreparedStoryCutEdit, decodeStoryCutLocalBrowserRaster } from "./story-cut-local-raster-preparation";
import type { PlotrDocumentState } from "./story-beat-types";

const auth = vi.hoisted(() => ({ user: "editor", revision: 1 }));
vi.mock("@/domains/auth/public/session/auth-session-state", () => ({
  getAuthUserId: () => auth.user,
  getAuthSessionRevision: () => auth.revision,
}));

const PREPARED = { width: 1, height: 1, pixels: Uint8Array.of(40, 90, 170, 56) };
const JPEG = "data:image/jpeg;base64,/9j/AA==";
const WEBP = "data:image/webp;base64,UklGRiAAAABXRUJQ";
function transaction(source = JPEG) {
  const original = createPlotrDocumentFromTemplate("test-local-raster", "rofan");
  const first = { ...original.cuts[0]!, generatedImage: undefined, contiSketchDataUrl: source };
  const snapshot = { ...original, cuts: [first] };
  let current = snapshot as PlotrDocumentState;
  const edit = vi.fn((doc: PlotrDocumentState) => ({ ...doc }));
  const commit = vi.fn((update: (doc: PlotrDocumentState) => PlotrDocumentState, _notice?: string, guard?: () => boolean) => {
    if (guard?.() === false) return false;
    current = update(current);
    return true;
  });
  return {
    options: { snapshot, targetIds: [first.id], lineartOnly: true, edit, commit, notice: "ok" },
    replace: (doc: PlotrDocumentState) => { current = doc; },
    read: () => current,
    first,
  };
}
function deferred() {
  let resolve!: (value: typeof PREPARED) => void;
  const promise = new Promise<typeof PREPARED>(done => { resolve = done; });
  return { promise, resolve };
}

describe("컷 로컬 JPG·WebP 준비와 저장 가드", () => {
  it.each([JPEG, WEBP])("sends prepared pixels only into the existing commit", async source => {
    const target = transaction(source);
    const decode = vi.fn(async () => PREPARED);
    await expect(applyPreparedStoryCutEdit({ ...target.options, decode })).resolves.toBe(true);
    expect(decode).toHaveBeenCalledWith(source, undefined);
    expect(target.options.commit).toHaveBeenCalledTimes(1);
    expect(target.options.edit).toHaveBeenCalledWith(target.options.snapshot, new Map([[target.first.id, PREPARED]]));
  });
  it("keeps PNG on the existing synchronous path without a browser decode", () => {
    const target = transaction("data:image/png;base64,AAAA");
    const decode = vi.fn(async () => PREPARED);
    expect(applyPreparedStoryCutEdit({ ...target.options, decode })).toBe(true);
    expect(decode).not.toHaveBeenCalled();
    expect(target.options.edit).toHaveBeenCalledWith(target.options.snapshot, new Map());
  });
  it("does not archive or save after cancellation or an auth revision change", async () => {
    for (const abort of [true, false]) {
      const target = transaction();
      const task = deferred();
      const controller = new AbortController();
      const result = applyPreparedStoryCutEdit({ ...target.options, signal: controller.signal, decode: () => task.promise });
      if (abort) controller.abort();
      else auth.revision += 1;
      task.resolve(PREPARED);
      await expect(result).resolves.toBe(false);
      expect(target.options.commit).not.toHaveBeenCalled();
    }
  });
  it.each(["source", "project", "batch"])("rejects stale %s before invoking the pixel editor", async kind => {
    const target = transaction();
    const task = deferred();
    const result = applyPreparedStoryCutEdit({ ...target.options, requireSameCutList: true, decode: () => task.promise });
    const snapshot = target.options.snapshot;
    const replacement = kind === "project" ? { ...snapshot, projectId: "new" } :
      { ...snapshot, cuts: kind === "batch" ? [...snapshot.cuts, { ...target.first, id: "added" }] :
        [{ ...target.first, contiSketchDataUrl: WEBP }] };
    target.replace(replacement);
    task.resolve(PREPARED);
    await expect(result).rejects.toThrow(/원본이 바뀌었어요/u);
    expect(target.options.edit).not.toHaveBeenCalled();
    expect(target.read()).toBe(replacement);
  });
  it.each(["new", "replace", "remove"] as const)("rejects a changed output image (%s) while the lineart decode is pending", async kind => {
    const target = transaction();
    const task = deferred();
    const prior = { dataUrl: "data:image/png;base64,AAAA", width: 1, height: 1, model: "fixture",
      prompt: "", createdAtIso: "2026-12-26T00:00:00.000Z", inputFingerprint: "prior" };
    const snapshot = { ...target.options.snapshot, cuts: [{ ...target.first, generatedImage: kind === "new" ? undefined : prior }] };
    target.replace(snapshot);
    const result = applyPreparedStoryCutEdit({ ...target.options, snapshot, decode: () => task.promise });
    const replacement = { ...snapshot, cuts: [{ ...snapshot.cuts[0]!, generatedImage: kind === "remove"
      ? undefined : { ...prior, dataUrl: "data:image/png;base64,BBBB", inputFingerprint: "new" } }] };
    target.replace(replacement);
    task.resolve(PREPARED);
    await expect(result).rejects.toThrow(/원본이 바뀌었어요/u);
    expect(target.options.edit).not.toHaveBeenCalled();
    expect(target.read()).toBe(replacement);
  });
  it("never loads remote sources or hands malformed raster data to the browser", async () => {
    const bitmap = vi.fn();
    vi.stubGlobal("createImageBitmap", bitmap);
    try {
      await expect(decodeStoryCutLocalBrowserRaster("https://example.invalid/file.jpg")).rejects.toThrow();
      await expect(decodeStoryCutLocalBrowserRaster(JPEG)).rejects.toThrow();
      expect(bitmap).not.toHaveBeenCalled();
    } finally { vi.unstubAllGlobals(); }
  });
  it("reports decode errors through the existing commit failure path without editing", async () => {
    const target = transaction();
    await expect(applyPreparedStoryCutEdit({ ...target.options, decode: async () => { throw new Error("읽기 실패."); } }))
      .rejects.toThrow(/원본을 그대로 유지했어요/u);
    expect(target.options.commit.mock.calls[0]?.[1]).toBeUndefined();
    expect(target.options.edit).not.toHaveBeenCalled();
    expect(target.read()).toBe(target.options.snapshot);
  });
});
