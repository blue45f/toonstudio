import { describe, expect, it } from "vitest";

import { createProductionProjectAggregate } from "./production/aggregate";
import { episodeScope, projectScope } from "./production/scope";
import {
  buildProductionWorkflowTasks,
  canonicalProductionProcessKey,
  countOpenProductionTasksForStep,
  createProductionWorkflowPresetProfile,
  createProductionWorkflowProfile,
  PRODUCTION_WORKFLOW_PRESETS,
  transitionProductionTaskBatch,
  validateProductionWorkflowMutation,
  validateProductionWorkflowProfile,
} from "./production-workflow";

import type { ProductionProjectAggregate, ProductionTask } from "./production/types";

const at = "2026-09-27T09:00:00.000Z";
function base(): ProductionProjectAggregate {
  return createProductionProjectAggregate({
    projectId: "p",
    workId: "w",
    title: "제작",
    collaborationModel: "solo",
    ownerPartyId: "owner",
    ownerUserId: "user",
    ownerDisplayName: "작가",
    at,
  });
}
function task(id: string, overrides: Partial<ProductionTask> = {}): ProductionTask {
  return {
    id,
    projectId: "p",
    scope: projectScope("p"),
    processKey: "story-lock",
    title: id,
    status: "ready",
    assignmentIds: ["assignment:owner:producer"],
    reviewerAssignmentIds: [],
    inputRevisionRefs: [
      { id: "r1", revision: 1, lineage: "narrative", digest: `sha256:${"a".repeat(64)}`, createdAt: at },
    ],
    outputDeliverableIds: [],
    dependencyTaskIds: [],
    dueAt: null,
    estimateHours: null,
    completionCriteria: [],
    sourceAgreementMilestoneId: null,
    ...overrides,
  };
}
function configured(tasks: readonly ProductionTask[] = []): ProductionProjectAggregate {
  return { ...base(), tasks, workflowProfile: createProductionWorkflowProfile("p", "solo", at) };
}
describe("제작 공정 프로필", () => {
  it.each([
    ["solo", 4],
    ["team", 6],
    ["studio", 8],
  ] as const)("%s 프리셋의 공정 수와 정합성을 보장한다", (scale, count) => {
    const profile = createProductionWorkflowProfile("p", scale, at);
    expect(profile.steps).toHaveLength(count);
    expect(validateProductionWorkflowProfile(base(), profile)).toEqual([]);
  });
  it("스튜디오의 선화와 배경을 병렬 공정으로 구성한다", () => {
    const profile = createProductionWorkflowProfile("p", "studio", at);
    expect(profile.steps.find((s) => s.key === "background")?.dependsOn).toEqual(["storyboard"]);
    expect(profile.steps.find((s) => s.key === "color")?.dependsOn).toEqual(["line-art", "background"]);
  });
  it("중복 키, 순환 의존성, 잘못된 동시 작업 수를 거절한다", () => {
    const profile = createProductionWorkflowProfile("p", "solo", at);
    const first = profile.steps[0];
    if (!first) throw new Error("fixture");
    expect(validateProductionWorkflowProfile(base(), { ...profile, steps: [first, first] }).join()).toContain(
      "중복",
    );
    expect(
      validateProductionWorkflowProfile(base(), {
        ...profile,
        steps: [{ ...first, dependsOn: ["storyboard"] }, ...profile.steps.slice(1)],
      }).join(),
    ).toContain("순환");
    expect(
      validateProductionWorkflowProfile(base(), { ...profile, steps: [{ ...first, wipLimit: 0 }] }).join(),
    ).toContain("동시 작업 수");
  });
  it("낡은 설정과 진행 작업이 있는 공정 삭제를 거절한다", () => {
    const aggregate = configured([task("t")]);
    const profile = aggregate.workflowProfile;
    if (!profile) throw new Error("fixture");
    expect(validateProductionWorkflowProfile(aggregate, profile).join()).toContain("최신 설정");
    const steps = profile.steps
      .slice(1)
      .map((step) => ({ ...step, dependsOn: step.dependsOn.filter((key) => key !== "story-lock") }));
    expect(validateProductionWorkflowProfile(aggregate, { ...profile, revision: 2, steps }).join()).toContain(
      "진행할 작업",
    );
  });
  it("기존 자료와 무관한 새 공정 설정 때문에 레거시 작업을 숨기거나 삭제하지 않는다", () => {
    const aggregate = configured([task("legacy", { processKey: "legacy-process" })]);
    expect(validateProductionWorkflowMutation(aggregate, { ...aggregate })).toEqual([]);
    expect(aggregate.tasks).toHaveLength(1);
  });
});
describe("작업 보드의 원자적 상태 전환", () => {
  it.each(["future", "expired", "wrong-scope"] as const)("%s 배정은 새 담당·검수 배정과 제작 시작에서 제외하고 기존 제목 수정을 보존한다", (kind) => {
    const aggregate = configured([task("t")]);
    const assignment = aggregate.assignments[0];
    if (!assignment) throw new Error("검증용 배정이 없습니다.");
    const invalid = { ...assignment,
      ...(kind === "future" ? { startsAt: "2026-10-01T00:00:00.000Z" } : {}),
      ...(kind === "expired" ? { endsAt: "2026-09-26T00:00:00.000Z" } : {}),
      ...(kind === "wrong-scope" ? { scope: episodeScope("p", "other") } : {}),
    };
    const before = { ...aggregate, assignments: [invalid] };
    const entry = before.tasks[0];
    if (!entry) throw new Error("검증용 작업이 없습니다.");
    expect(() => transitionProductionTaskBatch(before, [{ taskId: entry.id, fromStatus: "ready", toStatus: "in-progress" }], at)).toThrow("활성 담당자");
    expect(validateProductionWorkflowMutation(before, { ...before, tasks: [{ ...entry, title: "기존 작업 제목 수정" }] }, at)).toEqual([]);
    const unassignedEntry = { ...entry, assignmentIds: [], reviewerAssignmentIds: [] };
    const unassigned = { ...before, tasks: [unassignedEntry] };
    for (const assigned of [{ ...unassignedEntry, assignmentIds: [invalid.id] }, { ...unassignedEntry, reviewerAssignmentIds: [invalid.id] }]) {
      expect(validateProductionWorkflowMutation(unassigned, { ...unassigned, tasks: [assigned] }, at).join()).toContain("활동 기간");
    }
  });
  it("선행 조건을 충족한 작업을 이동하고 원본을 보존한다", () => {
    const aggregate = configured([task("t")]);
    const result = transitionProductionTaskBatch(
      aggregate,
      [{ taskId: "t", fromStatus: "ready", toStatus: "in-progress" }],
      at,
    );
    expect(result[0]).toMatchObject({ status: "in-progress", statusChangedAt: at, startedAt: at });
    expect(aggregate.tasks[0]?.status).toBe("ready");
  });
  it("묶음 전체의 동시 작업 수를 검사하고 일부만 이동하지 않는다", () => {
    const aggregate = configured([task("a"), task("b")]);
    expect(() =>
      transitionProductionTaskBatch(
        aggregate,
        [
          { taskId: "a", fromStatus: "ready", toStatus: "in-progress" },
          { taskId: "b", fromStatus: "ready", toStatus: "in-progress" },
        ],
        at,
      ),
    ).toThrow("동시 작업 제한");
    expect(aggregate.tasks.every((t) => t.status === "ready")).toBe(true);
  });
  it("낡은 상태, 중복 선택, 승인 우회를 거절한다", () => {
    const aggregate = configured([task("t")]);
    expect(() =>
      transitionProductionTaskBatch(aggregate, [{ taskId: "t", fromStatus: "draft", toStatus: "ready" }], at),
    ).toThrow("workflow-task-conflict");
    expect(() =>
      transitionProductionTaskBatch(
        aggregate,
        [{ taskId: "t", fromStatus: "ready", toStatus: "approved" }],
        at,
      ),
    ).toThrow("고정 검수");
    const entry = { taskId: "t", fromStatus: "ready", toStatus: "in-progress" } as const;
    expect(() => transitionProductionTaskBatch(aggregate, [entry, entry], at)).toThrow("중복");
  });
  it("고정 입력과 담당자 없이 작업을 시작하지 않는다", () => {
    const move = [{ taskId: "t", fromStatus: "ready", toStatus: "in-progress" }] as const;
    expect(() =>
      transitionProductionTaskBatch(configured([task("t", { inputRevisionRefs: [] })]), move, at),
    ).toThrow();
    expect(() =>
      transitionProductionTaskBatch(configured([task("t", { assignmentIds: [] })]), move, at),
    ).toThrow("활성 담당자");
  });
  it("필수 검수자 없이 검수 공정에 진입하지 않는다", () => {
    const entry = task("t", { processKey: "joint-proof", status: "in-progress", outputDeliverableIds: ["output"] });
    const revisionRef = entry.inputRevisionRefs[0];
    if (!revisionRef) throw new Error("검증용 고정 입력이 없습니다.");
    const aggregate: ProductionProjectAggregate = { ...configured([entry]),
      deliverables: [{ id: "output", projectId: "p", scope: projectScope("p"), type: "원고", expectedFormat: "PNG", completionCriteria: ["교정"], currentSubmissionId: "submission", approvedSubmissionId: null }],
      submissions: [{ id: "submission", projectId: "p", deliverableId: "output", revisionRef, submittedByAssignmentId: "assignment:owner:producer",
        submittedAt: at, status: "submitted", inputRevisionRefs: entry.inputRevisionRefs, evidenceRefs: [] }],
    };
    expect(() =>
      transitionProductionTaskBatch(
        aggregate,
        [{ taskId: "t", fromStatus: "in-progress", toStatus: "internal-review" }],
        at,
      ),
    ).toThrow("검수자 배정");
  });
  it("승인된 산출물 증거 없이 완료하지 않는다", () => {
    const aggregate = configured([task("t", { status: "approved", outputDeliverableIds: ["missing"] })]);
    expect(() =>
      transitionProductionTaskBatch(
        aggregate,
        [{ taskId: "t", fromStatus: "approved", toStatus: "done" }],
        at,
      ),
    ).toThrow("승인된 제출본");
  });
  it("선행 작업 상태만 승인되었거나 최신 제출본이 미승인인 경우 시작하지 않는다", () => {
    const upstream = task("upstream", { status: "done", outputDeliverableIds: ["output"] });
    const downstream = task("downstream", { dependencyTaskIds: [upstream.id] });
    const aggregate = configured([upstream, downstream]);
    const revisionRef = upstream.inputRevisionRefs[0];
    if (!revisionRef) throw new Error("검증용 고정 입력이 없습니다.");
    const transition = [{ taskId: downstream.id, fromStatus: "ready", toStatus: "in-progress" }] as const;
    expect(() => transitionProductionTaskBatch(aggregate, transition, at)).toThrow("선행 작업");
    const reviewed: ProductionProjectAggregate = { ...aggregate,
      deliverables: [{ id: "output", projectId: "p", scope: projectScope("p"), type: "원고", expectedFormat: "PNG",
        completionCriteria: ["교정 완료"], currentSubmissionId: "submission", approvedSubmissionId: "submission" }],
      submissions: [{ id: "submission", projectId: "p", deliverableId: "output", revisionRef,
        submittedByAssignmentId: "assignment:owner:producer", submittedAt: at, status: "approved",
        inputRevisionRefs: upstream.inputRevisionRefs, evidenceRefs: ["review"] }],
    };
    expect(transitionProductionTaskBatch(reviewed, transition, at)[0]?.status).toBe("in-progress");
    const revised = { ...reviewed, deliverables: reviewed.deliverables.map((entry) => ({ ...entry, currentSubmissionId: "replacement", approvedSubmissionId: null })) };
    expect(() => transitionProductionTaskBatch(revised, transition, at)).toThrow("선행 작업");
    const latestOutput = { ...revisionRef, id: "r2", revision: 2, digest: `sha256:${"b".repeat(64)}` };
    const republished = { ...reviewed, submissions: reviewed.submissions.map((entry) => ({ ...entry, revisionRef: latestOutput })) };
    expect(() => transitionProductionTaskBatch(republished, transition, at)).toThrow("현재 승인 버전");
    const pinned = { ...republished, tasks: [upstream, { ...downstream, inputRevisionRefs: [latestOutput] }] };
    expect(transitionProductionTaskBatch(pinned, transition, at)[0]?.status).toBe("in-progress");
  });
  it("실제 현재 제출본 없이 검수 요청을 보낼 수 없다", () => {
    const entry = task("t", { status: "in-progress", outputDeliverableIds: ["missing"], reviewerAssignmentIds: ["assignment:owner:producer"] });
    expect(() => transitionProductionTaskBatch(configured([entry]), [{ taskId: "t", fromStatus: "in-progress", toStatus: "internal-review" }], at)).toThrow("현재 제출본");
  });
  it("일반 수정의 검수 진입은 변경 후 스냅샷의 제출본을 검증하고 변경 전 조회 캐시를 적용하지 않는다", () => {
    const entry = task("t", { status: "in-progress", outputDeliverableIds: ["output"], reviewerAssignmentIds: ["assignment:owner:producer"] });
    const revisionRef = entry.inputRevisionRefs[0];
    if (!revisionRef) throw new Error("검증용 고정 입력이 없습니다.");
    const before = configured([entry]);
    const after: ProductionProjectAggregate = { ...before, tasks: [{ ...entry, status: "internal-review" }],
      deliverables: [{ id: "output", projectId: "p", scope: projectScope("p"), type: "원고", expectedFormat: "PNG",
        completionCriteria: ["교정"], currentSubmissionId: "submission", approvedSubmissionId: null }],
      submissions: [{ id: "submission", projectId: "p", deliverableId: "output", revisionRef,
        submittedByAssignmentId: "assignment:owner:producer", submittedAt: at, status: "submitted",
        inputRevisionRefs: entry.inputRevisionRefs, evidenceRefs: [] }],
    };
    expect(validateProductionWorkflowMutation(before, after, at)).toEqual([]);
    expect(validateProductionWorkflowMutation(before, { ...after, submissions: [] }, at).join()).toContain("현재 제출본");
  });
  it("일반 수정 명령으로도 활성 공정의 동시 작업 제한을 우회하지 못한다", () => {
    const aggregate = configured([task("a", { status: "in-progress" }), task("b")]);
    const tasks = aggregate.tasks.map((entry) => ({ ...entry, status: "in-progress" as const }));
    expect(validateProductionWorkflowMutation(aggregate, { ...aggregate, tasks }).join()).toContain(
      "동시 작업 제한",
    );
  });
  it("기존 과부하 상태에서 작업을 줄이는 복구 작업은 허용한다", () => {
    const aggregate = configured([
      task("a", { status: "in-progress" }),
      task("b", { status: "in-progress" }),
    ]);
    expect(
      transitionProductionTaskBatch(
        aggregate,
        [{ taskId: "a", fromStatus: "in-progress", toStatus: "paused" }],
        at,
      )[0]?.status,
    ).toBe("paused");
  });
});

