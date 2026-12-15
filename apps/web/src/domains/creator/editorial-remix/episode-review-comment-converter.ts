/**
 * fresh-ideas-review-comment-converter.ts
 *
 * 에피소드 검수 코멘트(PD·편집부·베타리더·독자 댓글)를 정적 분류해
 * 01번 반론 렌즈(softened / balanced / provocative), 적용 경계(falsifiableBoundaryKo),
 * 3·4컷 수정 처방 시드 및 Fresh Ideas 표준 인입 소스(community-comments)로 변환한다.
 *
 * 순수 TypeScript 도메인 모듈 (React/DOM/네트워크/스토리지 무의존).
 */

export type ReviewCommentCategoryId =
  | "pacing-stall"
  | "lore-contradiction"
  | "emotion-whiplash"
  | "staging-clarity"
  | "balloon-overload";

export type RecommendedContrarianMode = "softened" | "balanced" | "provocative";

export interface ParsedReviewCommentItem {
  readonly index: number;
  readonly authorTagKo: string;
  readonly cutRefKo: string | null;
  readonly rawCommentKo: string;
  readonly categoryId: ReviewCommentCategoryId;
  readonly categoryLabelKo: string;
  readonly contrarianFlipKo: string;
  readonly falsifiableBoundaryKo: string;
  readonly cutFixActionKo: string;
}

export interface ReviewCommentLensConversionResult {
  readonly items: readonly ParsedReviewCommentItem[];
  readonly categoryCounts: Readonly<Record<ReviewCommentCategoryId, number>>;
  readonly dominantCategoryId: ReviewCommentCategoryId;
  readonly dominantCategoryLabelKo: string;
  readonly recommendedContrarianMode: RecommendedContrarianMode;
  readonly recommendedCutCount: 3 | 4;
  readonly synthesizedHeadlineKo: string;
  readonly synthesizedAngleKo: string;
  readonly synthesizedFalsifiableBoundaryKo: string;
  readonly cutPrescriptionStepsKo: readonly string[];
  readonly sourcePayload: {
    readonly id: string;
    readonly title: string;
    readonly kind: "community-comments";
    readonly content: string;
  };
}

const CATEGORY_META: Readonly<
  Record<
    ReviewCommentCategoryId,
    {
      readonly labelKo: string;
      readonly mode: RecommendedContrarianMode;
      readonly boundaryKo: string;
    }
  >
> = {
  "pacing-stall": {
    labelKo: "호흡 지연·전개 정체",
    mode: "provocative",
    boundaryKo: "정적 감정 여운이 핵심인 회차 엔딩 컷에는 압축 규칙을 예외로 둡니다.",
  },
  "lore-contradiction": {
    labelKo: "설정·인과 충돌",
    mode: "balanced",
    boundaryKo: "의도된 서술 트릭(복선 은폐) 구간은 단서 소품 1컷만 먼저 노출합니다.",
  },
  "emotion-whiplash": {
    labelKo: "감정선 급전개",
    mode: "softened",
    boundaryKo: "액션 타격 직후 즉각 반격하는 하이라이트 국면에서는 침묵 브리지 컷을 생략합니다.",
  },
  "staging-clarity": {
    labelKo: "구도·시선 동선 혼선",
    mode: "balanced",
    boundaryKo: "혼란·현기증을 의도한 몽타주 연출에서는 비대칭 시선 축을 유지합니다.",
  },
  "balloon-overload": {
    labelKo: "말풍선 대사 과밀",
    mode: "provocative",
    boundaryKo: "법정·브리핑 등 정보 전달 자체가 긴장 장치인 장면은 2연속 분할 말풍선으로 처리합니다.",
  },
};

