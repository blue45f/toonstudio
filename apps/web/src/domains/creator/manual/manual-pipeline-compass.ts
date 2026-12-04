import { buildReturnContextHref } from "@/shared/navigation/return-context";

import { manualArticleHref } from "./studio-manual-search";

/**
 * 사이트 전반과 스튜디오 에디터의 5단계 표준 창작 공정을 하나로 잇는 정본 나침반 데이터.
 * - 에디터나 캔버스 런타임을 import하지 않는 순수 데이터·순수 함수 모듈이다.
 * - 매뉴얼 홈(`/studio/manual`), 개별 매뉴얼 문서(`ManualArticleView`), 에디터 상단 5단계 공정 스위처,
 *   도움말 센터(`/help`, `StudioHelpHubDialog`)가 동일한 단계 순서와 체크리스트를 공유한다.
 */

export type ManualPipelineStageId =
  | "plan"
  | "stage-3d"
  | "draw-color"
  | "lettering-audio"
  | "preflight-publish";

export interface ManualBilingualCopy {
  readonly ko: string;
  readonly en: string;
}

export interface ManualStageCheckItem {
  readonly id: string;
  readonly label: ManualBilingualCopy;
}

export interface ManualEcosystemBridgeLink {
  readonly id: string;
  readonly href: string;
  readonly label: ManualBilingualCopy;
  readonly detail: ManualBilingualCopy;
}

export interface ManualThreeSubstage {
  readonly order: 1 | 2 | 3 | 4;
  readonly badge: string;
  readonly title: ManualBilingualCopy;
  readonly detail: ManualBilingualCopy;
  readonly articleId: string;
  readonly sectionAnchor?: string;
}

export interface ManualPipelineStage {
  readonly id: ManualPipelineStageId;
  readonly stepNumber: "01" | "02" | "03" | "04" | "05";
  readonly shortLabel: ManualBilingualCopy;
  readonly title: ManualBilingualCopy;
  readonly summary: ManualBilingualCopy;
  readonly goal: ManualBilingualCopy;
  readonly blockerTip: ManualBilingualCopy;
  readonly primaryArticleId: string;
  readonly companionArticleIds: readonly string[];
  readonly primaryWorkspacePath: string;
  readonly primaryWorkspaceLabel: ManualBilingualCopy;
  readonly checks: readonly [ManualStageCheckItem, ManualStageCheckItem, ManualStageCheckItem];
  readonly ecosystemLinks: readonly ManualEcosystemBridgeLink[];
}

export const MANUAL_PIPELINE_STORAGE_KEY = "toonstudio-manual-pipeline-checks";

export const MANUAL_THREE_SUBSTAGES: readonly ManualThreeSubstage[] = Object.freeze([
  {
    order: 1,
    badge: "Build",
    title: { ko: "1 · 공간 조립", en: "1 · Build Set" },
    detail: {
      ko: "줄자 추론과 바닥 접지(Y=0), .skp 단위 검증으로 건물·가구 실제 크기를 맞춰요.",
      en: "Match real-world scale with tape inference, Y=0 floor grounding, and .skp unit checks.",
    },
    articleId: "background-3d",
    sectionAnchor: "inference",
  },
  {
    order: 2,
    badge: "Pose",
    title: { ko: "2 · 캐릭터 포즈", en: "2 · Character Pose" },
    detail: {
      ko: "3D 캐릭터 작업실에서 관절 실루엣과 손·의상·머리카락 겹침을 여러 각도에서 점검해요.",
      en: "Tune joint silhouettes and check hand, outfit, and hair collisions from multiple angles.",
    },
    articleId: "character-3d",
    sectionAnchor: "pose",
  },
  {
    order: 3,
    badge: "Shot",
    title: { ko: "3 · 카메라 컷 고정", en: "3 · Camera Shot" },
    detail: {
      ko: "인물 눈높이와 배경 수평선·원근감을 일치시켜 이번 컷의 카메라 구도를 확정해요.",
      en: "Lock camera framing by aligning character eye level with the background horizon.",
    },
    articleId: "background-3d",
    sectionAnchor: "compose",
  },
  {
    order: 4,
    badge: "Live Ink",
    title: { ko: "4 · 선화 브리지", en: "4 · Live Ink Bridge" },
    detail: {
      ko: "원본 3D 장면을 보존한 채 인물 주선과 어울리는 굵기로 비파괴 배경 선화를 추출해요.",
      en: "Extract non-destructive line art balanced with character ink while preserving the 3D scene.",
    },
    articleId: "background-3d",
    sectionAnchor: "line",
  },
]);