function episodeProject(tasks: readonly ProductionTask[] = []): ProductionProjectAggregate {
  const aggregate = configured(tasks);
  return {
    ...aggregate,
    episodes: ["episode-a", "episode-b"].map((episodeId) => ({
      id: episodeId,
      projectId: "p",
      episodeId,
      revision: 1,
      state: "episode-planning",
      narrativeRevisionRef: null,
      visualRevisionRef: null,
      integratedRevisionRef: null,
      activeHandoffId: null,
      openBlockerCount: 0,
      storyLockApproved: false,
      thumbnailLockApproved: false,
      jointProofApproved: false,
      creditPreflightPassed: false,
      publicationPreflightPassed: false,
      updatedAt: at,
    })),
  };
}
describe("회차 공정 생성", () => {
  const instance = "00000000-0000-4000-8000-000000000001";
  it("기존 작업은 유지하고 빠진 공정만 만들며 반복 생성은 중복되지 않는다", () => {
    const aggregate = episodeProject();
    const tasks = buildProductionWorkflowTasks(aggregate, "episode-a", instance, at);
    expect(tasks).toHaveLength(4);
    expect(tasks.every((task) => task.status === "draft")).toBe(true);
    expect(tasks[1]?.dependencyTaskIds).toEqual([tasks[0]?.id]);
    expect(buildProductionWorkflowTasks({ ...aggregate, tasks }, "episode-a", instance, at)).toEqual([]);
    expect(aggregate.tasks).toEqual([]);
  });
  it("다른 회차에서 이미 사용한 생성 ID로 원래 작업을 덮어쓰지 않는다", () => {
    const aggregate = episodeProject();
    const tasks = buildProductionWorkflowTasks(aggregate, "episode-a", instance, at);
    expect(() => buildProductionWorkflowTasks({ ...aggregate, tasks }, "episode-b", instance, at)).toThrow(
      "다른 회차",
    );
  });
  it("선행 공정에 작업이 여러 개이면 모두 의존성으로 연결한다", () => {
    const scope = episodeScope("p", "episode-a");
    const aggregate = episodeProject([task("story-1", { scope }), task("story-2", { scope })]);
    const tasks = buildProductionWorkflowTasks(aggregate, "episode-a", instance, at);
    expect(tasks.find((entry) => entry.processKey === "storyboard")?.dependencyTaskIds).toEqual([
      "story-1",
      "story-2",
    ]);
  });
  it("유효하지 않은 생성 ID와 존재하지 않는 회차를 거절한다", () => {
    expect(() => buildProductionWorkflowTasks(episodeProject(), "episode-a", "-".repeat(36), at)).toThrow(
      "식별자",
    );
    expect(() => buildProductionWorkflowTasks(episodeProject(), "missing", instance, at)).toThrow("회차");
  });
  it("담당 후보가 둘이면 자동 배정하지 않는다", () => {
    const aggregate = episodeProject();
    const owner = aggregate.assignments[0];
    if (!owner) throw new Error("fixture");
    const assignments = [
      { ...owner, id: "writer-a", roleType: "writer" as const },
      { ...owner, id: "writer-b", roleType: "writer" as const },
    ];
    const tasks = buildProductionWorkflowTasks({ ...aggregate, assignments }, "episode-a", instance, at);
    expect(tasks.find((entry) => entry.processKey === "story-lock")?.assignmentIds).toEqual([]);
  });
});
describe("설명과 참조 무결성", () => {
  it("존재하지 않는 선행 작업과 중복 블록을 거절한다", () => {
    const aggregate = configured([task("t")]);
    const tasks = [
      task("t", {
        dependencyTaskIds: ["missing"],
        briefBlocks: [
          { id: "b", kind: "paragraph", text: "a" },
          { id: "b", kind: "paragraph", text: "b" },
        ],
      }),
    ];
    const issues = validateProductionWorkflowMutation(aggregate, { ...aggregate, tasks }).join(" ");
    expect(issues).toContain("선행 작업");
    expect(issues).toContain("블록 식별자");
  });
});

