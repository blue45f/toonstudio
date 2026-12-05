// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { useState } from "react";
import { afterEach, describe, expect, it } from "vitest";

import {
  applyTerminologyUnificationToText,
  auditKoreanAiAndTranslationese,
  inspectKoreanOrthography,
  inspectKoreanStyleConsistency,
  runKoreanThreeStagePipeline,
} from "./korean-editorial-humanizer-style-engine";
import { StudioWritingPolishPanel } from "./StudioWritingPolishPanel";
import type { WritingPolishDocument } from "./studio-writing-polish";

afterEach(cleanup);

describe("Korean Editorial 3-Stage Engine (Humanizer · Orthography · Style Consistency)", () => {
  it("detects KatFishNet C-11 comma, A-7 light verbs, A-9 passive, and preserves LOCK tokens 100%", () => {
    const doc: WritingPolishDocument = {
      id: "syn-1",
      label: "1화 기획 시놉시스",
      kind: "synopsis",
      text: '결론적으로, 제작팀은 2026-12-05 기준 70컷 공정에서의 결정을 내렸고, AI에 의해 생성된 "핵심 대사"와 {{user}} 변수는 그대로 유지한다.',
    };

    const report = auditKoreanAiAndTranslationese(doc);
    expect(report.lockTokensVerified).toBe(true);
    expect(report.overEditBlocked).toBe(false);
    expect(report.estimatedTokenChangePct).toBeLessThanOrEqual(30);
    expect(report.edits.map((e) => e.code)).toEqual(
      expect.arrayContaining(["D-1", "A-7", "A-9", "A-19", "C-11"]),
    );
    expect(report.humanizedText).toContain("2026-12-05");
    expect(report.humanizedText).toContain("70컷");
    expect(report.humanizedText).toContain('"핵심 대사"');
    expect(report.humanizedText).toContain("{{user}}");
    expect(report.humanizedText).toContain("결정했고");
    expect(report.humanizedText).toContain("AI에서 만든");
  });

  it("blocks over-editing (>30% syllable delta) with Grade D and skips dialogue speech quirks", () => {
    const overEditedDoc: WritingPolishDocument = {
      id: "over-1",
      label: "짧은 상투구 문장",
      kind: "synopsis",
      text: "결론적으로, 결정을 내렸고, 경쟁력을 가지고 있다.",
    };
    const blocked = auditKoreanAiAndTranslationese(overEditedDoc);
    expect(blocked.overEditBlocked).toBe(true);
    expect(blocked.grade).toBe("D");
    expect(blocked.humanizedText).toBe(overEditedDoc.text);

    const dlg: WritingPolishDocument = {
      id: "dlg-1",
      label: "주인공 대사",
      kind: "dialogue",
      text: "결론적으로, 난 오늘 결정을 내렸고, 절대 물러서지 않아!",
    };
    const dlgReport = auditKoreanAiAndTranslationese(dlg);
    expect(dlgReport.skippedDialogueGenre).toBe(true);
    expect(dlgReport.edits).toHaveLength(0);
    expect(dlgReport.humanizedText).toBe(dlg.text);
  });

  it("checks Korean orthography & English acronym josa harmony (API가, LLM을, 며칠, 성공률)", () => {
    const doc: WritingPolishDocument = {
      id: "ortho-1",
      label: "기술 제작 가이드",
      kind: "general",
      text: '몇일 동안 API이 응답하지 않아 안되서 점검했고, LLM를 연동해 성공율 98%를 달성했다. "몇일" 인용구는 보존한다.',
    };
    const ortho = inspectKoreanOrthography(doc);
    expect(ortho.correctedText).toContain("며칠 동안");
    expect(ortho.correctedText).toContain("API가");
    expect(ortho.correctedText).toContain("안 돼서");
    expect(ortho.correctedText).toContain("LLM을");
    expect(ortho.correctedText).toContain("성공률");
    expect(ortho.correctedText).toContain('"몇일"');
  });

  it("detects terminology drift, register mixing, date drift, and runs 3-stage pipeline with Undo", () => {
    const docs: readonly WritingPolishDocument[] = [
      {
        id: "d1",
        label: "사업계획 요약",
        kind: "synopsis",
        text: "결론적으로, 2026-12-05 기준 사용자 유입이 늘었습니다. 하지만 일부 유저는 API이 느려 컨텐츠 로딩 지연을 겪어요.",
      },
      {
        id: "d2",
        label: "운영 메모",
        kind: "general",
        text: "2026년 12월 6일 사용자 피드백을 반영한다.",
      },
    ];

    const consistency = inspectKoreanStyleConsistency(docs);
    expect(consistency.registerMixWarnings).toHaveLength(1);
    expect(consistency.hasDateDrift).toBe(true);
    const userDrift = consistency.terminologyDrifts.find((d) => d.recommendedTerm === "사용자");
    expect(userDrift).toBeTruthy();
    expect(applyTerminologyUnificationToText(docs[0]!.text, userDrift!)).not.toContain("유저");

    const piped = runKoreanThreeStagePipeline(docs);
    expect(piped[0]!.changed).toBe(true);
    expect(piped[0]!.nextText).toContain("API가");
    expect(piped[0]!.nextText).toContain("콘텐츠");
    expect(piped[0]!.nextText).not.toContain("유저");

    function Harness() {
      const [liveDocs, setLiveDocs] = useState<readonly WritingPolishDocument[]>(docs);
      return (
        <div>
          <p data-testid="live-doc-text">{liveDocs[0]!.text}</p>
          <StudioWritingPolishPanel
            documents={liveDocs}
            onApplyDocument={(docId, nextText) =>
              setLiveDocs((prev) => prev.map((d) => (d.id === docId ? { ...d, text: nextText } : d)))
            }
          />
        </div>
      );
    }

    render(<Harness />);
    const original = screen.getByTestId("live-doc-text").textContent;
    fireEvent.click(screen.getByTestId("writing-polish-apply-3stage-pipeline"));
    expect(screen.getByTestId("live-doc-text").textContent).toContain("API가");
    expect(screen.getByTestId("live-doc-text").textContent).toContain("콘텐츠");
    expect(screen.getByTestId("live-doc-text").textContent).not.toContain("유저");

    fireEvent.click(screen.getByTestId("writing-polish-editorial-undo-btn"));
    expect(screen.getByTestId("live-doc-text").textContent).toBe(original);
  });
});