export const MANUAL_PIPELINE_STAGES: readonly ManualPipelineStage[] = Object.freeze([
  {
    id: "plan",
    stepNumber: "01",
    shortLabel: { ko: "1 기획·콘티", en: "1 Plan & Boards" },
    title: { ko: "기획 · 리서치 · 세로 콘티 설계", en: "Planning, Research & Vertical Storyboard" },
    summary: {
      ko: "장르 프리셋이나 탐색 3컷 리믹스로 빈 캔버스 부담 없이 시작하고, 컷 호흡과 대사 자리를 먼저 잡아요.",
      en: "Start fast with genre presets or 3-panel remixes, blocking vertical pacing and dialogue slots first.",
    },
    goal: {
      ko: "그림을 그리기 전에 글과 막대 인물 콘티만 읽어도 한 화의 흐름이 이해되는 상태",
      en: "A readable storyboard where episode pacing makes sense before final drawing begins",
    },
    blockerTip: {
      ko: "첫 화면이 막막하면 /create에서 장르 프리셋 4종 중 하나를 고르거나 3컷만 먼저 잡아 보세요.",
      en: "Stuck on a blank page? Pick one of the 4 genre presets on /create and block just 3 panels first.",
    },
    primaryArticleId: "episode-flow",
    companionArticleIds: ["getting-started", "workspace", "ai-director"],
    primaryWorkspacePath: "/create",
    primaryWorkspaceLabel: { ko: "장르 프리셋·콘티 시작하기", en: "Start with presets & boards" },
    checks: [
      {
        id: "plan-beat",
        label: {
          ko: "이번 화의 시작과 끝 변화를 한두 문장으로 정리했어요",
          en: "Summarized the episode's opening and ending beat in 1–2 sentences",
        },
      },
      {
        id: "plan-balloon-space",
        label: {
          ko: "그림보다 먼저 말풍선이 들어갈 여백과 컷 크기를 나눴어요",
          en: "Reserved speech balloon breathing room and panel heights before sketching",
        },
      },
      {
        id: "plan-scroll-read",
        label: {
          ko: "위에서 아래로 스크롤하며 대사만으로 장면 흐름이 읽히는지 확인했어요",
          en: "Scrolled top-to-bottom to verify the story reads clearly from roughs alone",
        },
      },
    ],
    ecosystemLinks: [
      {
        id: "discover-bridge",
        href: "/discover",
        label: { ko: "작품 탐색 · 레퍼런스 찾기", en: "Discover & references" },
        detail: { ko: "장르 흐름 비교 후 창작 아이디어 연결", en: "Compare genre trends and spark ideas" },
      },
      {
        id: "research-pinboard",
        href: "/research",
        label: { ko: "리서치 고증 · CC0 자료", en: "Research & CC0 archive" },
        detail: { ko: "시대·건축·복식 참고 자료 검색", en: "Find era, architecture & costume refs" },
      },
    ],
  },
  {
    id: "stage-3d",
    stepNumber: "02",
    shortLabel: { ko: "2 3D/배경", en: "2 3D & Set" },
    title: { ko: "3D 공간 조립 · 캐릭터 포즈 · 선화 추출", en: "3D Set Assembly, Character Pose & Line Extraction" },
    summary: {
      ko: "어려운 투시와 포즈를 Build → Pose → Shot → Live Ink 4단계 순서로 고정하고 선화로 넘겨요.",
      en: "Lock tricky perspective and poses via Build → Pose → Shot → Live Ink before inking.",
    },
    goal: {
      ko: "인물 눈높이와 3D 배경 수평선이 일치하고 원고 선 굵기에 맞는 가이드·선화가 준비된 상태",
      en: "Matched horizon and character eye-level with clean 3D guide or extracted line layer",
    },
    blockerTip: {
      ko: "가져온 .skp 배경 크기가 이상하면 단위 질문에서 미터/센티미터를 다시 맞춰 인물 키와 비교하세요.",
      en: "If an imported .skp looks tiny or huge, re-select meters/cm in the unit prompt and compare against a character.",
    },
    primaryArticleId: "background-3d",
    companionArticleIds: ["character-3d", "assets"],
    primaryWorkspacePath: "/studio/bg3d",
    primaryWorkspaceLabel: { ko: "3D 배경 스튜디오 열기", en: "Open 3D Background Studio" },
    checks: [
      {
        id: "3d-ground-scale",
        label: {
          ko: "가구·건물이 바닥에 제대로 닿아 있고 인물과 실제 크기 비율이 맞아요",
          en: "Props rest cleanly on the floor at accurate human scale",
        },
      },
      {
        id: "3d-pose-silhouette",
        label: {
          ko: "캐릭터 포즈의 손·발 접지와 의상·머리카락 겹침을 여러 방향에서 확인했어요",
          en: "Checked hand/foot contact and outfit/hair overlap from multiple angles",
        },
      },
      {
        id: "3d-live-ink",
        label: {
          ko: "추출한 배경 선 굵기가 인물 주선과 자연스럽게 어울리도록 분리 레이어에 뒀어요",
          en: "Placed extracted 3D lines on a separate layer balanced with character ink",
        },
      },
    ],
    ecosystemLinks: [
      {
        id: "character-studio",
        href: "/studio/character",
        label: { ko: "3D 캐릭터 작업실", en: "3D Character Studio" },
        detail: { ko: "체형·표정·포즈 프리셋과 VRM 생성", en: "Body, expression, pose & VRM tools" },
      },
      {
        id: "market-3d",
        href: "/market",
        label: { ko: "창작 마켓 · Rights BOM 확인", en: "Creator Market & Rights BOM" },
        detail: { ko: "이용 조건이 명시된 3D·브러시 소재", en: "3D & brush assets with clear licenses" },
      },
    ],
  },
  {
    id: "draw-color",
    stepNumber: "03",
    shortLabel: { ko: "3 작화/채색", en: "3 Draw & Color" },
    title: { ko: "선화 확정 · 밑색 채우기 · 비파괴 후보정", en: "Inking, Flat Color Fill & Non-Destructive Grading" },
    summary: {
      ko: "러프·선화·밑색·명암 레이어를 역할별로 분리하고, 로컬 자동 저장을 확인하며 안정적으로 작화해요.",
      en: "Separate rough, ink, flat, and shading layers while keeping local OPFS saves verified.",
    },
    goal: {
      ko: "선화 잠금과 레이어 분리가 유지되어 나중에 색이나 표정만 언제든 안전하게 고칠 수 있는 상태",
      en: "Cleanly separated and locked ink/color layers ready for effortless revisions",
    },
    blockerTip: {
      ko: "안 그려지거나 색이 새면 ① 선택한 레이어 잠금·숨김 ② 남아 있는 픽셀 선택(Ctrl/⌘+D) ③ 틈 닫기 설정부터 확인하세요.",
      en: "Can't draw or fill leaks? Check (1) layer lock/visibility, (2) active pixel selection (Ctrl/⌘+D), and (3) gap closing.",
    },
    primaryArticleId: "brushes",
    companionArticleIds: ["layers", "selection-fill", "filters", "shortcuts"],
    primaryWorkspacePath: "/studio",
    primaryWorkspaceLabel: { ko: "스튜디오 캔버스 열기", en: "Open Studio Canvas" },
    checks: [
      {
        id: "draw-layer-split",
        label: {
          ko: "러프·선화·밑색·명암 레이어를 나누고 완성한 선화 레이어를 잠갔어요",
          en: "Separated rough, ink, flat, and shade layers and locked finished inks",
        },
      },
      {
        id: "draw-fill-clean",
        label: {
          ko: "확대 보기에서 밑색이 선 밖으로 새거나 흰 틈이 남지 않았는지 점검했어요",
          en: "Verified at 100%+ zoom that flat fills have no leaks or white halos",
        },
      },
      {
        id: "draw-local-backup",
        label: {
          ko: "큰 필터·합치기 전에 저장 상태를 확인하고 편집 원본 사본을 남겼어요",
          en: "Confirmed save status and kept an editable copy before heavy filters or merges",
        },
      },
    ],
    ecosystemLinks: [
      {
        id: "devices-remote",
        href: "/devices",
        label: { ko: "보조 기기 · PC GPU 연결", en: "Companion devices & PC GPU" },
        detail: { ko: "스마트폰 팔레트·발 페달·워치 연동", en: "Pair phone remotes, pedals & watch" },
      },
      {
        id: "learn-courses",
        href: "/learn",
        label: { ko: "배우기 · 작화 실습 강좌", en: "Learn & guided lessons" },
        detail: { ko: "구도·선화·채색 표현 기법 익히기", en: "Practice composition, ink & color" },
      },
    ],
  },
  {
    id: "lettering-audio",
    stepNumber: "04",
    shortLabel: { ko: "4 식자/오디오", en: "4 Text & Audio" },
    title: { ko: "말풍선 · 한국어 어절 줄바꿈 · 장면 BGM", en: "Speech Balloons, Korean Line-Breaking & Scene BGM" },
    summary: {
      ko: "모바일 폭에서도 한눈에 읽히도록 대사 호흡과 여백을 맞추고, 필요하면 번역 초안과 독자용 BGM을 더해요.",
      en: "Tune balloon padding and reading order for mobile screens, plus optional translation drafts and BGM.",
    },
    goal: {
      ko: "휴대폰 화면 크기로 줄여 읽어도 말풍선 순서가 헷갈리지 않고 중요한 표정을 가리지 않는 상태",
      en: "Natural reading order and crisp legibility at mobile viewport width without covering expressions",
    },
    blockerTip: {
      ko: "글을 입력한 뒤 B·V 같은 단축키가 안 먹히면 텍스트 편집을 마치고 캔버스 빈 곳을 한 번 눌러 초점을 옮기세요.",
      en: "If tool shortcuts type letters instead, finish text editing and click the canvas to return focus.",
    },
    primaryArticleId: "lettering",
    companionArticleIds: ["assets", "music-ost"],
    primaryWorkspacePath: "/studio/comic",
    primaryWorkspaceLabel: { ko: "웹툰 구성·식자 열기", en: "Open Webtoon Layout & Text" },
    checks: [
      {
        id: "text-reading-order",
        label: {
          ko: "말풍선 위치가 위→아래, 왼→오른쪽 시선 흐름을 자연스럽게 따라가요",
          en: "Speech balloons follow a natural top-to-bottom, left-to-right reading flow",
        },
      },
      {
        id: "text-mobile-legibility",
        label: {
          ko: "휴대폰 크기로 축소해 봤을 때 대사 줄바꿈과 안쪽 여백이 답답하지 않아요",
          en: "Verified comfortable line breaks and inner balloon padding at phone scale",
        },
      },
      {
        id: "text-editable-master",
        label: {
          ko: "나중에 오탈자나 번역을 고칠 수 있도록 텍스트 편집 가능 원본을 유지했어요",
          en: "Kept text layers editable rather than flattening only to raster images",
        },
      },
    ],
    ecosystemLinks: [
      {
        id: "ost-studio",
        href: "/studio/assets/audio",
        label: { ko: "애니 OST · 장면 BGM 만들기", en: "OST & Scene BGM Maker" },
        detail: { ko: "대사를 방해하지 않는 회차 배경음악 연결", en: "Create or import episode soundtracks" },
      },
      {
        id: "production-collab",
        href: "/production",
        label: { ko: "팀 프로덕션 · 분업 보드", en: "Team Production Hub" },
        detail: { ko: "어시스턴트 초대·역할 패키지·일정 관리", en: "Invite assistants & track stage tasks" },
      },
    ],
  },
  {
    id: "preflight-publish",
    stepNumber: "05",
    shortLabel: { ko: "5 검수/출고", en: "5 Preflight & Export" },
    title: { ko: "프리플라이트 검수 · Rights BOM · 규격 분할 출고", en: "Preflight Check, Rights BOM & Platform Slicing" },
    summary: {
      ko: "모바일 가독성, 말풍선이 잘리지 않는 안전 분할, 상업 이용 권리(Rights BOM)를 점검한 뒤 출고해요.",
      en: "Verify mobile legibility, smart gutter slicing, and Rights BOM license clearance before export.",
    },
    goal: {
      ko: "레이어가 살아 있는 편집 원본과 연재처 규격에 맞춘 출고본이 분리 보관되고 권리 충돌이 0건인 상태",
      en: "Zero license conflicts, verified sliced images, and safely archived editable master files",
    },
    blockerTip: {
      ko: "비상업(NC)이나 출처 미확인 소재가 걸리면 출고 전에 상업 허용 소재로 교체하거나 크레딧 표기를 챙기세요.",
      en: "If Rights BOM flags NC or unverified assets, swap them for commercial-safe assets or add required credits first.",
    },
    primaryArticleId: "export",
    companionArticleIds: ["save-recovery", "production-tools", "troubleshooting"],
    primaryWorkspacePath: "/studio/publish",
    primaryWorkspaceLabel: { ko: "검수·발행 준비 열기", en: "Open Preflight & Publishing" },
    checks: [
      {
        id: "export-master-saved",
        label: {
          ko: "이미지 내보내기와 별개로 레이어·3D가 살아 있는 편집 원본을 백업했어요",
          en: "Backed up the editable master project separately from flattened export images",
        },
      },
      {
        id: "export-rights-bom",
        label: {
          ko: "사용한 3D·글꼴·소재·음원의 상업 이용 조건(Rights BOM)에 충돌이 없어요",
          en: "Cleared all 3D, font, asset, and audio licenses in Rights BOM for commercial use",
        },
      },
      {
        id: "export-reopen-check",
        label: {
          ko: "내보낸 분할 이미지들을 편집기 밖에서 다시 열어 잘림·순서·오탈자를 최종 확인했어요",
          en: "Re-opened exported slices outside the editor to confirm order, crops, and typos",
        },
      },
    ],
    ecosystemLinks: [
      {
        id: "publish-package",
        href: "/publish",
        label: { ko: "외부 채널 배포 패키지", en: "Channel distribution package" },
        detail: { ko: "게시 정보 JSON 및 피드 미리보기 준비", en: "Prepare metadata JSON & feed preview" },
      },
      {
        id: "cli-integrations",
        href: "/integrations",
        label: { ko: "CLI 슬라이서 · 권리 검사 자동화", en: "CLI slicer & rights-check" },
        detail: { ko: "터미널 명령으로 다회차 일괄 검증", en: "Batch-verify episodes from terminal" },
      },
    ],
  },
]);

