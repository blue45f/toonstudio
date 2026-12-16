import { describe, expect, it } from "vitest";

import {
  SceneCardDocumentSchema,
  StoryStagePipelineDocumentSchema,
  StoryStructureMapDocumentSchema,
  emptyStoryStagePipelineDocument,
} from "./studio-planning-persistence";

function node(overrides: Record<string, unknown> = {}) {
  return {
    id: "node-work",
    parentId: null,
    kind: "work",
    title: "작품",
    memo: "",
    status: "idea",
    color: "violet",
    x: null,
    y: null,
    collapsed: false,
    ...overrides,
  };
}

describe("구조 지도 문서 계약", () => {
  it("작품·회차·장면 트리와 연결선을 받는다", () => {
    const parsed = StoryStructureMapDocumentSchema.safeParse({
      version: 1,
      nodes: [
        node(),
        node({ id: "node-episode-1", parentId: "node-work", kind: "episode", title: "1화", color: "sky" }),
        node({ id: "node-scene-1", parentId: "node-episode-1", kind: "scene", title: "첫 장면", color: "emerald", x: 120, y: -40 }),
      ],
      relations: [
        { id: "rel-1", fromId: "node-scene-1", toId: "node-episode-1", label: "복선" },
      ],
    });
    expect(parsed.success).toBe(true);
  });

  it("없는 부모, 부모 순환, 중복 id, 끊긴 연결을 거절한다", () => {
    const orphan = StoryStructureMapDocumentSchema.safeParse({
      version: 1,
      nodes: [node({ parentId: "missing" })],
      relations: [],
    });
    expect(orphan.success).toBe(false);

    const cycle = StoryStructureMapDocumentSchema.safeParse({
      version: 1,
      nodes: [
        node({ id: "a", parentId: "b" }),
        node({ id: "b", parentId: "a" }),
      ],
      relations: [],
    });
    expect(cycle.success).toBe(false);

    const duplicate = StoryStructureMapDocumentSchema.safeParse({
      version: 1,
      nodes: [node(), node()],
      relations: [],
    });
    expect(duplicate.success).toBe(false);

    const dangling = StoryStructureMapDocumentSchema.safeParse({
      version: 1,
      nodes: [node()],
      relations: [{ id: "rel-1", fromId: "node-work", toId: "missing", label: "" }],
    });
    expect(dangling.success).toBe(false);
  });

  it("웹 모델 상한을 넘는 제목과 메모를 거절한다", () => {
    const parsed = StoryStructureMapDocumentSchema.safeParse({
      version: 1,
      nodes: [node({ title: "가".repeat(121) })],
      relations: [],
    });
    expect(parsed.success).toBe(false);
  });
});

function card(overrides: Record<string, unknown> = {}) {
  return {
    id: "scene-tpl-three-act-opening",
    templateId: "three-act",
    beatKey: "opening",
    order: 0,
    sceneNumber: 1,
    title: "도입",
    guide: "주인공을 소개한다",
    goal: "",
    conflict: "",
    turn: "",
    characterIds: [],
    locationId: null,
    episodeId: null,
    position: 0,
    ...overrides,
  };
}

describe("장면 카드 문서 계약", () => {
  it("템플릿 카드와 수기 카드를 순서대로 받는다", () => {
    const parsed = SceneCardDocumentSchema.safeParse({
      version: 1,
      cards: [
        card(),
        card({
          id: "manual-1",
          templateId: null,
          beatKey: null,
          order: 1,
          sceneNumber: 2,
          title: "수기 장면",
          position: null,
          characterIds: ["char-1"],
          episodeId: "episode-1",
        }),
      ],
    });
    expect(parsed.success).toBe(true);
  });

  it("번호가 끊기거나 템플릿 비트가 중복되면 거절한다", () => {
    const gap = SceneCardDocumentSchema.safeParse({
      version: 1,
      cards: [card({ order: 1, sceneNumber: 2 })],
    });
    expect(gap.success).toBe(false);

    const duplicateBeat = SceneCardDocumentSchema.safeParse({
      version: 1,
      cards: [
        card(),
        card({ id: "other", order: 1, sceneNumber: 2 }),
      ],
    });
    expect(duplicateBeat.success).toBe(false);
  });
});

describe("단계 파이프라인 문서 계약", () => {
  it("빈 파이프라인과 승인 뒤 다음 단계 초안을 받는다", () => {
    const empty = emptyStoryStagePipelineDocument("work-1");
    expect(StoryStagePipelineDocumentSchema.safeParse(empty).success).toBe(true);

    const progressed = {
      ...empty,
      stages: {
        ...empty.stages,
        keywords: {
          ...empty.stages.keywords,
          status: "approved",
          text: "복수, 성장",
          decisions: [
            { kind: "approved", decidedBy: "작가", decidedAt: 1_700_000_000_000, note: "" },
          ],
        },
        logline: {
          ...empty.stages.logline,
          status: "draft",
          text: "복수를 다짐한 소녀의 이야기",
        },
      },
    };
    expect(StoryStagePipelineDocumentSchema.safeParse(progressed).success).toBe(true);
  });

  it("앞 단계 승인 없이 쓴 다음 단계는 stale 표시가 있을 때만 받는다", () => {
    const empty = emptyStoryStagePipelineDocument("work-1");
    const skipped = {
      ...empty,
      stages: {
        ...empty.stages,
        logline: {
          ...empty.stages.logline,
          status: "draft",
          text: "건너뛴 로그라인",
        },
      },
    };
    expect(StoryStagePipelineDocumentSchema.safeParse(skipped).success).toBe(false);

    const stale = {
      ...skipped,
      stages: {
        ...skipped.stages,
        logline: { ...skipped.stages.logline, stale: true },
      },
    };
    expect(StoryStagePipelineDocumentSchema.safeParse(stale).success).toBe(true);
  });

  it("사유 없는 수정 요청과 단계 상한 초과 본문을 거절한다", () => {
    const empty = emptyStoryStagePipelineDocument("work-1");
    const noReason = {
      ...empty,
      stages: {
        ...empty.stages,
        keywords: {
          ...empty.stages.keywords,
          status: "changes-requested",
          text: "복수",
          decisions: [
            { kind: "changes-requested", decidedBy: "검토자", decidedAt: 1, note: "" },
          ],
        },
      },
    };
    expect(StoryStagePipelineDocumentSchema.safeParse(noReason).success).toBe(false);

    const tooLong = {
      ...empty,
      stages: {
        ...empty.stages,
        logline: {
          ...empty.stages.logline,
          status: "draft",
          text: "가".repeat(201),
          stale: true,
        },
      },
    };
    expect(StoryStagePipelineDocumentSchema.safeParse(tooLong).success).toBe(false);
  });
});