export function classifyReviewCommentCategory(text: string): ReviewCommentCategoryId {
  if (/(?:말풍선|글자|대사가?\s*길|텍스트|설명충|빡빡|45자|읽기\s*숨)/u.test(text)) {
    return "balloon-overload";
  }
  if (/(?:설정|모순|앞뒤|왜\s*갑자기\s*알|개연성|복선|규칙|인과)/u.test(text)) {
    return "lore-contradiction";
  }
  if (/(?:감정|공감|급발진|갑작스|설득력|마음이|눈물|동기)/u.test(text)) {
    return "emotion-whiplash";
  }
  if (/(?:구도|시선|누가\s*누구|동선|배경|어지럽|앵글|축|가독성)/u.test(text)) {
    return "staging-clarity";
  }
  return "pacing-stall";
}

function buildContrarianFlipForCategory(
  categoryId: ReviewCommentCategoryId,
  cutRefKo: string | null,
  rawCommentKo: string,
): { readonly flipKo: string; readonly fixActionKo: string } {
  const prefix = cutRefKo ? `[${cutRefKo}] ` : "";
  const snippet = rawCommentKo.length > 36 ? `${rawCommentKo.slice(0, 36).trim()}…` : rawCommentKo;

  switch (categoryId) {
    case "balloon-overload":
      return {
        flipKo: `${prefix}설명을 줄이는 대신 핵심 행동 소품 1컷으로 대사 절반을 시각 증거로 치환합니다 (${snippet}).`,
        fixActionKo: `${prefix}45자 초과 말풍선을 행동 리액션 1컷 + 20자 이내 단문 대사로 분리`,
      };
    case "lore-contradiction":
      return {
        flipKo: `${prefix}설정 구멍을 변명 대사로 메우지 않고 인물의 정보 오판 자체를 반전 복선으로 격상합니다 (${snippet}).`,
        fixActionKo: `${prefix}모순 지점 직전 컷에 단서 소품 클로즈업(ECU) 1컷 삽입`,
      };
    case "emotion-whiplash":
      return {
        flipKo: `${prefix}감정 폭발 대사를 더 얹기보다 발화 직전 0.5초 정적·손끝 미세 행동 컷으로 설득력을 확보합니다 (${snippet}).`,
        fixActionKo: `${prefix}결심 대사 앞에 무대사 표정·여백 브리지 1컷 추가`,
      };
    case "staging-clarity":
      return {
        flipKo: `${prefix}배경 디테일을 덜어내고 인물 실루엣 대비와 180도 시선 축 고정으로 첫 시선 착지를 잠급니다 (${snippet}).`,
        fixActionKo: `${prefix}외곽선 굵기 대비 강화 및 말풍선 꼬리-발화자 시선 축 재정렬`,
      };
    case "pacing-stall":
    default:
      return {
        flipKo: `${prefix}도입 배경 설명을 걷어내고 결과 충돌 장면을 첫 컷에 배치해 스크롤 이탈을 차단합니다 (${snippet}).`,
        fixActionKo: `${prefix}도입 설명 2컷을 삭제하고 갈등 정점 컷부터 역순 배치`,
      };
  }
}

function extractReviewCommentLines(rawText: string): string[] {
  return rawText.split(/\r?\n/u)
    .map((line) => line.replace(/^\s*(?:[-*•]\s*|\d+[.)]\s+)/u, "").trim())
    .filter((line) => line.length >= 2)
    .slice(0, 24);
}

export function hasEpisodeReviewComments(rawText: string): boolean {
  return extractReviewCommentLines(rawText).length > 0;
}

