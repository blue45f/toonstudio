import { describe, expect, it, vi } from "vitest";
import { STUDIO_BG3D_SHOT_THUMBNAIL_MAX_BYTES, STUDIO_BG3D_SHOT_THUMBNAIL_TOTAL_BYTES, StudioBg3dShotThumbnailCache } from "./studio-bg3d-shot-thumbnail-cache";

function fixture() {
  let sequence = 0;
  const create = vi.fn(() => "blob:preview-" + ++sequence), revoke = vi.fn();
  return { cache: new StudioBg3dShotThumbnailCache({ create, revoke }), create, revoke };
}
function artifact(id: string, bytes = 100) { return { shotId: id, width: 256, height: 144, blob: new Blob([new Uint8Array(bytes)], { type: "image/png" }) }; }

describe("컷 PNG와 Blob URL의 세션 예산", () => {
  it("복원 전에는 URL을 만들지 않고 완료·교체·삭제·닫기 때 정확히 해제한다", () => {
    const f = fixture(), token = f.cache.begin(); f.cache.stage(token, artifact("one"));
    expect(f.create).not.toHaveBeenCalled(); expect(f.cache.getSnapshot()).toEqual([]);
    f.cache.commit(token, 3); expect(f.cache.getSnapshot()[0]?.url).toBe("blob:preview-1");
    const next = f.cache.begin(); f.cache.stage(next, artifact("one"));
    expect(f.revoke).toHaveBeenCalledWith("blob:preview-1"); f.cache.commit(next, 5);
    f.cache.remove("one", "blob:preview-1"); expect(f.cache.getSnapshot()[0]?.url).toBe("blob:preview-2");
    f.cache.reconcile(6, new Set(["one"])); expect(f.cache.getSnapshot()[0]?.stale).toBe(true);
    f.cache.reconcile(7, new Set()); expect(f.revoke).toHaveBeenCalledWith("blob:preview-2");
    const last = f.cache.begin(); f.cache.stage(last, artifact("last")); f.cache.commit(last, 9); f.cache.clear();
    expect(f.revoke).toHaveBeenCalledWith("blob:preview-3"); expect(f.cache.byteLength).toBe(0);
  });

  it("한 장을 다시 찍을 때 사진이 바뀌었거나 새 URL 발급에 실패하면 원본과 다른 컷을 보존한다", () => {
    const f = fixture(), initial = f.cache.begin();
    f.cache.stage(initial, artifact("one"));
    f.cache.stage(initial, artifact("two"));
    f.cache.commit(initial, 0);
    const before = f.cache.getSnapshot(), token = f.cache.begin(), notify = vi.fn();
    f.cache.subscribe(notify);
    expect(() => f.cache.replace(token, artifact("one"), "blob:other")).toThrow("바뀌었어요");
    f.create.mockImplementationOnce(() => { throw new Error("URL 발급 실패"); });
    expect(() => f.cache.replace(token, artifact("one"), before[0].url)).toThrow("URL 발급 실패");
    expect(f.cache.getSnapshot()).toBe(before);
    expect(f.revoke).not.toHaveBeenCalled();
    expect(notify).not.toHaveBeenCalled();
    f.cache.replace(token, artifact("one", 150), before[0].url);
    expect(f.cache.getSnapshot()[0].url).toBe("blob:preview-3");
    expect(f.cache.getSnapshot()[1]).toBe(before[1]);
    expect(f.cache.byteLength).toBe(250);
    expect(f.revoke).toHaveBeenCalledExactlyOnceWith(before[0].url);
    expect(notify).toHaveBeenCalledOnce();
  });

  it("64개와 PNG별 512KiB, 게시 전후 합계 24MiB를 모두 지킨다", () => {
    const f = fixture(), token = f.cache.begin();
    for (let index = 0; index < 64; index++) f.cache.stage(token, artifact("small-" + index));
    expect(() => f.cache.stage(token, artifact("sixty-five"))).toThrow("64개");
    f.cache.commit(token, 1); expect(f.cache.getSnapshot()).toHaveLength(64);
    const next = f.cache.begin(); f.cache.stage(next, artifact("replace-oldest")); f.cache.commit(next, 2);
    expect(f.cache.getSnapshot()).toHaveLength(64); expect(f.revoke).toHaveBeenCalledWith("blob:preview-1");
    const oversized = f.cache.begin(); expect(() => f.cache.stage(oversized, artifact("too-large", STUDIO_BG3D_SHOT_THUMBNAIL_MAX_BYTES + 1))).toThrow("안전 한도");
    f.cache.clear(); const many = f.cache.begin();
    for (let index = 0; index < 48; index++) f.cache.stage(many, artifact("large-" + index, STUDIO_BG3D_SHOT_THUMBNAIL_MAX_BYTES));
    expect(f.cache.byteLength).toBe(STUDIO_BG3D_SHOT_THUMBNAIL_TOTAL_BYTES);
    expect(() => f.cache.stage(many, artifact("over-budget", 1))).toThrow("24MiB");
    f.cache.discard(many); expect(f.cache.byteLength).toBe(0);
  });

  it("닫힌 세대·실패한 인코딩과 잘못된 이미지 규격은 게시하지 않는다", () => {
    const f = fixture(), stale = f.cache.begin(); f.cache.stage(stale, artifact("old"));
    f.cache.clear(); expect(() => f.cache.commit(stale, 1)).toThrow(); expect(f.create).not.toHaveBeenCalled();
    const current = f.cache.begin();
    expect(() => f.cache.stage(current, { ...artifact("large"), width: 257 })).toThrow();
    expect(() => f.cache.stage(current, { ...artifact("type"), blob: new Blob(["html"], { type: "text/html" }) })).toThrow();
    f.cache.stage(current, artifact("valid")); f.cache.discard(current);
    expect(f.cache.getSnapshot()).toEqual([]); expect(f.cache.byteLength).toBe(0);
  });

  it("URL 발급 중 실패하면 이미 만든 URL과 준비 PNG도 정리한다", () => {
    const revoke = vi.fn(), create = vi.fn().mockReturnValueOnce("blob:first").mockImplementationOnce(() => { throw new Error("URL 발급 실패"); });
    const cache = new StudioBg3dShotThumbnailCache({ create, revoke }), token = cache.begin();
    cache.stage(token, artifact("one")); cache.stage(token, artifact("two"));
    expect(() => cache.commit(token, 1)).toThrow("URL 발급 실패");
    expect(revoke).toHaveBeenCalledWith("blob:first"); expect(cache.getSnapshot()).toEqual([]); expect(cache.byteLength).toBe(0);
  });
});
