import { describe, expect, it, vi } from "vitest";

import { STORYWORLD_DEMO_PROJECT } from "../studio-storyworld-causality";
import { normalizeStoryworldProject } from "../studio-storyworld-document";
import { detectCharacterVoiceMismatches } from "../../writing-polish/dialogue-voice-cadence-guard";
import { analyzeReverseWorldview } from "./reverse-style-dna-extractor";
import { enrichReverseWorldviewWithAi } from "./reverse-worldview-ai-enricher";
import {
  buildDialogueVoiceGuardProfiles,
  buildOrgWorldviewCharacterDrafts,
  buildReverseWorldviewBibleMarkdown,
  buildStoryworldMergePatch,
} from "./reverse-worldview-export";
import { parseEpisodeSourcesFromText } from "./reverse-episode-parser";

const EXPORT_SCRIPT = `
1화: 봉인된 계약
장소: 중앙 도서관
컷 1
강혁: "이메일은 secret@example.com 이고, 연락처는 010-1234-5678 이야."
강혁: "백야단이 봉인된 열쇠를 찾고 있어."
서린: "지금은 조심해야 해요. 백야단이 벌써 움직였어요."
[소품: 열쇠]
`.trim();

describe("reverse-worldview-export & ai enricher", () => {
  it("바이블에는 복선의 근거 위치를 남기고 원문은 복선 목록에 옮기지 않는다", () => {
    const report = analyzeReverseWorldview(parseEpisodeSourcesFromText(
      "8화\n1컷 편지를 어디에 숨겼지?\n10화\n1컷\n2컷 편지의 비밀이 드러났다.",
    ), { projectTitle: "편지" });
    const block = buildReverseWorldviewBibleMarkdown(report).split("### 복선 후보")[1]?.split("### 설정 충돌")[0];
    expect(block).toContain("8화 1컷 · 단서");
    expect(block).toContain("10화 2컷 · 회수 후보");
    expect(block).not.toContain("편지를 어디에 숨겼지?");
    expect(block).not.toContain("편지의 비밀이 드러났다.");
  });

  it("StoryworldProject 병합 패치가 스키마 검증을 통과하고 기존 요소를 덮어쓰지 않는다", () => {
    const report = analyzeReverseWorldview(parseEpisodeSourcesFromText(EXPORT_SCRIPT), {
      projectTitle: "봉인된 계약",
    });
    const patch = buildStoryworldMergePatch(STORYWORLD_DEMO_PROJECT, report);
    expect(() => normalizeStoryworldProject(patch.merged)).not.toThrow();
    expect(patch.addedCharacters).toBeGreaterThanOrEqual(2);
    expect(patch.merged.characters.length).toBe(STORYWORLD_DEMO_PROJECT.characters.length + patch.addedCharacters);
    expect(patch.merged.scenes.length).toBe(STORYWORLD_DEMO_PROJECT.scenes.length + patch.addedScenes);
  });

  it("org-worldview 초안, dialogue-voice-cadence-guard 규칙, Markdown 바이블을 정확히 생성한다", () => {
    const report = analyzeReverseWorldview(parseEpisodeSourcesFromText(EXPORT_SCRIPT), {
      projectTitle: "봉인된 계약",
    });
    const orgDrafts = buildOrgWorldviewCharacterDrafts(report);
    // 인물에 직접 근거가 없는 대표 세력(report.factions[0])을 일괄 부여하지 않는다.
    expect(orgDrafts.some((draft) => draft.name === "강혁" && draft.faction === "")).toBe(true);
    expect(orgDrafts.every((draft) => draft.faction === "")).toBe(true);

    const profiles = buildDialogueVoiceGuardProfiles(report);
    expect(profiles.length).toBeGreaterThanOrEqual(2);
    const guardResult = detectCharacterVoiceMismatches(
      [{ id: "u1", characterId: profiles.find((p) => p.name === "강혁")!.characterId, text: "지금 보고하겠습니다." }],
      profiles,
    );
    expect(guardResult.mismatchCount).toBeGreaterThan(0);

    const markdown = buildReverseWorldviewBibleMarkdown(report);
    expect(markdown).toContain("# 봉인된 계약 — 역분석 세계관 바이블");
    expect(markdown).toContain("[실측]");
    expect(markdown).toContain("백야단");
  });

  it("선택적 AI 보강은 개인정보를 마스킹한 뒤 전송하고 실패 시 안전하게 온디바이스 결과를 유지한다", async () => {
    const report = analyzeReverseWorldview(parseEpisodeSourcesFromText(EXPORT_SCRIPT), {
      projectTitle: "secret@example.com 연락 010-1234-5678",
    });
    const completeMock = vi.fn().mockResolvedValue({
      ok: true,
      data: {
        provider: "user",
        model: "test-model",
        content: JSON.stringify({
          candidates: [
            {
              category: "faction-motive",
              title: "백야단의 숨은 목적",
              summary: "봉인된 열쇠로 도서관 기록을 통제하려는 후보 가설이에요.",
              basedOnEpisodes: [1],
            },
          ],
        }),
      },
    });
    const okOutcome = await enrichReverseWorldviewWithAi(report, { complete: completeMock });
    expect(okOutcome.ok).toBe(true);
    const sentPrompt = completeMock.mock.calls[0]?.[1] as string;
    expect(sentPrompt).not.toContain("secret@example.com");
    expect(sentPrompt).not.toContain("010-1234-5678");
    if (okOutcome.ok) {
      expect(okOutcome.enrichment.redactedCount).toBeGreaterThanOrEqual(2);
      expect(okOutcome.enrichment.candidates[0]?.basis).toBe("inferred");
    }

    const failMock = vi.fn().mockResolvedValue({ ok: false, code: "login_required", error: "로그인 필요" });
    const failOutcome = await enrichReverseWorldviewWithAi(report, { complete: failMock });
    expect(failOutcome.ok).toBe(false);
  });
});
