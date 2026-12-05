import { describe, expect, it } from "vitest";

import {
  SPACE_CUT_BOTTLENECK_THRESHOLD,
  SPACE_CUT_HANDOFF_PRESETS,
  SPACE_CUT_HANDOFF_STAGES,
  acceptSpaceCutHandoffItem,
  advanceSpaceCutHandoffItem,
  createSpaceCutHandoffItem,
  findBottleneckCutStage,
  filterSpaceCutHandoffsByQuery,
  countStaleSpaceCutHandoffs,
  formatSpaceCutElapsedBadge,
  formatSpaceCutEpisodeBriefMarkdown,
  formatSpaceCutHandoffSummary,
  isSpaceCutAssignedToMember,
  nextSpaceCutHandoffStage,
  sortSpaceCutHandoffItems,
  spaceCutHandoffRoomId,
  spaceCutHandoffStageLabel,
  summarizeSpaceCutStageCounts,
} from "./studio-virtual-space-cut-handoff";
import type {
  CreateSpaceCutHandoffInput,
  SpaceCutHandoffItem,
  SpaceCutHandoffRoomId,
  SpaceCutHandoffStage,
  SpaceCutHandoffStatus,
} from "./studio-virtual-space-cut-handoff";

function buildBaseInput(
  overrides: Partial<CreateSpaceCutHandoffInput> = {},
): CreateSpaceCutHandoffInput {
  return {
    id: "handoff-101",
    episodeLabel: "EP.12",
    cutLabel: "18",
    fromStage: "line",
    authorSessionId: "session-alpha",
    authorName: "박선화",
    now: 10_000,
    ...overrides,
  };
}

function mustCreateItem(
  overrides: Partial<CreateSpaceCutHandoffInput> = {},
): SpaceCutHandoffItem {
  const created = createSpaceCutHandoffItem(buildBaseInput(overrides));
  if (created === null) {
    throw new Error("Expected non-null SpaceCutHandoffItem");
  }
  return created;
}