const ARTICLE_TO_STAGE_MAP: Readonly<Record<string, ManualPipelineStageId>> = Object.freeze({
  "episode-flow": "plan",
  "getting-started": "plan",
  workspace: "plan",
  "ai-director": "plan",
  "character-3d": "stage-3d",
  "background-3d": "stage-3d",
  brushes: "draw-color",
  "selection-fill": "draw-color",
  layers: "draw-color",
  filters: "draw-color",
  shortcuts: "draw-color",
  lettering: "lettering-audio",
  assets: "lettering-audio",
  "music-ost": "lettering-audio",
  "save-recovery": "preflight-publish",
  export: "preflight-publish",
  "production-tools": "preflight-publish",
  troubleshooting: "preflight-publish",
});

export function findManualPipelineStage(stageId: ManualPipelineStageId): ManualPipelineStage {
  return MANUAL_PIPELINE_STAGES.find((stage) => stage.id === stageId) ?? MANUAL_PIPELINE_STAGES[0]!;
}

export function resolveManualStageForArticle(articleId: string | null | undefined): {
  readonly stage: ManualPipelineStage;
  readonly stageIndex: number;
  readonly previousStage?: ManualPipelineStage;
  readonly nextStage?: ManualPipelineStage;
} | null {
  if (!articleId) return null;
  const stageId = ARTICLE_TO_STAGE_MAP[articleId];
  if (!stageId) return null;
  const stageIndex = MANUAL_PIPELINE_STAGES.findIndex((candidate) => candidate.id === stageId);
  if (stageIndex < 0) return null;
  return {
    stage: MANUAL_PIPELINE_STAGES[stageIndex]!,
    stageIndex,
    previousStage: MANUAL_PIPELINE_STAGES[stageIndex - 1],
    nextStage: MANUAL_PIPELINE_STAGES[stageIndex + 1],
  };
}

