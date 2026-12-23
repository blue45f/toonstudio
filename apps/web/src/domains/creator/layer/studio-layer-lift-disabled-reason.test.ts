/** 「레이어 분리」 단추의 비활성 사유. 화면을 그릴 때마다 불리므로 원본의 지문을 내지 않아야 한다. */
import { beforeEach, describe, expect, it, vi } from "vitest";

import { inspectStudioLayerLiftAvailability } from "./studio-layer-lift-availability";
import { resolveStudioLayerLiftDisabledReason } from "./studio-layer-lift-disabled-reason";
import * as fingerprint from "./studio-layer-lift-fingerprint";

import type { El } from "../studio-element-model";

const hashed = vi.hoisted(() => vi.fn());
vi.mock("./studio-layer-lift-fingerprint", async (importOriginal) => {
  const actual = await importOriginal<typeof fingerprint>();
  return { ...actual, fingerprintStudioLayerLiftSource: (state: fingerprint.StudioLayerLiftSourceState) => { hashed(); return actual.fingerprintStudioLayerLiftSource(state); } };
});
beforeEach(() => { hashed.mockClear(); });

const picture = (extra: Record<string, unknown> = {}): El =>
  ({ id: "a", type: "image", src: "data:image/png;base64,AA==", x: 0, y: 0, width: 10, height: 10, rotation: 0, ...extra }) as El;
const line: El = { id: "b", type: "draw", points: [0, 0, 1, 1], stroke: "#000", strokeWidth: 1 } as El;
const loop: Record<string, unknown> = {};
loop.self = loop;

function ask(elements: El[], selectedIds: string[] = ["a"]) {
  return resolveStudioLayerLiftDisabledReason({
    elements, selectedIds, groups: [], workId: null, collaborationDocumentLocked: false, collaborationLockMessage: () => "잠김",
    activeSurfaceReviewLocked: false, pageEditLocked: false, masterEditMode: false, timelinePlaying: false, timelapseCapturing: false, saving: false,
  });
}

describe("레이어 분리 단추의 비활성 사유", () => {
  it("그림의 글자를 읽어 지문을 내지 않고 답한다", () => {
    expect(ask([picture()])).toBeNull();
    expect(hashed).not.toHaveBeenCalled();
    // 분리를 시작할 때는 원본을 고정해야 하므로 지문을 낸다.
    expect(inspectStudioLayerLiftAvailability({ elements: [picture()], groups: [], selectedIds: ["a"] })).toMatchObject({ available: true });
    expect(hashed).toHaveBeenCalledOnce();
  });

  it.each<[string, El[], string[]?]>([
    ["고른 것이 없음", [picture()], []], ["둘을 고름", [picture(), line], ["a", "b"]], ["선화", [line], ["b"]], ["숨김", [picture({ hidden: true })]],
    ["움직이는 그림", [picture({ src: "data:image/gif;base64,AA==" })]], ["GIF 주소", [picture({ src: "https://example.test/a.gif?v=1" })]],
    ["읽지 못하는 형식", [picture({ src: "data:image/svg+xml,%3Csvg/%3E" })]], ["마스크", [picture({ maskSrc: "data:," })]],
    ["지문을 낼 수 없는 숫자", [picture({ brightness: Number.NaN })]], ["돌고 도는 값", [picture({ smartFilters: loop })]], ["분리할 수 있음", [picture()]],
  ])("분리를 시작할 때의 판정과 같은 말을 한다: %s", (_name, elements, selectedIds = ["a"]) => {
    const full = inspectStudioLayerLiftAvailability({ elements, groups: [], selectedIds });
    expect(ask(elements, selectedIds)).toBe(full.available ? null : full.message);
  });
});