describe("studio-virtual-space-cut-handoff", () => {
  it("maps every stage to localized labels, studio room ids, presets, and sequential next stages", () => {
    expect(SPACE_CUT_HANDOFF_STAGES).toEqual([
      "storyboard",
      "line",
      "color",
      "bg3d",
      "lettering",
      "review",
      "done",
    ]);
    expect(SPACE_CUT_HANDOFF_PRESETS.length).toBeGreaterThanOrEqual(4);
    expect(SPACE_CUT_BOTTLENECK_THRESHOLD).toBe(3);

    const expectedKoLabels: Readonly<Record<SpaceCutHandoffStage, string>> = {
      storyboard: "콘티",
      line: "선화",
      color: "채색",
      bg3d: "배경3D",
      lettering: "식자",
      review: "검수",
      done: "완료",
    };

    const expectedRooms: Readonly<
      Record<SpaceCutHandoffStage, SpaceCutHandoffRoomId>
    > = {
      storyboard: "hq-story-room",
      line: "hq-ink-bay",
      color: "hq-color-lab",
      bg3d: "hq-bg3d-lab",
      lettering: "hq-lettering-desk",
      review: "hq-review-room",
      done: "hq-publish-desk",
    };

    for (const stage of SPACE_CUT_HANDOFF_STAGES) {
      expect(spaceCutHandoffStageLabel(stage)).toBe(expectedKoLabels[stage]);
      expect(spaceCutHandoffRoomId(stage)).toBe(expectedRooms[stage]);
    }

    expect(nextSpaceCutHandoffStage("storyboard")).toBe("line");
    expect(nextSpaceCutHandoffStage("line")).toBe("color");
    expect(nextSpaceCutHandoffStage("color")).toBe("bg3d");
    expect(nextSpaceCutHandoffStage("bg3d")).toBe("lettering");
    expect(nextSpaceCutHandoffStage("lettering")).toBe("review");
    expect(nextSpaceCutHandoffStage("review")).toBe("done");
    expect(nextSpaceCutHandoffStage("done")).toBe("done");
  });

  it("returns null when cutLabel is empty or bare hash", () => {
    expect(createSpaceCutHandoffItem(buildBaseInput({ cutLabel: "" }))).toBeNull();
    expect(createSpaceCutHandoffItem(buildBaseInput({ cutLabel: "   " }))).toBeNull();
    expect(createSpaceCutHandoffItem(buildBaseInput({ cutLabel: "#  " }))).toBeNull();
  });

  it("normalizes numeric and hash-prefixed cut labels while clamping long fields", () => {
    expect(mustCreateItem({ cutLabel: "  18  " }).cutLabel).toBe("#18컷");
    expect(mustCreateItem({ cutLabel: "18컷" }).cutLabel).toBe("#18컷");
    expect(mustCreateItem({ cutLabel: "18-20" }).cutLabel).toBe("#18-20컷");
    expect(mustCreateItem({ cutLabel: "#18-B컷" }).cutLabel).toBe("#18-B컷");
  });

  it("derives default toStage and marks items targeting done as done immediately", () => {
    const waitingItem = mustCreateItem({ fromStage: "color" });
    const completedItem = mustCreateItem({ fromStage: "review", toStage: "done" });
    const expectedWaiting: SpaceCutHandoffStatus = "waiting";
    const expectedDone: SpaceCutHandoffStatus = "done";
    expect(waitingItem.toStage).toBe("bg3d");
    expect(waitingItem.status).toBe(expectedWaiting);
    expect(completedItem.status).toBe(expectedDone);
  });

  it("accepts waiting items into in-progress and matches member assignments", () => {
    const unassigned = mustCreateItem({ assigneeName: "   ", authorName: "박선화", now: 1_000 });
    expect(isSpaceCutAssignedToMember(unassigned, "박선화")).toBe(true);
    const accepted = acceptSpaceCutHandoffItem(unassigned, "  최채색  ", 2_000);
    expect(accepted.status).toBe("in-progress");
    expect(accepted.assigneeName).toBe("최채색");
    expect(isSpaceCutAssignedToMember(accepted, "최채색")).toBe(true);
    expect(isSpaceCutAssignedToMember(accepted, "박선화")).toBe(false);
  });

  it("advances handoff stages sequentially and marks review completion as done", () => {
    const initial = mustCreateItem({ fromStage: "lettering", toStage: "review", now: 1_000 });
    const completed = advanceSpaceCutHandoffItem(initial, 1_800);
    expect(completed.fromStage).toBe("review");
    expect(completed.toStage).toBe("done");
    expect(completed.status).toBe("done");
  });

  it("sorts active before done, urgent before normal, waiting before in-progress", () => {
    const doneUrgent = mustCreateItem({ id: "done-u", toStage: "done", urgent: true, now: 9_000 });
    const normalWait = mustCreateItem({ id: "norm-w", urgent: false, now: 6_000 });
    const urgentWait = mustCreateItem({ id: "urg-w", urgent: true, now: 2_000 });
    const sorted = sortSpaceCutHandoffItems([doneUrgent, normalWait, urgentWait]);
    expect(sorted.map((entry) => entry.id)).toEqual(["urg-w", "norm-w", "done-u"]);
  });

  it("summarizes active stage counts and identifies bottleneck stage at threshold >= 3", () => {
    const items: readonly SpaceCutHandoffItem[] = [
      mustCreateItem({ id: "c-1", fromStage: "line", toStage: "color" }),
      mustCreateItem({ id: "c-2", fromStage: "line", toStage: "color" }),
      mustCreateItem({ id: "c-3", fromStage: "line", toStage: "color" }),
      mustCreateItem({ id: "c-4", fromStage: "storyboard", toStage: "line" }),
      mustCreateItem({ id: "c-5", fromStage: "review", toStage: "done" }),
    ];
    const counts = summarizeSpaceCutStageCounts(items);
    expect(counts.color).toBe(3);
    expect(counts.line).toBe(1);
    expect(counts.done).toBe(0);
    expect(findBottleneckCutStage(counts)).toBe("color");
  });

  it("formats single-line Korean handoff summaries", () => {
    const urgentWithDetails = mustCreateItem({
      episodeLabel: "EP.12",
      cutLabel: "18",
      fromStage: "line",
      toStage: "color",
      assigneeName: "채색팀",
      note: "역광 레이어 분리 완료",
      urgent: true,
    });
    expect(formatSpaceCutHandoffSummary(urgentWithDetails)).toBe(
      "[긴급 인계] EP.12 #18컷 · 선화 → 채색 (담당: 채색팀) — 역광 레이어 분리 완료",
    );
  });
  it("filters cut handoffs by multi-token query and formats episode markdown briefing", () => {
    const items: readonly SpaceCutHandoffItem[] = [
      mustCreateItem({ id: "q-1", episodeLabel: "EP.12", cutLabel: "18", fromStage: "line", toStage: "color", assigneeName: "최채색", note: "역광 분리", urgent: true }),
      mustCreateItem({ id: "q-2", episodeLabel: "EP.12", cutLabel: "25", fromStage: "bg3d", toStage: "lettering", assigneeName: "한식자", note: "말풍선 위치" }),
      mustCreateItem({ id: "q-3", episodeLabel: "EP.12", cutLabel: "30", fromStage: "review", toStage: "done" }),
    ];

    expect(filterSpaceCutHandoffsByQuery(items, "18 채색").map((i) => i.id)).toEqual(["q-1"]);
    expect(filterSpaceCutHandoffsByQuery(items, "한식자 말풍선").map((i) => i.id)).toEqual(["q-2"]);
    expect(filterSpaceCutHandoffsByQuery(items, "   ")).toHaveLength(3);

    const md = formatSpaceCutEpisodeBriefMarkdown(items, 2, "ko");
    expect(md).toContain("### 웹툰 컷 공정 인계 브리핑");
    expect(md).toContain("진행·대기: 2건 · 완료: 1건 · 미해결 검수 핀: 2건");
    expect(md).toContain("[긴급] EP.12 #18컷 · 선화 → 채색 (담당: 최채색) — 역광 분리");
  });

  it("컷 체류 경과 배지와 2시간 이상 장기 대기 SLA 건수를 정확히 계산하고 브리핑에 포함한다", () => {
    const baseNow = 1_700_000_000_000;
    const staleCut = createSpaceCutHandoffItem({ id: "stale-1", episodeLabel: "EP.10", cutLabel: "12", fromStage: "line", toStage: "color", authorSessionId: "s1", authorName: "작가", now: baseNow - 3 * 60 * 60 * 1_000 })!;
    const freshCut = createSpaceCutHandoffItem({ id: "fresh-1", episodeLabel: "EP.10", cutLabel: "13", fromStage: "color", toStage: "bg3d", authorSessionId: "s1", authorName: "작가", now: baseNow - 25 * 60 * 1_000 })!;
    expect(formatSpaceCutElapsedBadge(freshCut.updatedAt, baseNow, "ko")).toBe("25분 경과");
    expect(formatSpaceCutElapsedBadge(staleCut.updatedAt, baseNow, "ko")).toBe("3시간 경과");
    expect(countStaleSpaceCutHandoffs([staleCut, freshCut], baseNow)).toBe(1);
    expect(formatSpaceCutEpisodeBriefMarkdown([staleCut, freshCut], 0, "ko", baseNow)).toContain("장기 체류(2시간 이상): 1건");
  });
});
