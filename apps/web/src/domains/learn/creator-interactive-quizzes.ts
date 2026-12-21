export type CreatorQuizTopicId =
  | "platform-preflight"
  | "live-ink-pipeline"
  | "rights-c2pa"
  | "storyboard-pacing"
  | "crdt-collab"
  | "global-lettering";

export interface CreatorFlashcardItem {
  readonly id: string;
  readonly topic: CreatorQuizTopicId;
  readonly badgeKo: string;
  readonly badgeEn: string;
  readonly frontKo: string;
  readonly backKo: string;
  readonly frontEn: string;
  readonly backEn: string;
}

export interface CreatorQuizQuestionItem {
  readonly id: string;
  readonly topic: CreatorQuizTopicId;
  readonly badgeKo: string;
  readonly badgeEn: string;
  readonly questionKo: string;
  readonly questionEn: string;
  readonly optionsKo: readonly [string, string, string, string];
  readonly optionsEn: readonly [string, string, string, string];
  readonly answerIndex: 0 | 1 | 2 | 3;
  readonly explanationKo: string;
  readonly explanationEn: string;
}

export const CREATOR_QUIZ_TOPICS: readonly {
  readonly id: CreatorQuizTopicId;
  readonly labelKo: string;
  readonly labelEn: string;
}[] = Object.freeze([
  { id: "platform-preflight", labelKo: "출고 규격", labelEn: "Preflight" },
  { id: "live-ink-pipeline", labelKo: "3D → 선화", labelEn: "Live Ink" },
  { id: "rights-c2pa", labelKo: "저작권·BOM", labelEn: "Rights BOM" },
  { id: "storyboard-pacing", labelKo: "콘티·오디오", labelEn: "Pacing" },
  { id: "crdt-collab", labelKo: "팀 분업", labelEn: "CRDT" },
  { id: "global-lettering", labelKo: "글로벌 식자", labelEn: "Lettering" },
]);

