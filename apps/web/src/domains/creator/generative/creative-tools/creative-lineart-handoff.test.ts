import { describe, expect, it } from "vitest";
import { createStudioLineartHandoffStore } from "./creative-lineart-handoff";

const source = () => ({ ownerId: "owner-a", sourceProjectId: "media-project", name: "generated.png", blob: new Blob(["fixture"], { type: "image/png" }) });

describe("같은 탭의 선화 전달 수명과 계정 경계", () => {
  it("원본을 복사·삭제하지 않고 같은 소유자에게만 대기를 보여 준다", () => {
    const store = createStudioLineartHandoffStore(); const input = source(); const pending = store.prepare(input);
    expect(pending.blob).toBe(input.blob); expect(store.get(pending.id, "owner-b")).toBeNull();
    expect(store.pending(null)).toBeNull(); expect(store.pending("owner-a")).toBe(pending);
    store.discard(pending.id, "owner-b"); expect(store.get(pending.id, "owner-a")).toBe(pending);
    store.discard(pending.id, "owner-a"); expect(store.pending("owner-a")).toBeNull(); expect(input.blob.size).toBe(7);
  });

  it("한 번 시작한 실제 문서·페이지 binding과 중복 실행을 잠근다", () => {
    const store = createStudioLineartHandoffStore(); const pending = store.prepare(source());
    const lease = store.claim(pending.id, "owner-a", "document-a/page-a"); if (!lease) throw new Error("lease 누락");
    expect(store.claim(pending.id, "owner-a", "document-a/page-a")).toBeNull();
    store.release(lease);
    expect(store.claim(pending.id, "owner-a", "document-b/page-a")).toBeNull();
    const retry = store.claim(pending.id, "owner-a", "document-a/page-a"); if (!retry) throw new Error("retry 누락");
    store.finish(retry); store.release(retry);
    expect(store.pending("owner-a")).toBeNull(); expect(store.visible("owner-a")?.applied).toBe(true);
    expect(store.claim(pending.id, "owner-a", "document-a/page-a")).toBeNull();
  });

  it("10분 만료·새 전달 선택은 오래된 lease의 문서 적용을 막는다", () => {
    let now = 0; const store = createStudioLineartHandoffStore(() => now); const old = store.prepare(source());
    const lease = store.claim(old.id, "owner-a", "document/page"); if (!lease) throw new Error("lease 누락");
    now = 600_000; expect(store.current(lease)).toBe(false); expect(store.get(old.id, "owner-a")).toBeNull();
    const first = store.prepare(source()); const active = store.claim(first.id, "owner-a", "document/page");
    if (!active) throw new Error("lease 누락");
    const next = store.prepare(source()); expect(store.current(active)).toBe(false);
    expect(store.pending("owner-a")?.id).toBe(next.id);
  });

  it("게스트·비이미지·빈 파일·8MiB 초과와 대기 개수 초과를 거절한다", () => {
    const store = createStudioLineartHandoffStore();
    for (const patch of [{ ownerId: "local" }, { ownerId: "" }, { sourceProjectId: "" },
      { blob: new Blob([], { type: "image/png" }) }, { blob: new Blob(["svg"], { type: "image/svg+xml" }) },
      { blob: new Blob([new Uint8Array(8 * 1024 * 1024 + 1)], { type: "image/png" }) }]) {
      expect(() => store.prepare({ ...source(), ...patch })).toThrow();
    }
    store.prepare(source()); store.prepare({ ...source(), ownerId: "owner-b" });
    expect(() => store.prepare({ ...source(), ownerId: "owner-c" })).toThrow("대기");
  });
});
