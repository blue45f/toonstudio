import { describe, expect, it, vi } from "vitest";
import { createStudioBg3dClipboardCacheLease } from "./studio-bg3d-object-clipboard-cache";

describe("붙여넣기 원본 캐시 소유권", () => {
  it("취소는 새 미리보기 원본만 해제하고 기존 장면의 공유 geometry는 유지한다", () => {
    const existing = { dispose: vi.fn() }, fresh = { dispose: vi.fn() }, source = new Map([["existing", existing]]);
    const lease = createStudioBg3dClipboardCacheLease(source); lease.use("fresh"); lease.cache.set("fresh", fresh); lease.created("fresh", fresh);
    expect(source.has("fresh")).toBe(false); lease.dispose(); lease.dispose();
    expect(fresh.dispose).toHaveBeenCalledOnce(); expect(existing.dispose).not.toHaveBeenCalled(); expect(source.get("existing")).toBe(existing);
  });
  it("다른 작업이 같은 원본을 먼저 설치하면 그 캐시를 덮지 않는다", () => {
    const fresh = { dispose: vi.fn() }, other = { dispose: vi.fn() }, source = new Map<string, typeof fresh>();
    const lease = createStudioBg3dClipboardCacheLease(source); lease.use("model"); lease.cache.set("model", fresh); lease.created("model", fresh);
    source.set("model", other); expect(lease.current()).toBe(false); expect(() => lease.install()).toThrow("바뀌어"); lease.dispose();
    expect(source.get("model")).toBe(other); expect(other.dispose).not.toHaveBeenCalled(); expect(fresh.dispose).toHaveBeenCalledOnce();
  });
  it("장면 확정 후 미리보기를 닫아도 undo/redo에 필요한 원본은 해제하지 않는다", () => {
    const fresh = { dispose: vi.fn() }, source = new Map<string, typeof fresh>(), lease = createStudioBg3dClipboardCacheLease(source);
    lease.use("model"); lease.cache.set("model", fresh); lease.created("model", fresh); lease.install(); lease.retain(); lease.dispose();
    expect(lease.current()).toBe(true); expect(source.get("model")).toBe(fresh); expect(fresh.dispose).not.toHaveBeenCalled();
  });
  it("설치 직후 동기 명령 실패는 원래 캐시를 복구한다", () => {
    const old = { dispose: vi.fn() }, fresh = { dispose: vi.fn() }, source = new Map([["model", old]]);
    const lease = createStudioBg3dClipboardCacheLease(source); lease.use("model"); lease.cache.set("model", fresh); lease.created("model", fresh);
    lease.install(); lease.dispose(); expect(source.get("model")).toBe(old); expect(fresh.dispose).toHaveBeenCalledOnce(); expect(old.dispose).not.toHaveBeenCalled();
  });
});