describe("이전 회차 공정 키의 호환성", () => {
  it("기존 story 작업을 story-lock과 같은 공정으로 세고 중복 생성하지 않는다", () => {
    const aggregate = episodeProject([
      task("legacy", { processKey: "story", scope: episodeScope("p", "episode-a"), status: "in-progress" }),
    ]);
    const created = buildProductionWorkflowTasks(
      aggregate,
      "episode-a",
      "00000000-0000-4000-8000-000000000010",
      at,
    );
    expect(created.some((entry) => entry.processKey === "story-lock")).toBe(false);
    expect(created.find((entry) => entry.processKey === "storyboard")?.dependencyTaskIds).toEqual(["legacy"]);
    const next = { ...aggregate, tasks: [...aggregate.tasks, task("another", { status: "in-progress" })] };
    expect(validateProductionWorkflowMutation(aggregate, next).join()).toContain("동시 작업 제한");
  });
  it("같은 의미의 공정을 다른 키로 두 번 등록하지 못한다", () => {
    const profile = createProductionWorkflowProfile("p", "solo", at);
    const first = profile.steps[0];
    if (!first) throw new Error("fixture");
    expect(
      validateProductionWorkflowProfile(base(), {
        ...profile,
        steps: [...profile.steps, { ...first, key: "story" }],
      }).join(),
    ).toContain("같은 의미");
  });
});

