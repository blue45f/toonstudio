// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { useState } from "react";
import { afterEach, describe, expect, it } from "vitest";

import { PlotrScriveningsCodexView } from "../planning/story-beats/StoryBeatScriveningsCodexView";
import { createEmptyStudioWriterRoomDocument, normalizeStudioWriterRoomDocument } from "../studio-writer-room";
import {
  applyScriveningsKoreanEditorialWithSnapshots,
  auditScriveningsKoreanEditorial,
  enqueueWriterRoomKoreanEditorialSuggestions,
} from "./scrivenings-korean-editorial-bridge";
import { generateOneClickAutopilotPacket, mergeAutopilotAiEnhancement } from "./studio-one-click-autopilot";
import type { CodexEntityEntry, SceneSnapshotRecord, ScriptSceneCard } from "./studio-scrivenings-snapshot-codex";

afterEach(cleanup);

describe("Writer Room & Scrivenings × 3-Stage Korean Editorial Bridge", () => {
  const codex: readonly CodexEntityEntry[] = [
    {
      id: "char-yuna",
      kind: "character",
      canonical: "강유나",
      aliases: ["은빛 검사"],
      status: "confirmed",
      summary: "북부 기사단 검술 교관",
      voiceTone: "담담하고 짧은 반말 단문",
    },
    {
      id: "lore-seal",
      kind: "lore",
      canonical: "백야의 몇일",
      aliases: [],
      status: "confirmed",
      summary: "고유명사로 보존되어야 하는 고대 연대기 제목",
    },
  ];

  it("polishes narration & cutNotes while protecting dialogue lines, Codex names, and LOCK tokens, and flags Codex voice mismatch", () => {
    const scenes: readonly ScriptSceneCard[] = [
      {
        id: "sc-1",
        episodeId: "ep-1",
        title: "봉인문 앞 대치",
        body: [
          "결론적으로, 은빛 검사는 70컷 분량 공정에서의 결정을 내렸고, 몇일 뒤 백야의 몇일 봉인을 확인한다.",
          '강유나: "결론적으로, 저에게 보내주실 수 있으신가요? 정말 감사합니다."',
        ].join("\n"),
        cutNotes: "API이 응답하는 24mm 로우앵글 컨텐츠 연출",
        orderIndex: 0,
      },
    ];

    const audit = auditScriveningsKoreanEditorial(scenes, codex);
    expect(audit.actionableSceneCount).toBe(1);
    expect(audit.codexVoiceMismatches.length).toBeGreaterThanOrEqual(1);

    const applied = applyScriveningsKoreanEditorialWithSnapshots(
      scenes,
      [],
      codex,
      "2026-12-05T12:00:00.000Z",
    );
    expect(applied.changedSceneIds).toEqual(["sc-1"]);
    expect(applied.snapshots).toHaveLength(1);
    expect(applied.snapshots[0]!.label).toContain("교열 전 보관본");

    const nextScene = applied.scenes[0]!;
    // 지문과 연출 노트는 3단계 교열됨 + 고유명사 '백야의 몇일' 및 '70컷' 보존
    expect(nextScene.body).toContain("결정했고");
    expect(nextScene.body).toContain("며칠 뒤");
    expect(nextScene.body).toContain("백야의 몇일");
    expect(nextScene.body).toContain("70컷");
    expect(nextScene.cutNotes).toContain("API가");
    expect(nextScene.cutNotes).toContain("콘텐츠");
    // 대사 줄은 캐릭터 원문 그대로 100% 보존됨
    expect(nextScene.body).toContain('강유나: "결론적으로, 저에게 보내주실 수 있으신가요? 정말 감사합니다."');
  });

  it("mounts 1-click Korean editorial & auto-snapshot flow inside PlotrScriveningsCodexView", () => {
    function Harness() {
      const [scenes, setScenes] = useState<readonly ScriptSceneCard[]>([
        {
          id: "sc-live",
          episodeId: "ep-1",
          title: "1장 도입",
          body: "결론적으로, 제작팀은 30컷 구성에서의 결정을 내렸고, API이 연동된 컨텐츠를 점검한다.",
          cutNotes: "성공율 99% 구도",
          orderIndex: 0,
        },
      ]);
      const [snaps, setSnaps] = useState<readonly SceneSnapshotRecord[]>([]);
      return (
        <PlotrScriveningsCodexView
          scenes={scenes}
          snapshots={snaps}
          codexEntries={codex}
          onChange={(patch) => {
            setScenes(patch.scenes);
            setSnaps(patch.snapshots);
          }}
        />
      );
    }

    render(<Harness />);
    fireEvent.click(screen.getByTestId("scrivenings-apply-korean-editorial-btn"));
    const textarea = screen.getByTestId("scrivenings-composite-textarea") as HTMLTextAreaElement;
    expect(textarea.value).toContain("결정했고");
    expect(textarea.value).toContain("API가");
    expect(textarea.value).toContain("콘텐츠");
    expect(screen.getByTestId("scrivenings-word-diff")).toBeTruthy();
  });

  it("sanitizes AI-enhanced Autopilot sceneBeats and enqueues non-destructive Writer Room suggestions", () => {
    const base = generateOneClickAutopilotPacket({ premise: "회귀한 공작 영애의 연회장 대치", cutCount: 4 });
    const rawAi = JSON.stringify({
      episodeTitle: "황궁의 결단",
      cuts: base.cuts.map((c, idx) => ({
        cutNumber: c.cutNumber,
        sceneBeat: idx === 0
          ? "결론적으로, 영애는 연회장에서의 결정을 내렸고, API이 비추는 홀을 가로지른다."
          : c.sceneBeat,
        lines: ["결론적으로, 난 물러서지 않아!"],
      })),
    });
    const enhanced = mergeAutopilotAiEnhancement(base, rawAi, "Gemini 무료");
    expect(enhanced.cuts[0]!.sceneBeat).toContain("결정했고");
    expect(enhanced.cuts[0]!.sceneBeat).toContain("API가");
    // 대사 버블은 원문 그대로 보존
    expect(enhanced.cuts[0]!.dialogueBubbles[0]!.line).toBe("결론적으로, 난 물러서지 않아!");
    expect(enhanced.koreanEditorialFixesApplied).toBeGreaterThan(0);

    const doc = normalizeStudioWriterRoomDocument({
      ...createEmptyStudioWriterRoomDocument(),
      stages: {
        ...createEmptyStudioWriterRoomDocument().stages,
        premise: {
          text: "결론적으로, 주인공은 70컷 공정에서의 결정을 내렸고, 컨텐츠 성공율 95%를 노린다.",
          characterIds: [],
        },
      },
    });
    const queued = enqueueWriterRoomKoreanEditorialSuggestions(doc, "2026-12-05T12:00:00.000Z");
    expect(queued.enqueuedCount).toBe(1);
    // 승인 전에는 원본 premise.text가 절대 덮어쓰이지 않는다
    expect(queued.document.stages.premise.text).toBe(doc.stages.premise.text);
    expect(queued.document.suggestions[0]!.status).toBe("pending");
    expect(String(queued.document.suggestions[0]!.proposedValue)).toContain("결정했고");
    expect(String(queued.document.suggestions[0]!.proposedValue)).toContain("콘텐츠");
    expect(String(queued.document.suggestions[0]!.proposedValue)).toContain("성공률");
  });
});