export const CREATOR_FLASHCARDS_12: readonly CreatorFlashcardItem[] = Object.freeze([
  {
    id: "fc-preflight-1",
    topic: "platform-preflight",
    badgeKo: "출고 규격",
    badgeEn: "Preflight",
    frontKo: "연재 플랫폼 출고 전에 꼭 맞춰야 할 기본 색상 프로필은?",
    backKo: "sRGB 색상 프로필로 통일해 기기마다 색 틀어짐을 줄여요.",
    frontEn: "Which color profile keeps webtoon colors consistent before publishing?",
    backEn: "Export in sRGB so hues stay predictable across mobile and desktop displays.",
  },
  {
    id: "fc-preflight-2",
    topic: "platform-preflight",
    badgeKo: "출고 규격",
    badgeEn: "Preflight",
    frontKo: "모바일 375px 화면에서 말풍선 검수가 중요한 이유는?",
    backKo: "작은 세로 화면에서도 대사가 잘리거나 겹치지 않고 한눈에 읽히기 때문이에요.",
    frontEn: "Why verify speech balloons at a 375px mobile viewport?",
    backEn: "It ensures dialogue never clips or feels cramped on narrow vertical screens.",
  },
  {
    id: "fc-liveink-1",
    topic: "live-ink-pipeline",
    badgeKo: "3D → 선화",
    badgeEn: "Live Ink",
    frontKo: "4단계 Live Ink 브리지의 마지막 단계는 무엇인가요?",
    backKo: "실루엣·기하 선화·2단 셀 음영 뒤에 수작업 펜터치로 감정을 마무리해요.",
    frontEn: "What is the final stage of the 4-step Live Ink bridge?",
    backEn: "Hand-inked pen touches finish silhouette, line extraction, and 2-step cel shadows.",
  },
  {
    id: "fc-liveink-2",
    topic: "live-ink-pipeline",
    badgeKo: "3D → 선화",
    badgeEn: "Live Ink",
    frontKo: "인물과 배경의 시선을 분리하는 기본 선 두께 원칙은?",
    backKo: "배경 선을 인물보다 약 0.5단계 얇게 조절해 주역을 먼저 보이게 해요.",
    frontEn: "How do line weights separate characters from backgrounds?",
    backEn: "Keep backdrop lines slightly thinner so lead figures read immediately.",
  },
  {
    id: "fc-rights-1",
    topic: "rights-c2pa",
    badgeKo: "저작권·BOM",
    badgeEn: "Rights BOM",
    frontKo: "출고 전에 Rights BOM에 기록해야 할 자산 범위는?",
    backKo: "작품에 쓴 폰트·3D 소품·텍스처·BGM의 출처와 상업 이용 조건을 모두 적어요.",
    frontEn: "What assets belong in a pre-export Rights BOM?",
    backEn: "Every font, 3D prop, texture, and BGM track with its commercial license terms.",
  },
  {
    id: "fc-rights-2",
    topic: "rights-c2pa",
    badgeKo: "저작권·BOM",
    badgeEn: "Rights BOM",
    frontKo: "ToonStudio에서 작업 원본을 브라우저 안에 안전하게 남기는 저장소는?",
    backKo: "로컬 SQLite WASM + OPFS 저장소에 원고와 이력을 우선 보관해요.",
    frontEn: "Which local store preserves working manuscripts inside the browser?",
    backEn: "SQLite WASM backed by OPFS holds primary drafts and provenance locally.",
  },
  {
    id: "fc-pacing-1",
    topic: "storyboard-pacing",
    badgeKo: "콘티·오디오",
    badgeEn: "Pacing",
    frontKo: "세로 스크롤 한 컷을 빠르게 읽히게 만드는 구성 원칙은?",
    backKo: "한 컷에 초점을 하나만 두고, 클로즈업과 풀샷을 번갈아 배치해요.",
    frontEn: "What makes a vertical scroll panel read effortlessly?",
    backEn: "Keep one focal beat per panel and alternate tight and wide shot sizes.",
  },
  {
    id: "fc-pacing-2",
    topic: "storyboard-pacing",
    badgeKo: "콘티·오디오",
    badgeEn: "Pacing",
    frontKo: "배경음악과 대사·내레이션을 함께 넣을 때의 음량 기준은?",
    backKo: "전체 음량은 -14 LUFS 근처로 맞추고 대사 구간 BGM은 -9 dB 줄여요.",
    frontEn: "What audio baseline balances music beneath narration cues?",
    backEn: "Target -14 LUFS overall and duck background music by -9 dB during dialogue.",
  },
  {
    id: "fc-crdt-1",
    topic: "crdt-collab",
    badgeKo: "팀 분업",
    badgeEn: "CRDT",
    frontKo: "Yjs CRDT 기반 협업이 덮어쓰기 충돌을 줄이는 방식은?",
    backKo: "각 담당자의 레이어 편집 연산을 자동으로 병합해 동시 작업 결과를 보존해요.",
    frontEn: "How does Yjs CRDT prevent overwrite conflicts in team edits?",
    backEn: "Concurrent layer operations merge deterministically without clobbering peers.",
  },
  {
    id: "fc-crdt-2",
    topic: "crdt-collab",
    badgeKo: "팀 분업",
    badgeEn: "CRDT",
    frontKo: "채색·배경 담당자가 다른 환경에서도 톤을 통일하는 장치는?",
    backKo: "팀 공용 컬러 시트와 캔버스 핀 피드백으로 기준 색과 수정 위치를 공유해요.",
    frontEn: "What keeps colors consistent across remote coloring teammates?",
    backEn: "Shared team palette sheets paired with canvas pin review notes.",
  },
  {
    id: "fc-letter-1",
    topic: "global-lettering",
    badgeKo: "글로벌 식자",
    badgeEn: "Lettering",
    frontKo: "다국어 번역 출고를 쉽게 만드는 가장 중요한 레이어 분리 원칙은?",
    backKo: "원화·말풍선·효과음 레이어를 분리해 clean art 원본을 보존해요.",
    frontEn: "Which layer separation rule unlocks fast multi-language publishing?",
    backEn: "Keep artwork, speech balloons, and SFX layers cleanly separated.",
  },
  {
    id: "fc-letter-2",
    topic: "global-lettering",
    badgeKo: "글로벌 식자",
    badgeEn: "Lettering",
    frontKo: "한국어 대사를 영어나 유럽 언어로 옮길 때 미리 남겨 둘 공간은?",
    backKo: "문장 길이가 늘어나는 텍스트 팽창을 감안해 말풍선 안쪽 여백을 넉넉히 둬요.",
    frontEn: "Why leave generous padding inside Korean speech balloons?",
    backEn: "Translated English or European dialogue often expands beyond the source width.",
  },
]);

