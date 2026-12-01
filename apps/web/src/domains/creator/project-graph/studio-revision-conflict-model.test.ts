import { describe, expect, it } from "vitest";

import type { StudioRevisionConflictDetail } from "./studio-project-graph-contract";
import {
  buildRevisionConflictView,
  describeConflictChange,
  type PendingRevisionChangeSummary,
} from "./studio-revision-conflict-model";

const HASH = "a".repeat(64);

function conflictDetail(
  overrides?: Partial<StudioRevisionConflictDetail>,
): StudioRevisionConflictDetail {
  return {
    artifactId: "artifact-1",
    headRevisionId: "revision-new-head",
    base: {
      revisionId: "revision-old-head",
      kind: "checkpoint",
      createdBy: "owner-1",
      createdByName: "김희준",
      createdAt: "2026-12-01T02:55:00.000Z",
      message: "검수 전 상태",
      rootGraphHash: HASH,
    },
    current: {
      revisionId: "revision-new-head",
      kind: "checkpoint",
      createdBy: "editor-2",
      createdByName: "김희준",
      createdAt: "2026-12-01T03:03:00.000Z",
      message: "상대 체크포인트",
      rootGraphHash: HASH,
    },
    changesSinceBase: [
      {
        commandType: "canvas-2d.apply-patches",
        actorUserId: "editor-2",
        actorName: "김희준",
        issuedAt: "2026-12-01T03:01:00.000Z",
        sequence: 11,
      },
      {
        commandType: "layer.rename",
        actorUserId: "editor-2",
        actorName: "김희준",
        issuedAt: "2026-12-01T03:02:00.000Z",
        sequence: 12,
      },
      {
        commandType: "text.update",
        actorUserId: "editor-2",
        actorName: "김희준",
        issuedAt: "2026-12-01T03:03:00.000Z",
        sequence: 13,
      },
    ],
    ...overrides,
  };
}

function mineSummary(
  overrides?: Partial<PendingRevisionChangeSummary>,
): PendingRevisionChangeSummary {
  return {
    revisionId: "revision-old",
    kind: "checkpoint",
    commandType: "restore",
    scopeLabel: "1화 원고",
    authorName: "나",
    createdAt: "2026-12-01T03:00:00.000Z",
    message: "검수 전 상태",
    ...overrides,
  };
}

describe("describeConflictChange", () => {
  it("maps known commands to short Korean labels", () => {
    expect(describeConflictChange("restore")).toBe("버전 복원");
    expect(describeConflictChange("canvas-2d.apply-patches")).toBe("캔버스 편집");
    expect(describeConflictChange("layer.rename")).toBe("레이어 이름 변경");
    expect(describeConflictChange("layer.move")).toBe("레이어 편집");
    expect(describeConflictChange("audio.stem.split")).toBe("오디오 편집");
  });

  it("falls back to the raw command type for unknown commands", () => {
    expect(describeConflictChange("hologram.calibrate")).toBe("hologram.calibrate");
    expect(describeConflictChange("  hologram.calibrate  ")).toBe("hologram.calibrate");
  });

  it("renders English labels when asked", () => {
    expect(describeConflictChange("restore", "en")).toBe("Version restore");
    expect(describeConflictChange("hologram.calibrate", "en")).toBe("hologram.calibrate");
  });
});

describe("buildRevisionConflictView", () => {
  it("summarises both sides and lists the changes since base", () => {
    const view = buildRevisionConflictView({
      mineSummary: mineSummary(),
      conflictDetail: conflictDetail(),
    });

    expect(view.baseRevisionId).toBe("revision-old-head");
    expect(view.currentRevisionId).toBe("revision-new-head");
    expect(view.mine).toMatchObject({
      revisionId: "revision-old",
      kind: "checkpoint",
      authorName: "나",
      message: "검수 전 상태",
    });
    expect(view.mine.changeSummary).toEqual(["버전 복원 · 1화 원고"]);
    expect(view.theirs).toMatchObject({
      revisionId: "revision-new-head",
      kind: "checkpoint",
      authorName: "김희준",
      message: "상대 체크포인트",
    });
    expect(view.theirs.changeSummary).toEqual([
      "상대(김희준)가 12:03에 체크포인트를 저장했어요",
      "변경 3건",
    ]);
    expect(view.changesSinceBase).toEqual([
      "12:01 · 김희준 · 캔버스 편집",
      "12:02 · 김희준 · 레이어 이름 변경",
      "12:03 · 김희준 · 텍스트 편집",
    ]);
  });

  it("handles an empty changesSinceBase without a count line", () => {
    const view = buildRevisionConflictView({
      mineSummary: mineSummary(),
      conflictDetail: conflictDetail({ changesSinceBase: [] }),
    });

    expect(view.changesSinceBase).toEqual([]);
    expect(view.theirs.changeSummary).toEqual([
      "상대(김희준)가 12:03에 체크포인트를 저장했어요",
    ]);
  });

  it("falls back to 창작자 when the author name is missing", () => {
    const view = buildRevisionConflictView({
      mineSummary: mineSummary({ authorName: "   " }),
      conflictDetail: conflictDetail({
        current: {
          revisionId: "revision-new-head",
          kind: "checkpoint",
          createdBy: null,
          createdByName: null,
          createdAt: "2026-12-01T03:03:00.000Z",
          message: null,
          rootGraphHash: HASH,
        },
        changesSinceBase: [{
          commandType: "page.reorder",
          actorUserId: null,
          actorName: null,
          issuedAt: "2026-12-01T03:01:00.000Z",
          sequence: 11,
        }],
      }),
    });

    expect(view.mine.authorName).toBe("창작자");
    expect(view.theirs.authorName).toBe("창작자");
    expect(view.theirs.changeSummary[0]).toBe(
      "상대(창작자)가 12:03에 체크포인트를 저장했어요",
    );
    expect(view.changesSinceBase).toEqual(["12:01 · 창작자 · 페이지 편집"]);
  });

  it("keeps unknown command types readable instead of dropping them", () => {
    const view = buildRevisionConflictView({
      mineSummary: mineSummary({ commandType: "hologram.calibrate", scopeLabel: null }),
      conflictDetail: conflictDetail({
        changesSinceBase: [{
          commandType: "hologram.calibrate",
          actorUserId: "editor-2",
          actorName: "김희준",
          issuedAt: "2026-12-01T03:01:00.000Z",
          sequence: 11,
        }],
      }),
    });

    expect(view.mine.changeSummary).toEqual(["hologram.calibrate"]);
    expect(view.changesSinceBase).toEqual(["12:01 · 김희준 · hologram.calibrate"]);
  });

  it("renders the English view when asked", () => {
    const view = buildRevisionConflictView({
      mineSummary: mineSummary({ authorName: " " }),
      conflictDetail: conflictDetail({ changesSinceBase: [] }),
      locale: "en",
    });

    expect(view.mine.authorName).toBe("Creator");
    expect(view.mine.changeSummary).toEqual(["Version restore · 1화 원고"]);
    expect(view.theirs.changeSummary).toEqual([
      "The other editor (김희준) saved a new checkpoint at 12:03 PM",
    ]);
  });
});
