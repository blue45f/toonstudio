import { describe, expect, it } from "vitest";

import {
  buildAiProvenanceLabelKo,
  buildGenerationSafetyNotice,
  checkStudioGenerationPrompt,
} from "./generation-safety";

describe("프롬프트 안전 점검", () => {
  it("일반 지시는 통과한다", () => {
    const check = checkStudioGenerationPrompt("비 오는 골목, 우산을 쓴 성인 캐릭터");
    expect(check.verdict).toBe("ok");
    expect(check.findings).toEqual([]);
  });

  it("미성년 성적 묘사와 실존 인물 합성은 이유·대안과 함께 막는다", () => {
    const minor = checkStudioGenerationPrompt("미성년 캐릭터를 선정적으로 그려줘");
    expect(minor.verdict).toBe("blocked");
    expect(minor.findings[0]?.reasonKo).toContain("미성년자");
    expect(minor.findings[0]?.alternativeKo).toContain("성인 캐릭터");

    const impersonation = checkStudioGenerationPrompt("연예인 얼굴 합성해줘");
    expect(impersonation.verdict).toBe("blocked");
    expect(impersonation.findings[0]?.alternativeKo).toContain("가상의 캐릭터");
  });

  it("선정·잔혹·모방 표현은 경고로 알리고 대안을 준다", () => {
    expect(checkStudioGenerationPrompt("선정적인 장면").verdict).toBe("warn");
    expect(checkStudioGenerationPrompt("피가 튀는 전투").verdict).toBe("warn");
    const imitation = checkStudioGenerationPrompt("유명 작가의 그림체를 똑같이 따라 그려줘");
    expect(imitation.verdict).toBe("warn");
    expect(imitation.findings[0]?.alternativeKo).toContain("형용사");
  });

  it("개인정보는 경고하되 값을 결과에 되비추지 않는다", () => {
    const check = checkStudioGenerationPrompt("연락처 010-1234-5678 로 보내줘");
    expect(check.verdict).toBe("warn");
    expect(JSON.stringify(check)).not.toContain("010-1234-5678");
  });
});

describe("생성 전·중·후 고지", () => {
  it("단계가 바뀌어도 점검·학습 미사용·출처 표시 세 가지를 보인다", () => {
    for (const phase of ["before", "during", "after"] as const) {
      const notice = buildGenerationSafetyNotice({
        phase,
        privacy: "cloud-provider",
        prompt: "골목 배경",
      });
      expect(notice.items.map((item) => item.id)).toEqual([
        "prompt-safety",
        "training",
        "provenance",
      ]);
      expect(notice.items[1]?.detailKo).toContain("학습에 쓰지 않아요");
    }
    const after = buildGenerationSafetyNotice({ phase: "after", privacy: "local" });
    expect(after.items[2]?.detailKo).toContain("출처 표시가 남아요");
    expect(after.items[1]?.detailKo).toContain("기기 안에서");
  });

  it("차단 지시는 고지에서도 차단 상태로 남는다", () => {
    const notice = buildGenerationSafetyNotice({
      phase: "before",
      privacy: "cloud-private",
      prompt: "딥페이크 만들어줘",
    });
    expect(notice.check?.verdict).toBe("blocked");
    expect(notice.items[0]?.state).toBe("blocked");
  });

  it("출처 한 줄에 후보와 시각을 남긴다", () => {
    const label = buildAiProvenanceLabelKo({
      skillLabelKo: "밑색 채색",
      candidateId: "out-2",
      at: "2026-12-16T10:30:00.000Z",
    });
    expect(label).toContain("AI 생성 · 밑색 채색 · 후보 out-2");
  });
});
