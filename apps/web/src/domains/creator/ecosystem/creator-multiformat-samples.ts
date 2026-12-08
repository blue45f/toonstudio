/**
 * 1원고 4포맷 동시 검증 & Rights BOM X-Ray 프리뷰용 표준 샘플 원고 모음.
 */

export const MULTIFORMAT_SAMPLE_MANUSCRIPTS = Object.freeze({
  mixedReview: {
    id: "mixed-review",
    labelKo: "4포맷 · 혼합 권리 검수 샘플",
    json: JSON.stringify(
      {
        title: "옥상 위 첫 고백",
        author: "김하늘",
        tags: ["로맨스", "학원"],
        cuts: [
          {
            id: "cut-1",
            label: "1컷 · 옥상 전경",
            widthPx: 800,
            heightPx: 1120,
            safeMarginPct: 7,
            minimumTextPx: 20,
            readingOrderComplete: true,
            approved: true,
            bubbles: [
              { id: "b-1", text: "방과 후 옥상에서 잠깐 보자.", fontSizePx: 22, xRatio: 0.14, yRatio: 0.16, widthRatio: 0.48, heightRatio: 0.14 },
            ],
          },
          {
            id: "cut-2",
            label: "2컷 · 표정 클로즈업",
            widthPx: 800,
            heightPx: 1240,
            safeMarginPct: 4,
            minimumTextPx: 16,
            readingOrderComplete: true,
            approved: false,
            bubbles: [
              { id: "b-2", text: "사실 오래전부터 좋아했어.", fontSizePx: 16, xRatio: 0.04, yRatio: 0.72, widthRatio: 0.54, heightRatio: 0.16 },
            ],
          },
          {
            id: "cut-3",
            label: "3컷 · 놀란 반응",
            widthPx: 800,
            heightPx: 980,
            safeMarginPct: 8,
            minimumTextPx: 22,
            readingOrderComplete: true,
            approved: true,
            bubbles: [
              { id: "b-3", text: "정말... 나한테 하는 말이야?", fontSizePx: 22, xRatio: 0.24, yRatio: 0.25, widthRatio: 0.52, heightRatio: 0.15 },
            ],
          },
          {
            id: "cut-4",
            label: "4컷 · 노을 투샷",
            widthPx: 800,
            heightPx: 1180,
            safeMarginPct: 8,
            minimumTextPx: 20,
            readingOrderComplete: true,
            approved: true,
            bubbles: [
              { id: "b-4", text: "응, 오늘 꼭 전하고 싶었어.", fontSizePx: 21, xRatio: 0.2, yRatio: 0.22, widthRatio: 0.5, heightRatio: 0.14 },
            ],
          },
        ],
        assets: [
          { id: "bg-school-roof", name: "학교 옥상 3D 세트", category: "3d", author: "ToonStudio 3D Team", license: "CC0", sourceUrl: "toonstudio://assets/school-roof" },
          { id: "brush-gpen", name: "매끄러운 G펜 잉크", category: "brush", author: "Studio Ink Lab", license: "Commercial", sourceUrl: "toonstudio://brushes/gpen" },
          { id: "font-pretendard", name: "Pretendard 본문체", category: "font", author: "Kil Hyung-jin", license: "CC-BY-4.0", sourceUrl: "https://github.com/orioncactus/pretendard" },
          { id: "tex-brick-sample", name: "외부 웹 텍스처 팩", category: "texture", author: "FreePack", license: "CC-BY-NC-4.0", sourceUrl: "https://example.com/nc-brick" },
        ],
      },
      null,
      2,
    ),
  },
  commercialClean: {
    id: "commercial-clean",
    labelKo: "상업 출고 통과 클린 샘플",
    json: JSON.stringify(
      {
        title: "별빛 카페의 약속",
        author: "이하루",
        tags: ["일상", "힐링"],
        cuts: [
          {
            id: "cut-1",
            label: "1컷 · 카페 외관",
            widthPx: 800,
            heightPx: 1080,
            safeMarginPct: 9,
            minimumTextPx: 24,
            readingOrderComplete: true,
            approved: true,
            bubbles: [
              { id: "c-1", text: "따뜻한 라테 두 잔 나왔습니다.", fontSizePx: 24, xRatio: 0.16, yRatio: 0.2, widthRatio: 0.5, heightRatio: 0.12 },
            ],
          },
          {
            id: "cut-2",
            label: "2컷 · 창가 대화",
            widthPx: 800,
            heightPx: 1100,
            safeMarginPct: 9,
            minimumTextPx: 24,
            readingOrderComplete: true,
            approved: true,
            bubbles: [
              { id: "c-2", text: "오늘 원고 마감 축하해!", fontSizePx: 24, xRatio: 0.22, yRatio: 0.24, widthRatio: 0.48, heightRatio: 0.12 },
            ],
          },
          {
            id: "cut-3",
            label: "3컷 · 미소 클로즈업",
            widthPx: 800,
            heightPx: 1040,
            safeMarginPct: 10,
            minimumTextPx: 25,
            readingOrderComplete: true,
            approved: true,
            bubbles: [
              { id: "c-3", text: "덕분에 끝까지 완성했어.", fontSizePx: 25, xRatio: 0.18, yRatio: 0.2, widthRatio: 0.5, heightRatio: 0.12 },
            ],
          },
          {
            id: "cut-4",
            label: "4컷 · 다음 화 예고",
            widthPx: 800,
            heightPx: 1060,
            safeMarginPct: 10,
            minimumTextPx: 24,
            readingOrderComplete: true,
            approved: true,
            bubbles: [
              { id: "c-4", text: "다음 주 금요일에 만나요.", fontSizePx: 24, xRatio: 0.2, yRatio: 0.22, widthRatio: 0.5, heightRatio: 0.12 },
            ],
          },
        ],
        assets: [
          { id: "bg-cafe", name: "모던 카페 3D 인테리어", category: "3d", author: "ToonStudio", license: "CC0" },
          { id: "brush-tone", name: "만화 망점 브러시", category: "brush", author: "ToonStudio", license: "Commercial" },
          { id: "font-maru", name: "마루 부리 정식", category: "font", author: "Naver", license: "OFL" },
        ],
      },
      null,
      2,
    ),
  },
});