export const CREATOR_QUIZZES_12: readonly CreatorQuizQuestionItem[] = Object.freeze([
  {
    id: "qz-preflight-1",
    topic: "platform-preflight",
    badgeKo: "출고 규격",
    badgeEn: "Preflight",
    questionKo: "웹툰 원고를 플랫폼에 올리기 전, 색상 차이를 줄이기 위해 권장되는 프로필은?",
    questionEn: "Which color profile is recommended before exporting panels to web platforms?",
    optionsKo: ["sRGB", "CMYK", "ProPhoto", "Grayscale"],
    optionsEn: ["sRGB", "CMYK", "ProPhoto", "Grayscale"],
    answerIndex: 0,
    explanationKo: "모바일 브라우저와 뷰어 대부분이 sRGB 기준으로 렌더링하므로 출고 전 변환이 안전해요.",
    explanationEn: "Mobile browsers and readers render in sRGB, keeping colors predictable.",
  },
  {
    id: "qz-preflight-2",
    topic: "platform-preflight",
    badgeKo: "출고 규격",
    badgeEn: "Preflight",
    questionKo: "좁은 스마트폰 화면에서도 대사가 잘 읽히는지 확인하는 대표 기준 폭은?",
    questionEn: "Which viewport width is standard for checking tight mobile balloon legibility?",
    optionsKo: ["120px", "375px", "1024px", "1920px"],
    optionsEn: ["120px", "375px", "1024px", "1920px"],
    answerIndex: 1,
    explanationKo: "375px 폭에서 줄바꿈과 말풍선 여백을 확인하면 대부분의 휴대폰에서 안정적으로 보여요.",
    explanationEn: "Checking at 375px catches cramped text and tight margins early.",
  },
  {
    id: "qz-liveink-1",
    topic: "live-ink-pipeline",
    badgeKo: "3D → 선화",
    badgeEn: "Live Ink",
    questionKo: "3D 배경을 자연스럽게 웹툰 작화에 녹이는 Live Ink 순서는?",
    questionEn: "Which sequence completes the Live Ink bridge from 3D backdrops?",
    optionsKo: [
      "렌더 즉시 출고",
      "실루엣 → 선화 → 2단 셀 → 수작업 펜터치",
      "채색 후 3D 배치",
      "효과음 먼저 배치",
    ],
    optionsEn: [
      "Publish raw render",
      "Silhouette -> line -> 2-step cel -> hand ink",
      "Color before staging",
      "Place SFX first",
    ],
    answerIndex: 1,
    explanationKo: "기하 선화와 2단 음영 위에 마지막 수작업 펜터치를 얹어야 인물과 공간이 자연스럽게 이어져요.",
    explanationEn: "Finishing cel tones with hand-inked touches blends 3D architecture seamlessly.",
  },
  {
    id: "qz-liveink-2",
    topic: "live-ink-pipeline",
    badgeKo: "3D → 선화",
    badgeEn: "Live Ink",
    questionKo: "배경 3D 메쉬를 내보내기 전에 0건이어야 하는 대표적인 결함은?",
    questionEn: "Which mesh defect must be zero before delivering 3D webtoon backgrounds?",
    optionsKo: ["비매니폴드 엣지", "카메라 프리셋", "주광 방향", "그리드 눈금"],
    optionsEn: ["Non-manifold edges", "Camera preset", "Key light angle", "Grid ticks"],
    answerIndex: 0,
    explanationKo: "비매니폴드 엣지와 느슨한 정점이 0건이어야 윤곽선 추출과 음영이 깔끔하게 나와요.",
    explanationEn: "Zero non-manifold or loose elements ensure clean contours and shading.",
  },
  {
    id: "qz-rights-1",
    topic: "rights-c2pa",
    badgeKo: "저작권·BOM",
    badgeEn: "Rights BOM",
    questionKo: "상업 출고 전에 Rights BOM으로 반드시 점검할 항목이 아닌 것은?",
    questionEn: "Which item is NOT typically required inside a commercial Rights BOM audit?",
    optionsKo: ["사용 폰트 조건", "3D 배경 출처", "BGM 라이선스", "작가의 책상 높이"],
    optionsEn: ["Font terms", "3D scene provenance", "BGM license", "Desk height"],
    answerIndex: 3,
    explanationKo: "폰트·3D·텍스처·음원처럼 결과물에 포함된 외부 자산의 상업 이용 조건을 기록해요.",
    explanationEn: "Rights BOM tracks shipped assets such as fonts, 3D sets, textures, and audio.",
  },
  {
    id: "qz-rights-2",
    topic: "rights-c2pa",
    badgeKo: "저작권·BOM",
    badgeEn: "Rights BOM",
    questionKo: "로컬 우선 저장소로서 네트워크 없이도 원고 유실을 줄여 주는 구성은?",
    questionEn: "Which local-first architecture protects drafts even while offline?",
    optionsKo: ["임시 메모 변수", "SQLite WASM + OPFS", "URL 해시 문자열", "콘솔 로그"],
    optionsEn: ["In-memory var", "SQLite WASM + OPFS", "URL hash string", "Console log"],
    answerIndex: 1,
    explanationKo: "브라우저 영속 파일시스템(OPFS) 위의 SQLite WASM에 원고와 변경 이력을 안전하게 남겨요.",
    explanationEn: "SQLite WASM over OPFS stores drafts and edit history durably in the browser.",
  },
  {
    id: "qz-pacing-1",
    topic: "storyboard-pacing",
    badgeKo: "콘티·오디오",
    badgeEn: "Pacing",
    questionKo: "독자가 다음 화를 누르게 만드는 세로 스크롤 회차 마지막 구간의 핵심은?",
    questionEn: "What drives readers to tap the next episode at the end of a scroll chapter?",
    optionsKo: ["마지막 3컷 훅", "배경 설명 10줄", "같은 샷 반복", "여백 완전 제거"],
    optionsEn: ["Final 3-panel hook", "10 lines of lore", "Repeated shot size", "Zero gutters"],
    answerIndex: 0,
    explanationKo: "마지막 3컷에 긴장·반전·여운을 압축하면 다음 화 전환 동기가 또렷해져요.",
    explanationEn: "A tight visual turn in the final three panels creates natural cliffhanger pull.",
  },
  {
    id: "qz-pacing-2",
    topic: "storyboard-pacing",
    badgeKo: "콘티·오디오",
    badgeEn: "Pacing",
    questionKo: "음성 브리핑이나 대사가 나올 때 배경음악을 자연스럽게 낮추는 대표 기준은?",
    questionEn: "How much should background music duck beneath spoken cues?",
    optionsKo: ["+9 dB 올림", "-9 dB 더킹", "음소거 후 삭제", "변화 없음"],
    optionsEn: ["Boost +9 dB", "Duck -9 dB", "Delete track", "No change"],
    answerIndex: 1,
    explanationKo: "대사 구간에서 배경음악을 약 -9 dB 낮추면 말소리가 또렷하면서도 분위기를 유지해요.",
    explanationEn: "Ducking by about -9 dB keeps speech crisp without dropping the mood.",
  },
  {
    id: "qz-crdt-1",
    topic: "crdt-collab",
    badgeKo: "팀 분업",
    badgeEn: "CRDT",
    questionKo: "여러 담당자가 동시에 같은 회차를 작업할 때 충돌 병합을 돕는 기술은?",
    questionEn: "Which technology merges concurrent multi-artist layer edits cleanly?",
    optionsKo: ["수동 파일 복사", "Yjs CRDT", "메일 첨부", "스크린샷 전송"],
    optionsEn: ["Manual copies", "Yjs CRDT", "Email attachments", "Screenshots"],
    answerIndex: 1,
    explanationKo: "Yjs CRDT는 각자의 수정 기록을 수학적으로 병합해 파일 덮어쓰기 사고를 줄여요.",
    explanationEn: "Yjs CRDT merges concurrent changes deterministically across teammates.",
  },
  {
    id: "qz-crdt-2",
    topic: "crdt-collab",
    badgeKo: "팀 분업",
    badgeEn: "CRDT",
    questionKo: "리뷰 단계에서 수정할 컷과 좌표를 정확히 공유할 때 가장 적합한 기능은?",
    questionEn: "What communicates an exact panel revision spot fastest during review?",
    optionsKo: ["긴 문단 설명", "캔버스 핀 피드백", "파일명 변경", "임의 확대 캡처"],
    optionsEn: ["Long paragraph", "Canvas pin feedback", "Renaming file", "Cropped shot"],
    answerIndex: 1,
    explanationKo: "핀을 해당 위치에 꽂아 짧은 메모를 남기면 담당자가 곧바로 수정 지점을 찾아요.",
    explanationEn: "Pinning notes directly on the canvas eliminates location guesswork.",
  },
  {
    id: "qz-letter-1",
    topic: "global-lettering",
    badgeKo: "글로벌 식자",
    badgeEn: "Lettering",
    questionKo: "한국어 원고를 6개국어로 확장할 때 반드시 분리해 두어야 할 조합은?",
    questionEn: "Which layer separation is essential before localizing into 6 languages?",
    optionsKo: [
      "선화·채색 합치기",
      "원화·말풍선·효과음 분리",
      "모든 텍스트 래스터화",
      "배경만 저장",
    ],
    optionsEn: [
      "Flatten art and ink",
      "Separate art, balloons, SFX",
      "Rasterize all text",
      "Save backdrop only",
    ],
    answerIndex: 1,
    explanationKo: "원화에서 말풍선과 효과음을 분리해야 언어별로 재작업 없이 교체할 수 있어요.",
    explanationEn: "Clean art layers let localization swap text and SFX without redrawing.",
  },
  {
    id: "qz-letter-2",
    topic: "global-lettering",
    badgeKo: "글로벌 식자",
    badgeEn: "Lettering",
    questionKo: "영문·유럽어 번역 식자에서 말풍선이 터지지 않도록 미리 대비하는 요소는?",
    questionEn: "What should lettering prepare for when translating Korean dialogue?",
    optionsKo: ["텍스트 팽창 여백", "배경 채도 감소", "파일 확장자 변경", "가로 폭 축소"],
    optionsEn: ["Text expansion padding", "Lower saturation", "File extension", "Narrow canvas"],
    answerIndex: 0,
    explanationKo: "번역 후 글자 수가 늘어나므로 말풍선 내부 여백과 줄간격을 여유 있게 잡는 게 좋아요.",
    explanationEn: "Extra interior padding absorbs expanded translated lines cleanly.",
  },
]);
