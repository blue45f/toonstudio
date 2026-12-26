import { studioProjectSectionHref } from "../studio-project-views";
import type {
  CreatorIntelligenceProviderState,
  CreatorIntelligenceReferenceProvider,
} from "./studio-creator-intelligence-client";

export const CARD = "rounded-3xl border border-line bg-panel p-5 shadow-sm";
export const INPUT = "min-h-10 w-full rounded-xl border border-line bg-canvas px-3 py-2 text-sm text-fg outline-none focus:border-accent";
export const BUTTON = "inline-flex min-h-10 items-center justify-center gap-2 rounded-xl border border-line bg-raised px-3 py-2 text-sm font-semibold text-fg transition hover:border-accent/50 disabled:cursor-not-allowed disabled:opacity-50";
export const PRIMARY = `${BUTTON} border-accent bg-accent text-on-accent hover:bg-accent/90`;
export const EMPTY_SOUND_CAPTIONS = "data:text/vtt;charset=utf-8,WEBVTT%0A%0A";

export const REFERENCE_STARTERS = {
  image: {
    ko: [
      ["배경", "cinematic rainy night alley background"],
      ["실내", "cozy studio apartment interior reference"],
      ["소품", "vintage desk objects prop reference"],
      ["복식", "modern street fashion full body reference"],
      ["조명", "dramatic rim lighting portrait reference"],
      ["자연", "misty forest path environment reference"],
    ],
    en: [
      ["Background", "cinematic rainy night alley background"],
      ["Interior", "cozy studio apartment interior reference"],
      ["Props", "vintage desk objects prop reference"],
      ["Costume", "modern street fashion full body reference"],
      ["Lighting", "dramatic rim lighting portrait reference"],
      ["Nature", "misty forest path environment reference"],
    ],
  },
  video: {
    ko: [
      ["카메라 이동", "cinematic slow camera movement city"],
      ["걷기", "person walking full body side view"],
      ["군중", "busy city crowd movement"],
      ["비", "rain falling at night cinematic"],
      ["바다", "ocean waves slow motion"],
      ["연기", "smoke drifting dark background"],
    ],
    en: [
      ["Camera move", "cinematic slow camera movement city"],
      ["Walking", "person walking full body side view"],
      ["Crowd", "busy city crowd movement"],
      ["Rain", "rain falling at night cinematic"],
      ["Ocean", "ocean waves slow motion"],
      ["Smoke", "smoke drifting dark background"],
    ],
  },
} as const;

export const REFERENCE_PROVIDER_META: Readonly<Record<
  CreatorIntelligenceReferenceProvider,
  {
    readonly label: string;
    readonly cacheLabel: string;
    readonly policyKo: string;
    readonly policyEn: string;
  }
>> = {
  openverse: {
    label: "Openverse",
    cacheLabel: "discovery only",
    policyKo: "원본 출처의 현재 라이선스를 다시 확인한 뒤 사용하세요.",
    policyEn: "Verify the current license on the original source before reuse.",
  },
  pexels: {
    label: "Pexels",
    cacheLabel: "6h API cache",
    policyKo: "Pexels와 사진가 출처를 함께 유지하며 레퍼런스 용도로 탐색해요.",
    policyEn: "Keep both Pexels and photographer attribution with every reference.",
  },
  pixabay: {
    label: "Pixabay",
    cacheLabel: "24h API cache",
    policyKo: "검색 결과는 임시 미리보기이며 실제 사용 전 콘텐츠 라이선스와 제3자 권리를 확인해요.",
    policyEn: "Search previews are temporary; verify the content license and third-party rights before use.",
  },
};

export function stateLabel(state: CreatorIntelligenceProviderState, locale: "ko" | "en"): string {
  if (state === "ready") return locale === "ko" ? "사용 가능" : "Ready";
  if (state === "disabled") return locale === "ko" ? "운영 비활성" : "Disabled";
  return locale === "ko" ? "설정 필요" : "Setup required";
}

export function capabilityLinks(projectId: string) {
  return [
    ["pose", "Pose Director", "/studio/poser", "웹캠·사진 포즈 추출과 33 랜드마크 스켈레톤"],
    ["references", "Reference Vault", "#reference-vault", "출처·라이선스 메타데이터를 보존하는 레퍼런스 보드"],
    ["continuity", "Continuity Guardian", studioProjectSectionHref(projectId, "story", "characters"), "캐릭터 Bible과 결정적 연속성 검사"],
    ["lettering", "Smart Lettering", `/studio/work/${encodeURIComponent(projectId)}/canvas`, "말풍선 fitting·꼬리·금칙처리·세로쓰기"],
    ["localization", "Localization Studio", studioProjectSectionHref(projectId, "story", "localization"), "용어집·번역 메모리·말풍선 재조판"],
    ["review", "Realtime Review", studioProjectSectionHref(projectId, "review", "comments"), "좌표 댓글·멘션·승인·CRDT 협업"],
    ["lift3d", "2D → 3D Reference", "/studio/lift3d", "기기 내 GLB 변환 + 선택적 Meshy 작업"],
    ["scene", "Scene Reference", "#scene-reference", "장소·과거 날씨·일출·일몰 기반 장면 카드"],
    ["sfx", "Sound FX Lab", "#sound-fx", "Freesound 검색 + 선택적 생성형 효과음"],
    ["preflight", "Publish Preflight", studioProjectSectionHref(projectId, "export", "preflight"), "로컬 품질 검사 + 선택적 외부 SafeSearch"],
    ["timeline", "Story Timeline", studioProjectSectionHref(projectId, "story", "timeline"), "사건·상태 변화의 시간 순서 검증"],
    ["graph", "World Wiki & Relations", studioProjectSectionHref(projectId, "story", "relations"), "캐릭터·조직·사건 관계 그래프"],
    ["motion", "Motion Comic", `/studio/work/${encodeURIComponent(projectId)}/motion`, "pan·zoom·cue·SFX 기반 애니매틱/영상 출력"],
    ["anilist", "AniList Explorer", "#anilist-reference", "계약 확인 후 메타데이터 전용 작품 탐색"],
  ] as const;
}
