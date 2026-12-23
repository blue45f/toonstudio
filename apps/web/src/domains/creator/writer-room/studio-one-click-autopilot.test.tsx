// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { useState } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

import type { StudioCharacterBibleEntry } from "../studio-character-bible";
import { SFX_LIBRARY } from "../studio-sfx-presets";
import { createEmptyStudioWriterRoomDocument, type StudioWriterRoomDocument } from "../studio-writer-room";
import { projectStudioWriterRoomToCanvasPlan } from "../studio-writer-room-canvas-projection";
import { StudioWriterRoomPanel } from "../workspace/StudioWriterRoomPanel";
import { buildStudioWriterRoomCanvasPages } from "./buildStudioWriterRoomCanvasPages";
import {
  buildWriterRoomDocumentFromAutopilotPacket,
  detectAutopilotGenre,
  generateOneClickAutopilotPacket,
  mergeAutopilotAiEnhancement,
  ONE_CLICK_AUTOPILOT_CUT_COUNTS,
  ONE_CLICK_AUTOPILOT_STARTERS,
} from "./studio-one-click-autopilot";
import { StudioOneClickAutopilotCard } from "./StudioOneClickAutopilotCard";

const SAMPLE_CHARACTERS: readonly StudioCharacterBibleEntry[] = [
  {
    id: "char-sera",
    name: "세라",
    role: "주인공",
    appearance: "은발",
    costume: "드레스",
    colors: [],
    voice: "단호함",
    goal: "생존",
    relationships: [],
    props: [],
    lockedFields: [],
  },
  {
    id: "char-kael",
    name: "카엘",
    role: "대공",
    appearance: "흑발",
    costume: "제복",
    colors: [],
    voice: "낮은 톤",
    goal: "진실 추적",
    relationships: [],
    props: [],
    lockedFields: [],
  },
];

afterEach(cleanup);