/** 스튜디오 상단 5단계 스위처 키(`story` | `bg3d` | `draw` | `lettering` | `export`)를 공정 데이터에 대응시킨다. */
export function resolveManualPipelineStageByEditorKey(
  editorKey: "story" | "bg3d" | "draw" | "lettering" | "export",
): ManualPipelineStage {
  switch (editorKey) {
    case "story":
      return findManualPipelineStage("plan");
    case "bg3d":
      return findManualPipelineStage("stage-3d");
    case "draw":
      return findManualPipelineStage("draw-color");
    case "lettering":
      return findManualPipelineStage("lettering-audio");
    case "export":
      return findManualPipelineStage("preflight-publish");
  }
}

/** 현재 활성 도구 명령 ID(`tool.pen`, `tool.fill` 등)나 탭 맥락에 맞는 가장 구체적인 인앱 매뉴얼 경로를 돌려준다. */
export function resolveContextualManualHref(
  toolCommandId?: string | null,
  returnPath?: string | null,
): string {
  const normalized = (toolCommandId ?? "").trim().toLowerCase();
  let articleId: string | null = null;
  if (normalized.includes("fill") || normalized.includes("lasso") || normalized.includes("marquee") || normalized.includes("mask")) {
    articleId = "selection-fill";
  } else if (normalized.includes("pen") || normalized.includes("brush") || normalized.includes("eraser") || normalized.includes("smudge") || normalized.includes("wet-mix") || normalized.includes("eyedropper")) {
    articleId = "brushes";
  } else if (normalized.includes("text") || normalized.includes("bubble") || normalized.includes("lettering")) {
    articleId = "lettering";
  } else if (normalized.includes("layer")) {
    articleId = "layers";
  } else if (normalized.includes("dodge") || normalized.includes("liquify") || normalized.includes("filter") || normalized.includes("crop") || normalized.includes("transform")) {
    articleId = "filters";
  } else if (normalized.includes("character") || normalized.includes("poser") || normalized.includes("vrm")) {
    articleId = "character-3d";
  } else if (normalized.includes("bg3d") || normalized.includes("3d") || normalized.includes("scene")) {
    articleId = "background-3d";
  } else if (normalized.includes("export") || normalized.includes("publish")) {
    articleId = "export";
  } else if (normalized.includes("save") || normalized.includes("recovery")) {
    articleId = "save-recovery";
  }

  const baseHref = articleId ? manualArticleHref(articleId) : "/studio/manual";
  if (!returnPath) return baseHref;
  return buildReturnContextHref(baseHref, {
    returnTo: returnPath,
    intent: "manual-deep-link",
  });
}

