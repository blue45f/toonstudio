import { describe, expect, it } from "vitest";
import { isStudioAiComicDirectorSessionTitle } from "@toonstudio/contracts/studio-ai-comic-director-limits";

import {
  parseCreateStudioAiComicApprovalInput,
  parseCreateStudioAiComicDirectorSessionInput,
  parseCreateStudioAiComicJobInput,
  parseCreateStudioAiVisualBibleRevisionInput,
  parseUpdateStudioAiComicDirectorSessionInput,
  parseUpdateStudioAiComicJobInput,
} from "./studio-ai-comic-director.contract";
import { studioAiComicDirectorDigest } from "./studio-ai-comic-director.service";

describe("Studio AI Comic Director contracts", () => {
  it("세션의 작품별 장소 선택을 보존하고 손상된 선택은 생성·수정 모두 거절한다", () => {
    const worldSelection = { version: 1, ownerId: "actor-a", places: [{ id: "harbor", instanceId: "instance-a" }], ruleIds: ["sun"] };
    expect(parseCreateStudioAiComicDirectorSessionInput({ title: "작품", payload: { worldSelection } })).toMatchObject({ payload: { worldSelection } });
    expect(parseUpdateStudioAiComicDirectorSessionInput({ expectedRevision: 1, payload: { worldSelection } })).toMatchObject({ payload: { worldSelection } });
    for (const bad of [{ ...worldSelection, ownerId: 1 }, { ...worldSelection, ruleIds: ["sun", "sun"] }, { version: 1 }]) {
      expect(() => parseCreateStudioAiComicDirectorSessionInput({ title: "작품", payload: { worldSelection: bad } })).toThrow("worldSelection");
      expect(() => parseUpdateStudioAiComicDirectorSessionInput({ expectedRevision: 1, payload: { worldSelection: bad } })).toThrow("worldSelection");
    }
  });
  it.each(["가".repeat(160), "가".repeat(161), "㍿".repeat(40), "㍿".repeat(41), " \u3000 ", ` ${"가".repeat(160)} `])(
    "세션 생성과 수정의 제목 한도가 공용 입력 검사와 일치한다", title => {
      if (isStudioAiComicDirectorSessionTitle(title)) {
        expect(parseCreateStudioAiComicDirectorSessionInput({ title }).title).toBe(title.normalize("NFKC").trim());
        expect(parseUpdateStudioAiComicDirectorSessionInput({ expectedRevision: 1, title }).title).toBe(title.normalize("NFKC").trim());
      } else {
        expect(() => parseCreateStudioAiComicDirectorSessionInput({ title })).toThrow("160");
        expect(() => parseUpdateStudioAiComicDirectorSessionInput({ expectedRevision: 1, title })).toThrow("160");
      }
    },
  );
  it("바이블 게시도 세션 CAS를 필수로 받고 공용 입력 계약으로 검증한다", () => {
    expect(parseCreateStudioAiVisualBibleRevisionInput({ expectedSessionRevision: 6, payload: { entries: [] } }))
      .toEqual({ expectedSessionRevision: 6, status: "draft", payload: { entries: [] } });
    expect(() => parseCreateStudioAiVisualBibleRevisionInput({ status: "approved", payload: {} })).toThrow();
    expect(() => parseCreateStudioAiVisualBibleRevisionInput({ expectedSessionRevision: 6, status: "active", payload: {} })).toThrow();
  });
  it("accepts one explicit document scope and stable payload", () => {
    expect(parseCreateStudioAiComicDirectorSessionInput({
      id: "session-1",
      workId: "work-1",
      title: "12화 제작",
      stage: "direction",
      status: "ready",
      payload: { storyText: "대본", scenes: [] },
    })).toEqual({
      id: "session-1",
      workId: "work-1",
      title: "12화 제작",
      stage: "direction",
      status: "ready",
      payload: { storyText: "대본", scenes: [] },
    });

    expect(() => parseCreateStudioAiComicDirectorSessionInput({
      workId: "work-1",
      remixSourceWorkId: "source-1",
    })).toThrow(/cannot belong to work and remix scopes/u);
  });

  it("requires optimistic revision for session updates and approvals", () => {
    expect(parseUpdateStudioAiComicDirectorSessionInput({
      expectedRevision: 4,
      stage: "production",
      status: "generating",
      payload: { selectedIndexes: [1, 2] },
    })).toMatchObject({
      expectedRevision: 4,
      stage: "production",
      status: "generating",
    });
    expect(parseCreateStudioAiComicApprovalInput({
      expectedRevision: 4,
      candidateDigest: "digest-4",
      payload: {},
    })).toEqual({
      expectedRevision: 4,
      candidateDigest: "digest-4",
      payload: {},
    });
    expect(() => parseCreateStudioAiComicApprovalInput({
      expectedRevision: 0,
      candidateDigest: "digest",
    })).toThrow(/expectedRevision/u);
  });

  it("validates durable job progress and event metadata", () => {
    expect(parseCreateStudioAiComicJobInput({
      operationId: "op-1",
      kind: "repair",
      progressTotal: 2,
      payload: { candidateId: "candidate-1" },
    })).toMatchObject({
      operationId: "op-1",
      kind: "repair",
      progressTotal: 2,
      leaseMs: 120_000,
    });
    expect(parseUpdateStudioAiComicJobInput({
      status: "succeeded",
      progressDone: 2,
      progressTotal: 2,
      result: { candidateId: "candidate-2" },
      leaseMs: null,
      eventType: "repair.completed",
    })).toMatchObject({
      status: "succeeded",
      progressDone: 2,
      progressTotal: 2,
      leaseMs: null,
      eventType: "repair.completed",
    });
  });

  it("produces the same digest for objects with different key insertion order", () => {
    expect(studioAiComicDirectorDigest({ b: 2, a: { y: 2, x: 1 } })).toBe(
      studioAiComicDirectorDigest({ a: { x: 1, y: 2 }, b: 2 }),
    );
  });
});