describe("웹툰 유형 프리셋", () => {
  it.each([
    ["monochrome-manga", 8],
    ["background-split", 9],
    ["proof-heavy", 10],
    ["specialized-assistant-division", 13],
    ["story-adaptation-collaboration", 8],
    ["webnovel-review", 4],
    ["animation-production", 7],
  ] as const)("%s 프리셋이 검증을 통과하는 프로필을 만든다", (preset, count) => {
    const profile = createProductionWorkflowPresetProfile("p", preset, at);
    expect(profile.name).toBe(PRODUCTION_WORKFLOW_PRESETS[preset]);
    expect(profile.steps).toHaveLength(count);
    expect(validateProductionWorkflowProfile(base(), profile)).toEqual([]);
  });
  it("세분화 어시 분업 프리셋은 각색·러프·선화어시·밑색어시·명암어시·이펙트어시·식자어시 단계를 연결한다", () => {
    const steps = createProductionWorkflowPresetProfile("p", "specialized-assistant-division", at).steps;
    expect(steps.map((s) => s.defaultRole)).toEqual([
      "writer",
      "adaptation-writer",
      "storyboard-artist",
      "associate-artist",
      "line-artist",
      "line-assistant",
      "background-assistant",
      "flat-color-assistant",
      "shading-assistant",
      "effect-assistant",
      "lettering-assistant",
      "editor",
      "producer",
    ]);
    expect(steps.find((s) => s.key === "shading")?.dependsOn).toEqual(["flat-color", "background-3d"]);
  });
  it("흑백 만화 프리셋은 채색 대신 톤 공정을 둔다", () => {
    const keys = createProductionWorkflowPresetProfile("p", "monochrome-manga", at).steps.map((step) => step.key);
    expect(keys).toContain("tone");
    expect(keys).not.toContain("color");
  });
  it("배경 분리 프리셋은 배경 합성이 선화와 함께 채색의 선행이다", () => {
    const steps = createProductionWorkflowPresetProfile("p", "background-split", at).steps;
    expect(steps.find((step) => step.key === "background-compose")?.dependsOn).toEqual(["background-draft"]);
    expect(steps.find((step) => step.key === "color")?.dependsOn).toEqual(["line-art", "background-compose"]);
  });
  it("검수 강화 프리셋은 교정과 검수 사이에 수정 반영을 둔다", () => {
    const steps = createProductionWorkflowPresetProfile("p", "proof-heavy", at).steps;
    expect(steps.find((step) => step.key === "proof-revision")?.dependsOn).toEqual(["first-proof"]);
    expect(steps.find((step) => step.key === "final-proof")?.dependsOn).toEqual(["proof-revision"]);
  });
  it("웹소설 검수 프리셋은 4단계 DAG와 검수 필수 단계를 구성한다", () => {
    const steps = createProductionWorkflowPresetProfile("p", "webnovel-review", at).steps;
    expect(steps.map((step) => [step.key, step.dependsOn, step.reviewRequired])).toEqual([
      ["manuscript-intake", [], false],
      ["proofread-polish", ["manuscript-intake"], true],
      ["continuity-check", ["proofread-polish"], true],
      ["editorial-approval", ["continuity-check"], true],
    ]);
  });
  it("애니메이션 제작 프리셋은 7단계 병렬 DAG와 원화·시사 검수 필수를 구성한다", () => {
    const steps = createProductionWorkflowPresetProfile("p", "animation-production", at).steps;
    expect(steps.map((step) => [step.key, step.defaultRole, step.dependsOn, step.reviewRequired])).toEqual([
      ["story-lock", "writer", [], false],
      ["layout", "layout-artist", ["story-lock"], false],
      ["key-animation", "key-animator", ["layout"], true],
      ["inbetween", "inbetween-animator", ["key-animation"], false],
      ["paint-bg", "colorist", ["layout"], false],
      ["compositing", "compositor", ["inbetween", "paint-bg"], false],
      ["final-proof", "editor", ["compositing"], true],
    ]);
  });
  it("미종결 작업 수는 닫힌 상태를 제외하고 공정별로 센다", () => {
    const tasks = [
      task("open", { processKey: "color", status: "in-progress" }),
      task("closed", { processKey: "color", status: "done" }),
      task("legacy-open", { processKey: "story", status: "ready" }),
    ];
    expect(countOpenProductionTasksForStep(tasks, "color")).toBe(1);
    expect(countOpenProductionTasksForStep(tasks, "story-lock")).toBe(1);
    expect(countOpenProductionTasksForStep(tasks, "lettering")).toBe(0);
  });
});