/** 매뉴얼 공정 카드에서 스튜디오 작업 공간을 열 때 복귀 맥락을 실어 보낸다. */
export function manualPipelineWorkspaceHref(stage: ManualPipelineStage): string {
  return buildReturnContextHref(stage.primaryWorkspacePath, {
    returnTo: manualArticleHref(stage.primaryArticleId),
    intent: "manual-deep-link",
  });
}

export type ManualPipelineCheckState = Readonly<Record<string, boolean>>;

export function loadManualPipelineChecklist(
  storage: Pick<Storage, "getItem"> | null | undefined = typeof window !== "undefined" ? window.localStorage : null,
): ManualPipelineCheckState {
  if (!storage) return {};
  try {
    const raw = storage.getItem(MANUAL_PIPELINE_STORAGE_KEY);
    if (!raw) return {};
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return {};
    const next: Record<string, boolean> = {};
    for (const [key, value] of Object.entries(parsed as Record<string, unknown>)) {
      if (value === true) next[key] = true;
    }
    return next;
  } catch {
    return {};
  }
}

export function saveManualPipelineChecklist(
  state: ManualPipelineCheckState,
  storage: Pick<Storage, "setItem"> | null | undefined = typeof window !== "undefined" ? window.localStorage : null,
): void {
  if (!storage) return;
  try {
    storage.setItem(MANUAL_PIPELINE_STORAGE_KEY, JSON.stringify(state));
  } catch {
    // 저장소가 비활성화된 환경에서도 체크리스트 UI 자체는 메모리 상태로 계속 동작한다.
  }
}
