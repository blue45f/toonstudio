// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { StudioCanvasConsistencyDock } from "./StudioCanvasConsistencyDock";
import {
  buildCanonicalConsistencyPayload,
  createDefaultConsistencyStyleDna,
  loadConsistencyReferenceSession,
  saveConsistencyReferenceSession,
} from "./studio-consistency-reference-store";
import type { ConsistencyAssetSlot } from "./StudioConsistencyAssetStrip";

describe("화풍 DNA 트레이너 · 3카테고리 일관성 도크", () => {
  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it("세션 저장소(SQLite/OPFS 또는 작업공간 폴백)에 슬롯과 화풍 DNA를 왕복 저장하고 정규 페이로드를 만든다", async () => {
    const slots: readonly ConsistencyAssetSlot[] = [
      { id: "c1", category: "character", name: "서연", imageRef: "data:image/png;base64,AAA", pinnedCutIds: ["CUT-01"] },
      { id: "b1", category: "background", name: "지하철역", pinnedCutIds: ["CUT-01"] },
      { id: "p1", category: "prop", name: "회중시계", pinnedCutIds: [] },
    ];
    const dna = createDefaultConsistencyStyleDna("watercolor");
    const saved = await saveConsistencyReferenceSession("proj-consistency-1", slots, dna, "CUT-01");
    expect(saved.slots).toHaveLength(3);
    expect(saved.styleDna.presetId).toBe("watercolor");

    const loaded = await loadConsistencyReferenceSession("proj-consistency-1");
    expect(loaded.slots).toHaveLength(3);
    expect(loaded.styleDna.presetId).toBe("watercolor");

    const payload = buildCanonicalConsistencyPayload("proj-consistency-1", "CUT-01", slots, dna);
    expect(payload.charAnchors[0]?.pinnedToActiveCut).toBe(true);
    expect(payload.bgAnchors).toHaveLength(1);
    expect(payload.propAnchors).toHaveLength(1);
    expect(payload.batchCutPromptContext).toContain("서연");
  });

  it("✕ 1차 클릭으로 이미지만 비우고 2차 클릭으로 슬롯을 제거하며 정규 일관성 페이로드를 전송한다", async () => {
    const onEmit = vi.fn();
    render(
      <StudioCanvasConsistencyDock
        projectId="proj-consistency-ui"
        slots={[
          { id: "c1", category: "character", name: "서연", imageRef: "data:image/png;base64,AAA", pinnedCutIds: ["CUT-01"] },
          { id: "b1", category: "background", name: "옥상", pinnedCutIds: ["CUT-01"] },
        ]}
        onEmitCanonicalPayload={onEmit}
      />,
    );

    // 화풍 DNA 프리셋 전환
    fireEvent.click(screen.getByTestId("style-dna-preset-bw-manga"));
    await waitFor(() => expect(onEmit).toHaveBeenCalled());
    expect(onEmit.mock.calls.at(-1)?.[0]?.styleDna.presetId).toBe("bw-manga");

    // 1차 ✕ 클릭 -> 이미지만 비워지고 슬롯 유지
    fireEvent.click(screen.getByRole("button", { name: "서연 이미지 비우기" }));
    expect(screen.getByText(/이미지를 비워 빈 슬롯으로 돌렸어요/u)).toBeTruthy();
    expect(screen.getByRole("button", { name: "서연 슬롯 삭제" })).toBeTruthy();

    // 2차 ✕ 클릭 -> 슬롯 삭제
    fireEvent.click(screen.getByRole("button", { name: "서연 슬롯 삭제" }));
    expect(screen.getByText(/슬롯을 삭제했어요/u)).toBeTruthy();

    // 정규 페이로드 전송 버튼
    fireEvent.click(screen.getByTestId("emit-canonical-consistency-btn"));
    await waitFor(() => expect(screen.getByTestId("consistency-emit-status")).toBeTruthy());
  });
});