describe("studio-one-click-autopilot 순수 엔진", () => {
  it("4종 장르 스타터와 4/6/8컷 조합에서 모든 컷의 대사·SFX·카메라·3D·조명·스크롤 간격을 결정적으로 생성한다", () => {
    const validSfxIds = new Set(SFX_LIBRARY.map((preset) => preset.id));
    expect(ONE_CLICK_AUTOPILOT_STARTERS.map((s) => s.label)).toEqual([
      "로판 첫 만남",
      "현대 서울 골목 추격",
      "학원 옥상 고백",
      "헌터 각성",
    ]);

    for (const starter of ONE_CLICK_AUTOPILOT_STARTERS) {
      for (const cutCount of ONE_CLICK_AUTOPILOT_CUT_COUNTS) {
        const packet = generateOneClickAutopilotPacket({
          premise: starter.premise,
          cutCount,
          genreId: starter.genreId,
        });
        expect(packet.sourceMode).toBe("offline-deterministic");
        expect(packet.cuts).toHaveLength(cutCount);
        expect(packet.heroBgPresetId).toBe(starter.heroBgPresetId);
        expect(packet.lightingDna).toBe(starter.lightingDna);
        expect(packet.peakTensionScore).toBeGreaterThanOrEqual(90);
        expect(packet.totalScrollGapPx).toBeGreaterThan(0);

        for (const cut of packet.cuts) {
          expect(cut.sceneBeat.length).toBeGreaterThan(5);
          expect(cut.dialogueBubbles.length).toBeGreaterThanOrEqual(1);
          expect(validSfxIds.has(cut.sfxCue.presetId)).toBe(true);
          expect(cut.scrollGapPx).toBeGreaterThanOrEqual(60);
          expect(cut.cliffhangerTensionScore).toBeGreaterThan(0);
          expect(cut.cliffhangerTensionScore).toBeLessThanOrEqual(100);
        }
        expect(packet.cuts.at(-1)?.cliffhangerTensionScore).toBe(packet.peakTensionScore);
      }
    }
  });

  it("사용자 자유 한 줄 기획안에서 장르를 추론하고 Writer Room → 캔버스 투영 → 실제 페이지 생성까지 오류 0건으로 완주한다", () => {
    expect(detectAutopilotGenre("황궁에서 회귀한 영애의 첫 거래")).toBe("rofan");
    expect(detectAutopilotGenre("비 오는 서울 골목에서 추격전을 벌이는 형사")).toBe("urban-thriller");
    expect(detectAutopilotGenre("졸업식 날 학교 옥상에서 첫사랑에게 고백한다")).toBe("academy-romance");
    expect(detectAutopilotGenre("지하철 던전에서 청옥검을 뽑아 각성한 헌터")).toBe("hunter-action");
    expect(detectAutopilotGenre("오랜만에 카페에서 마주 앉은 두 친구")).toBe("modern-drama");

    for (const roster of [[], SAMPLE_CHARACTERS]) {
      const base = createEmptyStudioWriterRoomDocument();
      const packet = generateOneClickAutopilotPacket({
        premise: "회귀한 공작 영애가 황궁 대연회장에서 북부 대공과 비밀 계약을 맺는다.",
        cutCount: 6,
        characters: roster,
      });
      const writerRoomDoc = buildWriterRoomDocumentFromAutopilotPacket(base, packet, roster);
      const plan = projectStudioWriterRoomToCanvasPlan(writerRoomDoc, {
        characters: roster,
        canvasWidth: 720,
      });

      expect(plan.applyReadiness.canApply).toBe(true);
      expect(plan.applyReadiness.errorCount).toBe(0);
      expect(plan.panels).toHaveLength(6);

      const pages = buildStudioWriterRoomCanvasPages({ plan, writerRoom: writerRoomDoc, canvasWidth: 720 });
      expect(pages.length).toBeGreaterThanOrEqual(1);
      const elements = pages.flatMap((page) => page.elements);
      const frames = elements.filter((el) => el.type === "frame");
      const bubbles = elements.filter((el) => el.type === "bubble");
      const sfxTexts = elements.filter((el) => el.type === "text");

      expect(frames).toHaveLength(6);
      expect(bubbles.length).toBeGreaterThanOrEqual(6);
      expect(sfxTexts).toHaveLength(6);
      expect(frames[0]?.name).toContain("3D:로판 황궁 대연회장");
    }
  });

  it("무료 AI 보강 응답을 안전하게 병합하고 손상된 JSON에서는 오프라인 패킷을 그대로 보존한다", () => {
    const base = generateOneClickAutopilotPacket({
      premise: "학원 옥상에서 고백하는 순간",
      cutCount: 4,
    });
    const merged = mergeAutopilotAiEnhancement(
      base,
      JSON.stringify({
        episodeTitle: "1화 · 노을이 멈춘 옥상",
        cuts: [
          { cutNumber: 1, sceneBeat: "노을빛이 교복 소매를 물들이며 바람이 멎는다.", lines: ["지금 아니면 영영 못 전할 것 같아."] },
          { cutNumber: 2, sceneBeat: "상대가 난간에서 천천히 고개를 돌린다.", lines: ["무슨 일인데 이렇게 급하게 불렀어?"] },
          { cutNumber: 3, sceneBeat: "두 손이 편지 봉투 위에서 겹쳐진다.", lines: ["3년 동안 품고 있던 내 답이야."] },
          { cutNumber: 4, sceneBeat: "역광 속에서 상대가 환하게 미소 짓는다.", lines: ["나도 같은 마음이었어.", "정말…?"] },
        ],
      }),
      "Gemini 무료",
    );
    expect(merged.sourceMode).toBe("free-ai-enhanced");
    expect(merged.providerLabel).toBe("Gemini 무료");
    expect(merged.episodeTitle).toBe("1화 · 노을이 멈춘 옥상");
    expect(merged.cuts[0]?.dialogueBubbles[0]?.line).toBe("지금 아니면 영영 못 전할 것 같아.");
    expect(merged.cuts[3]?.cameraAngle).toBe(base.cuts[3]?.cameraAngle);

    const malformed = mergeAutopilotAiEnhancement(base, "not-json-at-all");
    expect(malformed).toBe(base);
  });
});