export function convertEpisodeReviewCommentsToLensSeed(params: {
  readonly episodeTitleKo: string;
  readonly rawCommentsText: string;
  readonly transformText?: (raw: string) => string;
}): ReviewCommentLensConversionResult {
  const mask = params.transformText ?? ((raw: string) => raw);
  const cleanTitle = mask(params.episodeTitleKo.trim() || "회차 검수 피드백");
  const lines = extractReviewCommentLines(params.rawCommentsText);

  const effectiveLines =
    lines.length > 0
      ? lines
      : ["초반 설명 말풍선이 길어 스크롤 호흡이 멈추고 갈등 진입이 늦어집니다."];

  const counts: Record<ReviewCommentCategoryId, number> = {
    "pacing-stall": 0,
    "lore-contradiction": 0,
    "emotion-whiplash": 0,
    "staging-clarity": 0,
    "balloon-overload": 0,
  };

  const items: ParsedReviewCommentItem[] = effectiveLines.map((line, idx) => {
    const speakerMatch = /^([가-힣A-Za-z0-9_·\s]{1,14})\s*[:：]\s*(.+)$/u.exec(line);
    const authorTagKo = mask(speakerMatch?.[1] ? speakerMatch[1].trim() : `검수 ${idx + 1}`);
    const bodyAfterSpeaker = speakerMatch?.[2] ? speakerMatch[2].trim() : line;

    const cutMatch = /^\[?(\d{1,3}\s*컷(?:\s*~\s*\d{1,3}\s*컷)?)\]?\s*[-·:：]?\s*(.+)$/u.exec(
      bodyAfterSpeaker,
    );
    const cutRefKo = cutMatch?.[1] ? cutMatch[1].replace(/\s+/gu, "") : null;
    const rawCommentKo = mask(cutMatch?.[2] ? cutMatch[2].trim() : bodyAfterSpeaker);

    const categoryId = classifyReviewCommentCategory(rawCommentKo);
    counts[categoryId] += 1;
    const meta = CATEGORY_META[categoryId];
    const { flipKo, fixActionKo } = buildContrarianFlipForCategory(categoryId, cutRefKo, rawCommentKo);

    return Object.freeze({
      index: idx + 1,
      authorTagKo,
      cutRefKo,
      rawCommentKo,
      categoryId,
      categoryLabelKo: meta.labelKo,
      contrarianFlipKo: flipKo,
      falsifiableBoundaryKo: meta.boundaryKo,
      cutFixActionKo: fixActionKo,
    });
  });

  const orderedCategories: readonly ReviewCommentCategoryId[] = [
    "balloon-overload",
    "lore-contradiction",
    "emotion-whiplash",
    "staging-clarity",
    "pacing-stall",
  ];
  let dominantCategoryId: ReviewCommentCategoryId = items[0]?.categoryId ?? "pacing-stall";
  let maxCount = -1;
  for (const catId of orderedCategories) {
    if (counts[catId] > maxCount) {
      maxCount = counts[catId];
      dominantCategoryId = catId;
    }
  }

  const dominantMeta = CATEGORY_META[dominantCategoryId];
  const recommendedCutCount: 3 | 4 =
    dominantCategoryId === "emotion-whiplash" || dominantCategoryId === "lore-contradiction"
      ? 4
      : 3;

  const synthesizedHeadlineKo = `[검수 반론 전환] ${cleanTitle} · ${dominantMeta.labelKo}(${items.length}건) 역발상 재설계`;
  const synthesizedAngleKo = items.map((item) => item.contrarianFlipKo).slice(0, 3).join(" ");
  const cutPrescriptionStepsKo = Object.freeze(items.map((item) => item.cutFixActionKo));

  return Object.freeze({
    items: Object.freeze(items),
    categoryCounts: Object.freeze({ ...counts }),
    dominantCategoryId,
    dominantCategoryLabelKo: dominantMeta.labelKo,
    recommendedContrarianMode: dominantMeta.mode,
    recommendedCutCount,
    synthesizedHeadlineKo,
    synthesizedAngleKo,
    synthesizedFalsifiableBoundaryKo: dominantMeta.boundaryKo,
    cutPrescriptionStepsKo,
    sourcePayload: Object.freeze({
      id: `review-comments-${items.length}-${dominantCategoryId}`,
      title: `[검수 피드백] ${cleanTitle} (${dominantMeta.labelKo})`,
      kind: "community-comments" as const,
      content: [
        synthesizedHeadlineKo,
        ...items.map(
          (item) =>
            `${item.authorTagKo}${item.cutRefKo ? ` (${item.cutRefKo})` : ""}: ${item.rawCommentKo} -> 처방: ${item.cutFixActionKo}`,
        ),
      ].join("\n"),
    }),
  });
}
