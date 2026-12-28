/**
 * 한 줄 자연어 실행 바의 비파괴 결정론 의도 카탈로그.
 * 모든 항목은 실존하는 정본 라우트·스튜디오 명령 ID와 한·영 짝 문구만 정의한다.
 */

export interface NaturalCommandIntentSpec {
  readonly id: string;
  readonly titleKo: string;
  readonly titleEn: string;
  readonly actionLabelKo: string;
  readonly actionLabelEn: string;
  readonly summaryKo: string;
  readonly summaryEn: string;
  readonly route: string;
  readonly studioCommandId?: string;
  readonly toolIds: readonly string[];
  readonly phrases: readonly string[];
  readonly keywords: readonly string[];
  /** 두 묶음 모두에서 단어가 잡히면 복합 자연어 의도 점수를 크게 올린다. */
  readonly comboGroups?: readonly (readonly string[])[];
}

export const NATURAL_COMMAND_INTENT_SPECS: readonly NaturalCommandIntentSpec[] = Object.freeze([
  Object.freeze({
    id: "new-sns-4cut-square",
    titleKo: "인스타 4컷 정사각 새 원고",
    titleEn: "New 4-panel square SNS comic",
    actionLabelKo: "정사각 4컷 시작",
    actionLabelEn: "Start 4-panel",
    summaryKo: "1080 × 1080px 정사각 4컷 카드툰 규격으로 새 원고를 바로 시작해요.",
    summaryEn: "Start a new 1080 × 1080px 4-card square comic for Instagram and social feeds.",
    route: "/studio/new?format=cuttoon&template=cuttoon-square-4",
    toolIds: [],
    phrases: [
      "인스타 4컷 정사각형 새 원고", "인스타 4컷 정사각 새 원고", "인스타 4컷 정사각", "인스타 4컷",
      "인스타툰 4컷", "4컷 정사각형 새 원고", "정사각 4컷 원고", "sns 4컷 정사각",
      "instagram 4-panel square", "instagram 4 panel square", "4-panel square comic", "square 4-panel new", "sns square comic",
    ],
    keywords: [
      "인스타", "인스타툰", "4컷", "네컷", "컷툰", "정사각", "정사각형", "카드툰",
      "원고", "새원고", "sns", "instagram", "4panel", "panel", "square", "cuttoon", "card",
    ],
    comboGroups: [
      ["인스타", "인스타툰", "sns", "instagram", "4컷", "네컷", "4panel", "cuttoon"],
      ["정사각", "정사각형", "square", "4컷", "4panel", "원고", "새", "new", "comic"],
    ],
  }),
  Object.freeze({
    id: "vertical-scroll-preview",
    titleKo: "세로 스크롤 미리보기",
    titleEn: "Vertical scroll preview",
    actionLabelKo: "미리보기 열기",
    actionLabelEn: "Open preview",
    summaryKo: "모바일 독자 시선으로 세로 스크롤 원고 호흡과 여백을 바로 확인해요.",
    summaryEn: "Preview panel pacing and mobile vertical scroll rhythm directly on your page.",
    route: "/studio/comic",
    studioCommandId: "comic.scroll-preview",
    toolIds: ["tool-hand"],
    phrases: [
      "세로 스크롤 미리보기 열어줘", "세로 스크롤 미리보기", "스크롤 미리보기 열어줘", "스크롤 미리보기",
      "모바일 스크롤 미리보기", "웹툰 스크롤 미리보기",
      "vertical scroll preview", "open vertical scroll preview", "scroll preview", "mobile scroll preview",
    ],
    keywords: ["세로", "스크롤", "미리보기", "프리뷰", "모바일", "호흡", "vertical", "scroll", "preview", "mobile"],
    comboGroups: [
      ["세로", "스크롤", "vertical", "scroll"],
      ["미리보기", "프리뷰", "preview"],
    ],
  }),
  Object.freeze({
    id: "rights-bom-audit",
    titleKo: "외부 소재 출처 · 권리 점검 (Rights BOM)",
    titleEn: "Check material rights (Rights BOM)",
    actionLabelKo: "권리 점검 열기",
    actionLabelEn: "Check rights",
    summaryKo: "외부 소재의 출처, 상업 라이선스, 재배포 조건을 출고 전에 한 표로 점검해요.",
    summaryEn: "Audit external asset provenance, commercial licenses, and export blockers before delivery.",
    route: "/studio/publish",
    studioCommandId: "file.rights-manifest",
    toolIds: [],
    phrases: [
      "외부 소재 출처 점검해줘", "외부 소재 출처 점검", "외부 소재 권리 점검", "소재 출처 점검",
      "소재 권리 점검", "소재 권리 감사", "상업 이용 권리 확인", "저작권 출처 점검", "rights bom 점검",
      "check material rights", "material rights check", "asset rights audit", "check external asset licenses", "check rights bom",
    ],
    keywords: [
      "외부", "소재", "출처", "권리", "라이선스", "저작권", "점검", "감사", "상업",
      "rights", "bom", "material", "materials", "asset", "license", "provenance", "audit", "check",
    ],
    comboGroups: [
      ["소재", "외부", "material", "materials", "asset", "rights", "bom"],
      ["출처", "권리", "라이선스", "저작권", "점검", "감사", "rights", "license", "audit", "check"],
    ],
  }),
  Object.freeze({
    id: "naver-webtoon-slice-export",
    titleKo: "네이버 투고 규격 분할 저장",
    titleEn: "Naver webtoon slice export",
    actionLabelKo: "분할 출고 열기",
    actionLabelEn: "Open slice export",
    summaryKo: "네이버 웹툰 투고 규격(가로 폭·세로 분할선)과 권리 점검을 거쳐 바로 출고해요.",
    summaryEn: "Export vertical slices matched to Naver Webtoon width specs with preflight checks.",
    route: "/studio/publish",
    studioCommandId: "file.export",
    toolIds: ["tool-export-psd"],
    phrases: [
      "네이버 투고 규격으로 분할 저장", "네이버 투고 규격 분할 저장", "네이버 분할 저장",
      "네이버 웹툰 분할 저장", "네이버 웹툰 분할 출고", "네이버 투고 출고", "웹툰 분할 저장", "투고 규격 분할 내보내기",
      "naver webtoon slice export", "naver slice export", "webtoon slice export", "export naver slices",
    ],
    keywords: [
      "네이버", "투고", "규격", "분할", "슬라이스", "슬라이서", "저장", "출고", "내보내기",
      "웹툰", "naver", "webtoon", "slice", "slices", "slicer", "export", "publish",
    ],
    comboGroups: [
      ["네이버", "투고", "웹툰", "naver", "webtoon"],
      ["분할", "슬라이스", "슬라이서", "출고", "저장", "내보내기", "slice", "slices", "export"],
    ],
  }),
  Object.freeze({
    id: "naver-canvas-resize",
    titleKo: "현재 캔버스 네이버 규격(690px) 맞추기",
    titleEn: "Apply Naver 690px canvas size",
    actionLabelKo: "네이버 690 적용",
    actionLabelEn: "Apply Naver size",
    summaryKo: "열린 캔버스를 네이버 웹툰 기준 폭(690 × 8000px)으로 바로 맞춰요.",
    summaryEn: "Resize the active canvas to Naver Webtoon width (690 × 8000px).",
    route: "/studio/new?format=vertical-webtoon&template=webtoon-naver",
    studioCommandId: "canvas.apply-webtoon-naver",
    toolIds: [],
    phrases: ["네이버 690 규격 적용", "네이버 캔버스 크기 맞추기", "네이버 원고 규격 맞추기", "apply naver webtoon size", "naver 690px canvas"],
    keywords: ["네이버", "690", "캔버스", "규격", "크기", "비율", "naver", "canvas", "resize"],
    comboGroups: [["네이버", "naver"], ["690", "캔버스", "크기", "비율", "resize", "canvas"]],
  }),
  Object.freeze({
    id: "poser-high-angle",
    titleKo: "3D 포즈 · 하이앵글 구도",
    titleEn: "3D poser · High-angle shot",
    actionLabelKo: "하이앵글 포저 열기",
    actionLabelEn: "Open high-angle poser",
    summaryKo: "3D 포즈 스튜디오를 하이앵글 구도 힌트로 바로 열어 자세와 카메라를 잡아요.",
    summaryEn: "Open the 3D poser studio with a high-angle framing hint to pose your character.",
    route: "/studio/poser?preset=high-angle",
    toolIds: ["tool-3d-mannequin", "tool-character-shaper"],
    phrases: [
      "3d 포즈 하이앵글", "3d 포저 하이앵글", "포즈 하이앵글", "하이앵글 포즈", "하이앵글 3d 포즈", "위에서 내려다보는 3d 포즈",
      "3d poser high angle", "3d pose high angle", "high angle poser", "high-angle pose",
    ],
    keywords: ["3d", "포즈", "포저", "하이앵글", "부감", "위에서", "구도", "앵글", "poser", "pose", "high", "angle", "overhead"],
    comboGroups: [["3d", "포즈", "포저", "poser", "pose"], ["하이앵글", "부감", "high", "overhead"]],
  }),
  Object.freeze({
    id: "poser-studio-open",
    titleKo: "3D 포즈 스튜디오 열기",
    titleEn: "Open 3D poser studio",
    actionLabelKo: "포저 열기",
    actionLabelEn: "Open 3D poser",
    summaryKo: "캐릭터 관절 포즈와 조명·카메라 프리셋을 3D 포저에서 바로 잡아요.",
    summaryEn: "Adjust character joint poses, lighting, and camera framing in the 3D poser.",
    route: "/studio/poser",
    toolIds: ["tool-3d-mannequin", "tool-character-shaper"],
    phrases: [
      "3d 포저 열기", "포즈 스튜디오 열기", "로우앵글 3d 포즈", "역광 실루엣 3d 포즈", "대화 투샷 3d 포즈",
      "open 3d poser", "3d poser studio", "low angle 3d pose", "backlit silhouette pose",
    ],
    keywords: ["3d", "포즈", "포저", "관절", "로우앵글", "역광", "투샷", "실루엣", "poser", "pose", "low", "backlit", "silhouette", "twoshot"],
    comboGroups: [["3d", "포저", "poser"], ["포즈", "관절", "로우앵글", "역광", "투샷", "pose", "low", "backlit"]],
  }),
  Object.freeze({
    id: "studio-focus-canvas",
    titleKo: "집중 캔버스 모드 켜기",
    titleEn: "Switch to Focus Canvas mode",
    actionLabelKo: "집중 캔버스",
    actionLabelEn: "Focus canvas",
    summaryKo: "보조 패널을 접고 캔버스와 핵심 그리기 도구만 남겨 작업에 집중해요.",
    summaryEn: "Collapse secondary panels and keep only the canvas and core drawing tools visible.",
    route: "/studio/canvas",
    studioCommandId: "window.density-focus",
    toolIds: [],
    phrases: [
      "집중 캔버스", "집중 캔버스 모드", "집중 캔버스 켜줘", "집중 모드 켜줘", "집중 작업 모드", "캔버스만 보기",
      "focus canvas", "focus mode", "focus layout", "enable focus canvas",
    ],
    keywords: ["집중", "캔버스", "몰입", "간소화", "최소화", "focus", "canvas", "minimal", "distraction"],
    comboGroups: [["집중", "focus", "minimal"], ["캔버스", "모드", "작업", "canvas", "mode", "layout"]],
  }),
  Object.freeze({
    id: "studio-show-all-tools",
    titleKo: "모든 도구 보기",
    titleEn: "Show all studio tools",
    actionLabelKo: "모든 도구 열기",
    actionLabelEn: "Show all tools",
    summaryKo: "숨겨 둔 스튜디오 도구와 전체 작업 패널을 한 번에 펼쳐서 골라요.",
    summaryEn: "Reveal every studio tool and workspace control outside the compact focus rail.",
    route: "/studio/canvas",
    studioCommandId: "window.all-tools",
    toolIds: [],
    phrases: [
      "모든 도구 보기", "모든 도구 열기", "전체 도구 보기", "도구 다 보여줘", "모든 패널 펼치기",
      "show all tools", "all studio tools", "expand all tools", "full tool rail",
    ],
    keywords: ["모든", "전체", "도구", "보기", "펼치기", "보여줘", "show", "all", "tools", "full", "toolbar"],
    comboGroups: [["모든", "전체", "all", "full"], ["도구", "패널", "tools", "toolbar"]],
  }),
  Object.freeze({
    id: "new-vertical-webtoon",
    titleKo: "새 세로 웹툰 원고 시작",
    titleEn: "New vertical webtoon manuscript",
    actionLabelKo: "세로 원고 시작",
    actionLabelEn: "Start webtoon",
    summaryKo: "모바일 세로 스크롤 표준 규격으로 새 웹툰 원고를 바로 만들어요.",
    summaryEn: "Create a new vertical-scroll webtoon manuscript sized for mobile reading.",
    route: "/studio/new?format=vertical-webtoon&template=webtoon-naver",
    toolIds: [],
    phrases: ["새 세로 웹툰 원고", "세로 웹툰 새 원고", "새 웹툰 원고 만들기", "new vertical webtoon", "new webtoon manuscript", "start vertical webtoon"],
    keywords: ["새", "원고", "웹툰", "세로", "만들기", "new", "vertical", "webtoon", "manuscript"],
    comboGroups: [["새", "만들기", "new", "start"], ["세로", "웹툰", "원고", "vertical", "webtoon", "manuscript"]],
  }),
  Object.freeze({
    id: "export-print-edition",
    titleKo: "단행본 인쇄 규격 출고",
    titleEn: "Print edition export (300 DPI)",
    actionLabelKo: "인쇄 출고 열기",
    actionLabelEn: "Open print export",
    summaryKo: "300 DPI 단행본 인쇄 규격과 재단 여백을 확인해 출고해요.",
    summaryEn: "Prepare high-resolution 300 DPI print framing and Rights BOM checks for delivery.",
    route: "/studio/publish",
    studioCommandId: "file.export",
    toolIds: ["tool-export-psd"],
    phrases: ["단행본 인쇄 출고", "단행본 인쇄용 저장", "300dpi 인쇄 내보내기", "print edition export", "export for print", "300 dpi print export"],
    keywords: ["단행본", "인쇄", "출판", "300dpi", "dpi", "출고", "저장", "print", "book", "edition", "export"],
    comboGroups: [["단행본", "인쇄", "출판", "300dpi", "print", "edition"], ["출고", "저장", "내보내기", "export", "pdf"]],
  }),
  Object.freeze({
    id: "open-save-checkpoints",
    titleKo: "이전 원고 체크포인트 복구",
    titleEn: "Restore manuscript checkpoint",
    actionLabelKo: "복구 지점 열기",
    actionLabelEn: "Open checkpoints",
    summaryKo: "로컬에 보관된 이전 원고 체크포인트를 확인하고 안전하게 되돌려요.",
    summaryEn: "Inspect local manuscript checkpoints and restore an earlier version safely.",
    route: "/studio/canvas",
    studioCommandId: "file.checkpoints",
    toolIds: [],
    phrases: ["이전 원고 복구해줘", "체크포인트 복구 열기", "원고 복구 지점 열기", "restore manuscript checkpoint", "open save checkpoints"],
    keywords: ["복구", "체크포인트", "이전", "되돌리기", "checkpoint", "checkpoints", "restore"],
    comboGroups: [["복구", "체크포인트", "checkpoint", "checkpoints", "restore"], ["원고", "이전", "저장", "지점", "manuscript", "version", "open"]],
  }),
  Object.freeze({
    id: "canvas-flip-horizontal",
    titleKo: "캔버스 좌우 뒤집기",
    titleEn: "Flip canvas horizontally",
    actionLabelKo: "좌우 반전",
    actionLabelEn: "Flip canvas",
    summaryKo: "인체 비율과 표정 대칭을 확인하기 위해 캔버스를 즉시 좌우 반전해요.",
    summaryEn: "Mirror the canvas horizontally to check face and figure symmetry.",
    route: "/studio/canvas",
    studioCommandId: "view.flip-horizontal",
    toolIds: ["tool-flip-canvas"],
    phrases: ["캔버스 좌우 뒤집기", "좌우 반전 해줘", "그림 좌우 뒤집기", "flip canvas horizontally", "mirror canvas"],
    keywords: ["좌우", "반전", "뒤집기", "대칭", "캔버스", "flip", "horizontal", "mirror", "canvas"],
    comboGroups: [["좌우", "대칭", "flip", "horizontal", "mirror"], ["반전", "뒤집기", "캔버스", "canvas"]],
  }),
]);
