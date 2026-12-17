import { describe, expect, it } from "vitest";

import {
  acceptDialogueSuggestion,
  createDialogueSuggestion,
  effectiveDialogueText,
  partiallyAcceptDialogueSuggestion,
  rejectDialogueSuggestion,
  reopenDialogueSuggestion,
  summarizeDialogueSuggestions,
  type DialogueSuggestion,
  type DialogueSuggestionResult,
} from "./dialogue-suggestion-model";

function mustOk(result: DialogueSuggestionResult): DialogueSuggestion {
  if (!result.ok) throw new Error(`expected ok, got ${result.code}`);
  return result.suggestion;
}

function suggestion(): DialogueSuggestion {
  return mustOk(
    createDialogueSuggestion({
      id: "s1",
      cutId: "cut-7",
      speakerId: "hero",
      kind: "dialogue",
      originalText: "나는 간다.",
      suggestedText: "…간다. 지금.",
      voiceCardRef: { voiceCardId: "voice-hero", label: "주인공 말투", version: 2 },
      rationale: "말투 카드의 짧은 문장 습관에 맞춤",
      createdBy: "writer-1",
      createdAt: "2026-12-17T10:00:00+09:00",
    }),
  );
}

const decision = { actorId: "creator", at: "2026-12-17T11:00:00+09:00" };

describe("createDialogueSuggestion", () => {
  it("원문을 보존한 채 대기 상태로 만들어지고 말투 카드 참조를 들고 있다", () => {
    const created = suggestion();
    expect(created.status).toBe("pending");
    expect(created.originalText).toBe("나는 간다.");
    expect(created.voiceCardRef?.voiceCardId).toBe("voice-hero");
    expect(created.history.map((event) => event.type)).toEqual(["created"]);
    expect(effectiveDialogueText(created)).toBe("나는 간다.");
  });

  it("빈 제안문과 원문과 똑같은 제안문은 만들 수 없다", () => {
    const base = {
      id: "s2",
      kind: "narration" as const,
      originalText: "밤이 깊었다.",
      createdBy: "writer-1",
      createdAt: "2026-12-17T10:00:00+09:00",
    };
    const empty = createDialogueSuggestion({ ...base, suggestedText: "  " });
    expect(empty.ok).toBe(false);
    if (!empty.ok) expect(empty.code).toBe("empty-suggestion");

    const same = createDialogueSuggestion({ ...base, suggestedText: "밤이 깊었다." });
    expect(same.ok).toBe(false);
    if (!same.ok) expect(same.code).toBe("same-as-original");
  });

  it("원문이 비어 있는 새 대사 제안은 만들 수 있다", () => {
    const created = mustOk(
      createDialogueSuggestion({
        id: "s3",
        kind: "dialogue",
        originalText: "",
        suggestedText: "여기야.",
        createdBy: "writer-1",
        createdAt: "2026-12-17T10:00:00+09:00",
      }),
    );
    expect(effectiveDialogueText(created)).toBe("");
  });
});

describe("제안 결정(채택/거절/부분 채택)", () => {
  it("채택하면 반영 텍스트는 제안문이 되고 원문은 그대로 남는다", () => {
    const accepted = mustOk(acceptDialogueSuggestion(suggestion(), decision));
    expect(accepted.status).toBe("accepted");
    expect(accepted.originalText).toBe("나는 간다.");
    expect(effectiveDialogueText(accepted)).toBe("…간다. 지금.");
    expect(accepted.history.map((event) => event.type)).toEqual(["created", "accepted"]);
    expect(accepted.history[1]?.appliedText).toBe("…간다. 지금.");
  });

  it("거절하면 반영 텍스트는 원문이다", () => {
    const rejected = mustOk(rejectDialogueSuggestion(suggestion(), decision));
    expect(rejected.status).toBe("rejected");
    expect(effectiveDialogueText(rejected)).toBe("나는 간다.");
  });

  it("부분 채택은 다듬은 텍스트가 반영되고, 빈 텍스트는 막힌다", () => {
    const partial = mustOk(
      partiallyAcceptDialogueSuggestion(suggestion(), "간다. 지금.", decision),
    );
    expect(partial.status).toBe("partially-accepted");
    expect(partial.partialText).toBe("간다. 지금.");
    expect(effectiveDialogueText(partial)).toBe("간다. 지금.");
    expect(partial.originalText).toBe("나는 간다.");

    const empty = partiallyAcceptDialogueSuggestion(suggestion(), " ", decision);
    expect(empty.ok).toBe(false);
    if (!empty.ok) expect(empty.code).toBe("empty-partial-text");
  });

  it("이미 결정된 제안은 다시 결정할 수 없고, 되돌리면 이력이 쌓인 채 대기로 돌아간다", () => {
    const accepted = mustOk(acceptDialogueSuggestion(suggestion(), decision));
    const again = rejectDialogueSuggestion(accepted, decision);
    expect(again.ok).toBe(false);
    if (!again.ok) expect(again.code).toBe("already-decided");

    const reopened = mustOk(reopenDialogueSuggestion(accepted, decision));
    expect(reopened.status).toBe("pending");
    expect(reopened.partialText).toBeUndefined();
    expect(reopened.history.map((event) => event.type)).toEqual([
      "created",
      "accepted",
      "reopened",
    ]);
    expect(effectiveDialogueText(reopened)).toBe("나는 간다.");

    const reopenPending = reopenDialogueSuggestion(reopened, decision);
    expect(reopenPending.ok).toBe(false);
    if (!reopenPending.ok) expect(reopenPending.code).toBe("not-decided");
  });

  it("부분 채택인데 partialText가 없는 깨진 데이터는 원문으로 떨어진다", () => {
    const broken: DialogueSuggestion = { ...suggestion(), status: "partially-accepted" };
    expect(effectiveDialogueText(broken)).toBe("나는 간다.");
  });
});

describe("summarizeDialogueSuggestions", () => {
  it("종류·상태·말투 카드 참조 수를 센다", () => {
    const accepted = mustOk(acceptDialogueSuggestion(suggestion(), decision));
    const narration = mustOk(
      createDialogueSuggestion({
        id: "s4",
        kind: "narration",
        originalText: "아침이 왔다.",
        suggestedText: "새벽빛이 번졌다.",
        createdBy: "writer-1",
        createdAt: "2026-12-17T10:00:00+09:00",
      }),
    );
    const summary = summarizeDialogueSuggestions([accepted, narration]);
    expect(summary.total).toBe(2);
    expect(summary.byKind).toEqual({ dialogue: 1, narration: 1 });
    expect(summary.byStatus.accepted).toBe(1);
    expect(summary.byStatus.pending).toBe(1);
    expect(summary.pendingCount).toBe(1);
    expect(summary.withVoiceCardCount).toBe(1);
  });
});

describe("dialogue-suggestion-model 결정 메모 이력", () => {
  it("채택·되돌리기 메모가 이력에 그대로 남는다", () => {
    const accepted = mustOk(
      acceptDialogueSuggestion(suggestion(), { ...decision, note: "말투에 맞아요" }),
    );
    expect(accepted.history.at(-1)).toMatchObject({ type: "accepted", note: "말투에 맞아요" });

    const reopened = mustOk(
      reopenDialogueSuggestion(accepted, { ...decision, note: "다시 볼게요" }),
    );
    expect(reopened.history.at(-1)).toMatchObject({ type: "reopened", note: "다시 볼게요" });
  });
});
