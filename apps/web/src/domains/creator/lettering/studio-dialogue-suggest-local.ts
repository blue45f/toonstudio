/** 편집기에서 즉시 쓰는 대사 형식화·최근 맥락·로컬 추천만 둔다. 서버 응답 파서와 식자 도구는 필요할 때 로드한다. */
import type { DialogueSuggestionCandidate } from "./studio-dialogue-suggest";

/** 맥락으로 함께 보낼 기존 대사 문자열의 문자수 상한(토큰/과금 방어) — 넘으면 뒤(최근 대사)를 우선한다. */
export const DIALOGUE_SUGGEST_CONTEXT_MAX_CHARS = 1200;

/**
 * 기존 대사 목록(오래된→최신 순으로 들어온다고 가정)을 프롬프트 맥락 문자열로 접는다. 문자수 상한을
 * 넘으면 **앞(오래된 대사)부터** 잘라내 최근 대사가 우선 보존되게 한다 — 장면의 "지금 흐름"을 이어가는
 * 것이 목적이라 최신 대사가 더 중요하다.
 */
export function joinDialogueContextLines(lines: readonly string[], maxChars = DIALOGUE_SUGGEST_CONTEXT_MAX_CHARS): string {
  const nonEmpty = lines.map((l) => l.trim()).filter((l) => l.length > 0);
  if (nonEmpty.length === 0) return "";
  let total = 0;
  const kept: string[] = [];
  for (let i = nonEmpty.length - 1; i >= 0; i--) {
    const line = nonEmpty[i];
    if (total + line.length > maxChars && kept.length > 0) break; // 최소 1줄은 항상 보존.
    kept.unshift(line);
    total += line.length;
  }
  return kept.join("\n");
}

/**
 * 후보 1개를 studio-dialogue.parseDialogueScript 가 그대로 소비하는 미니 문법 한 줄로 형식화한다.
 * narration은 "(텍스트)"로 감싸고(NARRATION_RE가 줄 전체를 괄호로 감싼 형태만 보므로, 텍스트 내부에
 * 괄호가 더 있어도 안전), speech는 화자가 있으면 "이름: 대사", 없으면 대사만(파서가 직전과 반대쪽으로
 * 자동 배정).
 */
export function formatDialogueSuggestionLine(candidate: DialogueSuggestionCandidate): string {
  if (candidate.kind === "narration") return `(${candidate.text})`;
  return candidate.speaker ? `${candidate.speaker}: ${candidate.text}` : candidate.text;
}

export interface DialogueLocalRecommendOptions {
  readonly speaker?: string;
  readonly emotion?: "determination" | "shock" | "joy" | "rage" | "sorrow" | "calm";
}

/**
 * 외부 AI 키가 없거나 스토리보드 컷별 즉시 추천이 필요할 때, 장면 지문·상황 문맥과 감정 톤을
 * 분석해 한국 웹툰 표준 호흡의 대사·나레이션 후보를 결정적으로 생성·추천한다.
 */
export function recommendLocalDialogueCandidates(
  situationText: string,
  options: DialogueLocalRecommendOptions = {},
): readonly DialogueSuggestionCandidate[] {
  const cleaned = situationText.replace(/\s+/gu, " ").trim();
  if (!cleaned) return Object.freeze([]);

  const speaker = options.speaker?.trim() || "주인공";
  const emotion =
    options.emotion ??
    (/결투|공격|검|칼|주먹|폭발|분노/u.test(cleaned)
      ? "rage"
      : /눈빛|숨결|동공|경악|놀라|충격/u.test(cleaned)
        ? "shock"
        : /눈물|울|슬픔|절망/u.test(cleaned)
          ? "sorrow"
          : /웃|미소|행복|기쁨|반가/u.test(cleaned)
            ? "joy"
            : /결심|다짐|각오|반드시|끝내/u.test(cleaned)
              ? "determination"
              : "calm");

  switch (emotion) {
    case "rage":
      return Object.freeze([
        { speaker, text: "더 이상 물러설 곳은 없어. 여기서 끝낸다!", kind: "speech" },
        { speaker, text: "네가 만든 결과야, 끝까지 책임져!", kind: "speech" },
        { speaker: "", text: "거친 숨소리 너머로 팽팽한 살기가 허공을 갈랐다.", kind: "narration" },
      ]);
    case "shock":
      return Object.freeze([
        { speaker, text: "잠깐… 지금 내 눈앞에 있는 게 정말 사실이야?!", kind: "speech" },
        { speaker, text: "그럴 리가 없어… 분명 끝난 일이었잖아.", kind: "speech" },
        { speaker: "", text: "머릿속이 하얗게 멈추고 심장 소리만 귓가를 울렸다.", kind: "narration" },
      ]);
    case "sorrow":
      return Object.freeze([
        { speaker, text: "미안해… 그때 내가 조금만 더 일찍 알았더라면.", kind: "speech" },
        { speaker, text: "아무 말도 하지 마. 지금은 그냥 이대로 있게 해 줘.", kind: "speech" },
        { speaker: "", text: "차마 삼키지 못한 말이 조용히 바닥으로 흩어졌다.", kind: "narration" },
      ]);
    case "joy":
      return Object.freeze([
        { speaker, text: "진짜 너 맞구나! 다시 만나게 될 줄 몰랐어.", kind: "speech" },
        { speaker, text: "드디어 해냈어… 우리 노력이 헛되지 않았어!", kind: "speech" },
        { speaker: "", text: "오랜 기다림 끝에 마침내 따뜻한 봄볕 같은 미소가 번졌다.", kind: "narration" },
      ]);
    case "determination":
      return Object.freeze([
        { speaker, text: "어떤 대가를 치르더라도 이번 기회는 절대 놓치지 않아.", kind: "speech" },
        { speaker, text: "약속했잖아. 끝까지 지켜보라고.", kind: "speech" },
        { speaker: "", text: "흔들리던 눈빛이 이내 단단한 확신으로 바뀌었다.", kind: "narration" },
      ]);
    case "calm":
      return Object.freeze([
        { speaker, text: "천천히 이야기해 봐. 네가 왜 여기까지 왔는지.", kind: "speech" },
        { speaker, text: "아직 결론을 내리기엔 확인해야 할 단서가 남았어.", kind: "speech" },
        { speaker: "", text: "고요한 공기 속에서 두 사람의 시선이 조용히 교차했다.", kind: "narration" },
      ]);
  }
}
