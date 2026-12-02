/**
 * 스토리 기획·세계관 바이블·콘티 서비스 9종(외부 8종 + ToonStudio 자체 포지션) 프로필 데이터.
 *
 * - 공식 문서·기능 확인 기준의 상대 평가 지수(0~5)이며 미실측 설문이나 창작 품질 점수가 아니다.
 * - 장편 집필(Scrivener), 지식 그래프(Obsidian), 대규모 위키(World Anvil) 등 전문 도구의 우위를 그대로 기록한다.
 */

import type { DomainServiceProfile } from "./domain-peer-benchmark-types";

export const STORY_BENCHMARK_SERVICES: readonly DomainServiceProfile[] = [
  {
    id: "plottr",
    name: "Plottr",
    shortName: "Plottr",
    categoryId: "outline-bible",
    roleBadge: { ko: "비주얼 타임라인·비트시트 특화", en: "Visual Timeline & Beat Sheets" },
    summary: {
      ko: "다중 플롯라인 타임라인, 3막·영웅의 여정 같은 구조 템플릿, 인물·장소 바이블을 카드 형태로 시각화하는 기획 도구입니다.",
      en: "Visual plotting tool pairing multi-track timelines, beat-sheet templates and structured character/place bibles.",
    },
    strengths: {
      ko: "다중 서사선과 회차별 사건 흐름을 한 화면 타임라인으로 배치하기 쉽고 시리즈 단위 바이블 정리가 직관적입니다.",
      en: "Clear multi-plotline timelines, rich built-in story structure templates and series-wide bible organization.",
    },
    limits: {
      ko: "세로 스크롤 웹툰 컷 배분·시각 콘티 드로잉이나 작화 캔버스 직접 연동은 제공하지 않습니다.",
      en: "No vertical webtoon panel pacing canvas, rough thumbnail drawing or direct art-studio handoff.",
    },
    bestPairing: {
      ko: "시즌 단위 기승전결·복선 타임라인을 설계한 뒤 콘티·작화 툴로 넘기는 글 작가 워크플로",
      en: "Season-level plotlines and beat templates handed off to storyboarding and drawing tools",
    },
    pricing: { ko: "연간 구독 또는 영구 플랜", en: "Annual subscription or lifetime license" },
    platform: { ko: "Windows · macOS · 웹 · 모바일", en: "Windows · macOS · Web · Mobile" },
    officialUrl: "https://plottr.com",
    scores: {
      "beat-timeline": 5, "world-bible": 4, "continuity-check": 3, "visual-storyboard": 2,
      "korean-webtoon-flow": 2, "canvas-handoff": 1, "local-ownership": 4, "team-writer-pd": 3,
    },
  },
  {
    id: "campfire-writing",
    name: "Campfire Writing",
    shortName: "Campfire",
    categoryId: "outline-bible",
    roleBadge: { ko: "모듈형 세계관·인물 관계도", en: "Modular Lore & Relationships" },
    summary: {
      ko: "캐릭터·관계도·연표·지도·마법체계·원고 모듈을 필요한 만큼 조합해 쓰는 세계관 기획 스위트입니다.",
      en: "Modular worldbuilding and manuscript suite with relationship webs, timelines, maps and lore systems.",
    },
    strengths: {
      ko: "인물 관계도와 세력·세계관 모듈 구성이 촘촘해 판타지·로판 장기 연재 설정집 관리에 강합니다.",
      en: "Granular character webs, magic/faction modules and strong cross-linking for long fantasy series.",
    },
    limits: {
      ko: "모듈별 유료 구매·구독 구조가 세분돼 있으며 웹툰 컷 콘티·작화 툴과의 직접 왕복 경로는 없습니다.",
      en: "Per-module pricing adds up and there is no native webtoon panel storyboard or canvas link.",
    },
    bestPairing: {
      ko: "인물·세력·연표가 복잡한 로판·판타지 원작의 설정집과 인물 관계도 관리",
      en: "Complex fantasy or romance-fantasy series bibles with dense relationship charts",
    },
    pricing: { ko: "무료 제한 + 모듈별 월/영구 결제", en: "Free tier + per-module subscription/lifetime" },
    platform: { ko: "웹 · 데스크톱 · 모바일", en: "Web · Desktop · Mobile" },
    officialUrl: "https://www.campfirewriting.com",
    scores: {
      "beat-timeline": 4, "world-bible": 5, "continuity-check": 3, "visual-storyboard": 2,
      "korean-webtoon-flow": 2, "canvas-handoff": 1, "local-ownership": 3, "team-writer-pd": 4,
    },
  },
  {
    id: "world-anvil",
    name: "World Anvil",
    shortName: "World Anvil",
    categoryId: "world-wiki",
    roleBadge: { ko: "대규모 세계관 위키·지도 백과", en: "Encyclopedic World Wiki & Maps" },
    summary: {
      ko: "백과사전형 문서, 인터랙티브 지도 핀, 역사 연표, 독자 공개용 위키 포털까지 지원하는 대형 세계관 구축 플랫폼입니다.",
      en: "Full worldbuilding wiki with interactive map pins, historical chronicles and reader-facing lore portals.",
    },
    strengths: {
      ko: "수백 개 국가·연대기·종족 문서를 상호 링크하고 팬 공개 설정집 포털로 확장하는 깊이가 업계 최고 수준입니다.",
      en: "Deep interconnected encyclopedia templates, interactive maps and publishable fan lore portals.",
    },
    limits: {
      ko: "초기 입력 양식이 무겁고 클라우드 중심이라 주간 웹툰 마감용 빠른 콘티·대본 작업에는 과하게 느껴질 수 있습니다.",
      en: "Heavy form-driven cloud workflow that can feel slow for weekly webtoon scripting and thumbnails.",
    },
    bestPairing: {
      ko: "다작·미디어믹스·TRPG 겸용 초대형 세계관 바이블 아카이브",
      en: "Multi-series IP bibles, interactive world maps and public fandom wikis",
    },
    pricing: { ko: "무료 + 단계별 월 구독", en: "Free + tiered monthly subscriptions" },
    platform: { ko: "웹 브라우저", en: "Web browser" },
    officialUrl: "https://www.worldanvil.com",
    scores: {
      "beat-timeline": 3, "world-bible": 5, "continuity-check": 3, "visual-storyboard": 1,
      "korean-webtoon-flow": 1, "canvas-handoff": 1, "local-ownership": 1, "team-writer-pd": 4,
    },
  },
  {
    id: "novelcrafter",
    name: "NovelCrafter",
    shortName: "NovelCrafter",
    categoryId: "writing-codex",
    roleBadge: { ko: "코덱스 연동 BYOK AI 집필", en: "Codex-Backed BYOK Writing" },
    summary: {
      ko: "인물·장소·복선 코덱스(Codex)를 장면 초안과 직접 연결하고 개인 API 키(BYOK)로 보조 모델을 선택하는 집필 워크벤치입니다.",
      en: "Structured novel workbench tying a live Codex directly into scene drafts with bring-your-own-key model routing.",
    },
    strengths: {
      ko: "장면마다 등장인물·설정 코덱스를 자동 참조해 일관성을 유지하고, 원하는 외부·로컬 모델 키를 직접 고를 수 있습니다.",
      en: "Automatic Codex context injection per scene and flexible BYOK routing across cloud or local models.",
    },
    limits: {
      ko: "산문 소설 중심으로 설계돼 시각 스토리보드, 세로 컷 분할, 웹툰 말풍선 분량 검수는 범위 밖입니다.",
      en: "Prose-first editor without visual storyboards, vertical scroll pacing or balloon length budgets.",
    },
    bestPairing: {
      ko: "웹소설 원작 초고 작성 및 각색 전 회차 시놉시스·대본 초안 정리",
      en: "Web-novel drafting and structured scene synopses prior to webtoon adaptation",
    },
    pricing: { ko: "월 구독 + 개인 API 키 실비", en: "Monthly subscription + BYOK model usage" },
    platform: { ko: "웹 브라우저 (PWA)", en: "Web browser (PWA)" },
    officialUrl: "https://www.novelcrafter.com",
    scores: {
      "beat-timeline": 4, "world-bible": 5, "continuity-check": 4, "visual-storyboard": 1,
      "korean-webtoon-flow": 2, "canvas-handoff": 1, "local-ownership": 2, "team-writer-pd": 3,
    },
  },
  {
    id: "scrivener",
    name: "Scrivener",
    shortName: "Scrivener",
    categoryId: "writing-codex",
    roleBadge: { ko: "장편 원고 바인더·코르크보드 표준", en: "Long-Form Binder Standard" },
    summary: {
      ko: "바인더 트리, 코르크보드 카드, 아웃라이너, 분할 화면 참고자료 보기로 장편 소설·대본 집필의 표준으로 자리 잡은 로컬 앱입니다.",
      en: "Battle-tested local writing studio with hierarchical binders, corkboard index cards, outliner and split research panes.",
    },
    strengths: {
      ko: "수십만 자 장편 원고를 로컬 파일로 안정적으로 다루고, 단발 영구 라이선스와 성숙한 컴파일·내보내기 기능이 탄탄합니다.",
      en: "Rock-solid local files for massive manuscripts, one-time pricing and mature compile pipelines.",
    },
    limits: {
      ko: "실시간 다중 팀원 동시 편집, 설정 충돌 자동 진단, 시각 콘티 캔버스 연동은 기본 제공하지 않습니다.",
      en: "No live multiplayer co-editing, automated lore conflict detection or visual panel canvas sync.",
    },
    bestPairing: {
      ko: "1인 글 작가의 장기 연재 대본·웹소설 원고 로컬 작성과 버전 보관",
      en: "Solo writers drafting multi-arc scripts and novels fully offline",
    },
    pricing: { ko: "OS별 1회 영구 구매", en: "One-time purchase per OS" },
    platform: { ko: "Windows · macOS · iOS", en: "Windows · macOS · iOS" },
    officialUrl: "https://www.literatureandlatte.com/scrivener/overview",
    scores: {
      "beat-timeline": 4, "world-bible": 3, "continuity-check": 2, "visual-storyboard": 2,
      "korean-webtoon-flow": 2, "canvas-handoff": 1, "local-ownership": 5, "team-writer-pd": 1,
    },
  },
  {
    id: "obsidian",
    name: "Obsidian",
    shortName: "Obsidian",
    categoryId: "world-wiki",
    roleBadge: { ko: "로컬 마크다운 그래프·캔버스", en: "Local Markdown Graph & Canvas" },
    summary: {
      ko: "로컬 폴더의 일반 마크다운 파일 위에 양방향 링크, 그래프 뷰, 무한 화이트보드 Canvas와 커뮤니티 플러그인을 얹는 지식 도구입니다.",
      en: "Local-first Markdown vault featuring bidirectional links, graph view, infinite Canvas boards and a huge plugin ecosystem.",
    },
    strengths: {
      ko: "데이터 종속 없는 순수 로컬 파일 소유권, 빠른 검색, 자유로운 Canvas 보드와 커뮤니티 플러그인 확장성이 뛰어납니다.",
      en: "Unmatched local Markdown ownership, instant search, flexible Canvas boards and rich plugins.",
    },
    limits: {
      ko: "웹툰 회차 구조·개연성 검사·콘티 컷 배분은 사용자가 직접 템플릿과 플러그인을 조합해야 합니다.",
      en: "Requires manual templates/plugins for episodic webtoon beats, continuity checks or art handoff.",
    },
    bestPairing: {
      ko: "평생 소장할 개인 자료조사·세계관 노트 볼트와 자유로운 아이디어 연결",
      en: "Long-term personal lore vaults, research clipping and freeform concept graphs",
    },
    pricing: { ko: "개인 무료 · Sync/Publish 선택 구독", en: "Free personal · optional Sync/Publish" },
    platform: { ko: "Windows · macOS · Linux · 모바일", en: "Windows · macOS · Linux · Mobile" },
    officialUrl: "https://obsidian.md",
    scores: {
      "beat-timeline": 3, "world-bible": 4, "continuity-check": 2, "visual-storyboard": 3,
      "korean-webtoon-flow": 2, "canvas-handoff": 1, "local-ownership": 5, "team-writer-pd": 2,
    },
  },
  {
    id: "boords",
    name: "Boords",
    shortName: "Boords",
    categoryId: "storyboard",
    roleBadge: { ko: "팀 스토리보드·애니매틱 특화", en: "Team Storyboard & Animatics" },
    summary: {
      ko: "프레임별 그림·대사·연출 노트와 애니매틱 타이밍, 팀·클라이언트 리뷰 승인 흐름에 특화된 온라인 스토리보드 플랫폼입니다.",
      en: "Browser storyboarding platform built for frame-by-frame scripts, animatic timing and client/team sign-off.",
    },
    strengths: {
      ko: "컷별 대사·카메라 지시 정렬, 자동 번호 매기기, PDF/MP4 애니매틱 내보내기와 외부 PD 리뷰 공유가 깔끔합니다.",
      en: "Clean frame numbering, script-to-frame layout, animatic previews and client-friendly review links.",
    },
    limits: {
      ko: "가로 영상(16:9) 프레임 중심이라 한국 세로 스크롤 웹툰의 여백 호흡과 장기 세계관 바이블 관리에는 한계가 있습니다.",
      en: "Horizontal video-frame orientation does not model tall vertical webtoon scroll pacing or deep lore bibles.",
    },
    bestPairing: {
      ko: "PV·모션 웹툰·애니메이션 영상용 스토리보드와 외부 클라이언트 검수",
      en: "Trailer, animatic and video storyboard reviews with external producers",
    },
    pricing: { ko: "무료 체험 + 팀 월 구독", en: "Free trial + monthly team plans" },
    platform: { ko: "웹 브라우저", en: "Web browser" },
    officialUrl: "https://boords.com",
    scores: {
      "beat-timeline": 3, "world-bible": 1, "continuity-check": 2, "visual-storyboard": 5,
      "korean-webtoon-flow": 2, "canvas-handoff": 2, "local-ownership": 1, "team-writer-pd": 4,
    },
  },
  {
    id: "tooning-story",
    name: "Tooning (투닝)",
    nameEn: "Tooning",
    shortName: "Tooning",
    categoryId: "storyboard",
    roleBadge: { ko: "웹툰 콘티·대본·컷 구성 보조", en: "Webtoon Storyboard & Staging" },
    summary: {
      ko: "한국 웹툰 문법에 맞춘 에피소드 대본·캐릭터 배치·배경 컷 구성을 브라우저에서 빠르게 조합하는 웹툰 제작 보조 서비스입니다.",
      en: "Korean webtoon creation suite helping creators assemble scripts, character poses and vertical scenes quickly in the browser.",
    },
    strengths: {
      ko: "한국어 웹툰 연출 문법과 세로 컷 배치, 캐릭터·소품 조합으로 비전공자·글 작가도 시각 콘티를 빠르게 만들 수 있습니다.",
      en: "Fast Korean webtoon scene assembly that lets writers visualize vertical panel rhythm without heavy drawing.",
    },
    limits: {
      ko: "복선 대장·개연성 모순 탐지 같은 심화 장편 세계관 엔진이나 로컬 오프라인 파일 권위는 제한적입니다.",
      en: "Limited deep continuity auditing, foreshadowing ledgers and local-first offline file ownership.",
    },
    bestPairing: {
      ko: "글 작가의 빠른 시각 콘티 초안 제작 및 교육·인스타툰 프로토타이핑",
      en: "Rapid visual roughs for writers and lightweight webtoon prototyping",
    },
    pricing: { ko: "무료 + 개인/팀 구독", en: "Freemium + creator/team plans" },
    platform: { ko: "웹 브라우저", en: "Web browser" },
    officialUrl: "https://tooning.io",
    scores: {
      "beat-timeline": 3, "world-bible": 2, "continuity-check": 2, "visual-storyboard": 4,
      "korean-webtoon-flow": 5, "canvas-handoff": 3, "local-ownership": 1, "team-writer-pd": 3,
    },
  },
  {
    id: "toonstudio",
    name: "ToonStudio (자체 포지션)",
    nameEn: "ToonStudio (Self-Position)",
    shortName: "ToonStudio",
    categoryId: "self",
    isSelfPosition: true,
    roleBadge: { ko: "세계관 바이블·개연성·콘티→캔버스 직결", en: "Lore Bible, Continuity & Canvas Link" },
    summary: {
      ko: "시즌 비트보드, 복선·인물 등장 대장, 설정 개연성 점검(Plausibility Hub)과 에피소드 문서 핸드오프를 작화 캔버스와 한 저장소에 연결합니다.",
      en: "Connects season beat boards, foreshadowing ledgers, plausibility checks and episode handoff directly to the live drawing canvas.",
    },
    strengths: {
      ko: "설정집·대본·콘티가 실제 회차 캔버스·말풍선·3D 장면과 같은 프로젝트 DB(OPFS/SQLite)에서 이어져 복사·붙여넣기 단절을 줄입니다.",
      en: "Unified OPFS/SQLite project authority links lore, scripts and beats straight into panels, balloons and 3D shots.",
    },
    limits: {
      ko: "Scrivener의 수십 년 된 출판 컴파일 생태계나 World Anvil의 공개 백과 포털·인터랙티브 지도 기능 전체를 대체하지는 않습니다.",
      en: "Does not replace Scrivener's print-book compile suite or World Anvil's public map-driven lore portals.",
    },
    bestPairing: {
      ko: "웹툰 글·그림·PD 팀이 세계관 설정부터 콘티·실작화까지 하나의 원본으로 이어가는 제작 흐름",
      en: "Webtoon writer-artist-PD teams connecting lore, beats and thumbnails straight to live panels",
    },
    pricing: { ko: "게스트 즉시 체험 · 팀 협업 플랜", en: "Instant guest entry · team plans" },
    platform: { ko: "웹 브라우저 · PWA · 데스크톱 셸", en: "Web browser · PWA · Desktop shell" },
    officialUrl: "https://www.toonstudio.cloud",
    scores: {
      "beat-timeline": 4, "world-bible": 4, "continuity-check": 5, "visual-storyboard": 4,
      "korean-webtoon-flow": 5, "canvas-handoff": 5, "local-ownership": 5, "team-writer-pd": 4,
    },
  },
];