describe("StudioWriterRoomPanel + StudioOneClickAutopilotCard 실연결 UI", () => {
  it("Writer Room 안에서 1클릭 자동완성 → 캔버스 한 번에 배치까지 실제 투영 콜백과 페이지를 생성한다", async () => {
    const createdPageSpy = vi.fn();

    function StatefulWriterRoomHarness() {
      const [doc, setDoc] = useState<StudioWriterRoomDocument>(() => createEmptyStudioWriterRoomDocument());
      const plan = projectStudioWriterRoomToCanvasPlan(doc, {
        characters: SAMPLE_CHARACTERS,
        canvasWidth: 720,
      });

      const handleApplyCanvasPlan = () => {
        const builtPages = buildStudioWriterRoomCanvasPages({ plan, writerRoom: doc, canvasWidth: 720 });
        createdPageSpy(builtPages);
      };

      return (
        <StudioWriterRoomPanel
          open
          onClose={vi.fn()}
          document={doc}
          onChange={setDoc}
          characters={SAMPLE_CHARACTERS}
          canvasPlan={{
            canApply: plan.applyReadiness.canApply,
            pageCount: plan.pageGrouping.pages.length,
            panelCount: plan.panels.length,
            errorCount: plan.applyReadiness.errorCount,
            warningCount: plan.applyReadiness.warningCount,
            diagnosticMessages: plan.diagnostics.map(({ message }) => message),
          }}
          onApplyCanvasPlan={handleApplyCanvasPlan}
        />
      );
    }

    render(<StatefulWriterRoomHarness />);

    fireEvent.click(screen.getByRole("button", { name: "현대 서울 골목 추격" }));
    fireEvent.click(screen.getByRole("button", { name: "8컷" }));
    fireEvent.click(screen.getByRole("button", { name: "1클릭 컷·대사·3D 구도 자동 완성" }));

    await waitFor(() => {
      expect(screen.getByLabelText("자동 완성 콘티 패킷")).toBeTruthy();
    });
    expect(screen.getByText(/서울 야경 네온 골목/u)).toBeTruthy();
    expect(screen.getByText(/클리프행어 긴장도/u)).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "캔버스에 한 번에 배치" }));

    await waitFor(() => {
      expect(createdPageSpy).toHaveBeenCalledTimes(1);
    });
    const builtPages = createdPageSpy.mock.calls[0]?.[0] as ReturnType<typeof buildStudioWriterRoomCanvasPages>;
    const frames = builtPages.flatMap((page) => page.elements).filter((el) => el.type === "frame");
    const bubbles = builtPages.flatMap((page) => page.elements).filter((el) => el.type === "bubble");
    const sfx = builtPages.flatMap((page) => page.elements).filter((el) => el.type === "text");
    expect(frames).toHaveLength(8);
    expect(bubbles.length).toBeGreaterThanOrEqual(8);
    expect(sfx).toHaveLength(8);
  });

  it("무료 AI 대사 보강 옵션을 켜면 보강 응답을 반영하고, 실패 시 오프라인 ₩0 패킷으로 안전 폴백한다", async () => {
    const onApplyDocument = vi.fn();
    const onApplyCanvasPlan = vi.fn();
    const enhanceWithAi = vi.fn().mockRejectedValueOnce(new Error("offline"));

    render(
      <StudioOneClickAutopilotCard
        document={createEmptyStudioWriterRoomDocument()}
        characters={[]}
        onApplyDocument={onApplyDocument}
        onApplyCanvasPlan={onApplyCanvasPlan}
        enhanceWithAi={enhanceWithAi}
      />,
    );

    fireEvent.change(screen.getByLabelText("한 줄 기획안"), {
      target: { value: "헌터가 던전 승강장에서 각성해 검을 뽑는다." },
    });
    fireEvent.click(screen.getByRole("button", { name: "4컷" }));
    fireEvent.click(screen.getByLabelText("무료 AI 대사 보강"));
    fireEvent.click(screen.getByRole("button", { name: "1클릭 컷·대사·3D 구도 자동 완성" }));

    await waitFor(() => {
      expect(onApplyDocument).toHaveBeenCalledTimes(1);
    });
    expect(enhanceWithAi).toHaveBeenCalledTimes(1);
    expect(screen.getByRole("status").textContent).toContain("오프라인 ₩0 엔진");

    fireEvent.click(screen.getByRole("button", { name: "캔버스에 한 번에 배치" }));
    await waitFor(() => {
      expect(onApplyCanvasPlan).toHaveBeenCalledTimes(1);
    });
  });
});