describe("공정 안전 경계 (범위·기획 별칭·검수자 유지·자동화)", () => {
  it("workflowProfile이 없어도 범위 밖·기간 만료 배정 추가와 잘못된 선행 작업을 차단한다", () => {
    const original = base();
    const assignment = original.assignments[0]!;
    const outOfScope = { ...assignment, id: "assign-ep1", scope: episodeScope("p", "episode-1") };
    const before = {
      ...original,
      assignments: [assignment, outOfScope],
      tasks: [task("t1", { scope: episodeScope("p", "episode-2"), status: "draft", assignmentIds: [] })],
    };
    const after = {
      ...before,
      tasks: [{ ...before.tasks[0]!, assignmentIds: ["assign-ep1"] }],
    };

    expect(validateProductionWorkflowMutation(before, after, at).join()).toContain("작업 범위");
  });

  it("planning 공정 키를 story-lock으로 정규화하고 자동화 후속 draft 작업을 허용한다", () => {
    expect(canonicalProductionProcessKey("planning")).toBe("story-lock");

    const withProfile = {
      ...base(),
      workflowProfile: createProductionWorkflowProfile("p", "solo", at),
    };
    const planningDraft = task("draft-planning", {
      processKey: "planning",
      status: "draft",
      assignmentIds: ["assignment:owner:producer"],
    });
    expect(validateProductionWorkflowMutation(
      withProfile,
      { ...withProfile, tasks: [planningDraft] },
      at,
    )).toEqual([]);

    const automationRule = {
      id: "rule-1",
      projectId: "p",
      name: "후속 확인",
      trigger: "manual" as const,
      conditions: [],
      actions: [{
        type: "create-task" as const,
        title: "확인",
        processKey: "producer-follow-up",
        assignmentIds: ["assignment:owner:producer"],
        dueInHours: 4,
      }],
      failurePolicy: "require-review" as const,
      enabled: true,
      revision: 1,
      lastEvaluatedAt: null,
      createdByAssignmentId: "assignment:owner:producer",
      updatedAt: at,
    };
    const withAutomation = {
      ...withProfile,
      automationRules: [automationRule],
    };
    const automationTask = task("automation-task:rule-1:source:2026-09-27", {
      processKey: "producer-follow-up",
      status: "draft",
    });
    expect(validateProductionWorkflowMutation(
      withAutomation,
      { ...withAutomation, tasks: [automationTask] },
      at,
    )).toEqual([]);
  });

  it("이미 internal-review 또는 external-review 상태인 작업에서 검수자를 모두 제거하는 수정을 거절한다", () => {
    const entry = task("t-review", {
      processKey: "joint-proof",
      status: "internal-review",
      reviewerAssignmentIds: ["assignment:owner:producer"],
      outputDeliverableIds: ["output"],
    });
    const before = {
      ...base(),
      workflowProfile: createProductionWorkflowProfile("p", "solo", at),
      tasks: [entry],
    };

    for (const reviewStatus of ["internal-review", "external-review"] as const) {
      const current = { ...before, tasks: [{ ...entry, status: reviewStatus }] };
      const dropped = { ...current, tasks: [{ ...entry, status: reviewStatus, reviewerAssignmentIds: [] }] };
      expect(validateProductionWorkflowMutation(current, dropped, at).join()).toContain("검수자 배정");
    }
  });
});
