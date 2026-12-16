import type { EngineeringAtlasEntry } from "./engineering-atlas-types";
import { readTechnologyDatasetSync } from "./engineering-technology-loader";

type WebPlatformMediaSummaryItem = Pick<
  EngineeringAtlasEntry,
  "id" | "category" | "status" | "name" | "reviewedAt" | "title" | "tagline" | "keyPoints"
>;

const WEB_PLATFORM_MEDIA_SUMMARY: readonly WebPlatformMediaSummaryItem[] = [
  {
    id: "remotion-composition-player",
    category: "web-platform",
    status: "live",
    name: "Remotion",
    reviewedAt: "2026-10-08",
    title: {
      ko: "영상을 '프레임 번호의 함수'로 만들어 브라우저에서 재생하고 MP4로도 굽기",
      en: "Video as a function of the frame number: play it in the browser and bake it to MP4",
    },
    tagline: {
      ko: "Remotion으로 9분 18초 투어는 브라우저에서 실시간 합성하고, 24초 필름은 MP4로 미리 굽습니다.",
      en: "With Remotion the 9m 18s tour is composed live in the browser and the 24-second film is pre-rendered to MP4.",
    },
    keyPoints: [
      { ko: "영상은 프레임 번호를 받는 React 컴포넌트", en: "A video is a React component that receives the frame number" },
      { ko: "투어 컴포지션을 <Player> 와 CLI MP4가 함께 씁니다", en: "One tour composition feeds both <Player> and the CLI MP4" },
      { ko: "실시간 합성은 9분 18초 투어뿐, 24초 필름은 사전 렌더", en: "Only the 9m 18s tour is live; the 24-second film is pre-rendered" },
      { ko: "재생이 막히면 MP4 호환 재생으로 전환", en: "If playback is blocked, switch to compatibility MP4" },
    ],
  },
  {
    id: "webvtt-caption-tracks",
    category: "web-platform",
    status: "live",
    name: "WebVTT",
    reviewedAt: "2026-10-08",
    title: {
      ko: "대본 한 벌에서 자막 파일을 뽑아 <track>으로 거는 법",
      en: "Cutting caption files from one script and attaching them with <track>",
    },
    tagline: {
      ko: "내레이션 큐 한 벌에서 한·영 WebVTT와 재생 중 자막을 함께 만들어 서로 어긋나지 않게 합니다.",
      en: "One set of narration cues yields the Korean and English WebVTT files and the in-player captions, so they cannot drift.",
    },
    keyPoints: [
      { ko: "큐 스펙 한 벌에서 한·영 VTT와 재생 중 자막을 생성", en: "One cue spec generates the KO/EN VTT and the in-player captions" },
      { ko: "VTT는 <track kind=captions> 로 연결 (MP4·브랜드 필름)", en: "VTT attaches via <track kind=captions> (MP4 and brand film)" },
      { ko: "Remotion 재생기는 자막을 영상 위에 직접 그립니다", en: "The Remotion player draws captions onto the picture itself" },
      { ko: "생성기 --check가 낡은 자막을 잡습니다", en: "The generator's --check catches stale captions" },
    ],
  },
  {
    id: "http-range-blob-seekable-media",
    category: "web-platform",
    status: "live",
    name: "HTTP Range",
    reviewedAt: "2026-10-08",
    title: {
      ko: "서버가 Range를 무시해도 탐색되도록, 검증한 파일을 통째로 받아 재생하기",
      en: "Seeking that survives servers which ignore Range: download a verified file whole and play it from a Blob",
    },
    tagline: {
      ko: "Range 지원 여부에 기대지 않고, 형식·크기를 검사한 완전한 파일을 Blob 주소로 재생합니다.",
      en: "It does not depend on Range support: a fully downloaded, checked file is played from a Blob URL.",
    },
    keyPoints: [
      { ko: "Range를 감지하지 않고 처음부터 통째로 받습니다", en: "No Range detection: always download the whole file" },
      { ko: "200, 형식, 크기(영상 32MiB·오디오 12MiB)를 검사", en: "Checks 200, type and size (32 MiB video, 12 MiB audio)" },
      { ko: "blob: 주소로 재생하고 끝나면 revoke", en: "Plays from a blob: URL and revokes it afterwards" },
      { ko: "대가는 시작 전 다운로드와 메모리", en: "The price is the upfront download and memory" },
    ],
  },
  {
    id: "video-object-json-ld",
    category: "web-platform",
    status: "live",
    name: "JSON-LD",
    reviewedAt: "2026-10-08",
    title: {
      ko: "검색엔진에게 영상의 길이와 챕터를 알리는 JSON-LD 명찰",
      en: "A JSON-LD name tag that tells search engines a video's length and chapters",
    },
    tagline: {
      ko: "영상 페이지가 길이와 썸네일, 챕터를 JSON-LD로 선언합니다. 정적 HTML이 아니라 JS가 실행된 뒤에 생깁니다.",
      en: "Video pages declare length, thumbnail and chapters in JSON-LD, added after JavaScript runs rather than in static HTML.",
    },
    keyPoints: [
      { ko: "VideoObject와 챕터 Clip 10개를 JSON-LD로 선언", en: "VideoObject plus ten chapter Clips declared in JSON-LD" },
      { ko: "재생 시간 PT9M18S는 영상 길이(558초)에서 계산", en: "The duration PT9M18S is computed from the 558-second length" },
      { ko: "정적 HTML이 아니라 JS 실행 뒤 <head> 에 주입", en: "Added to <head> after JS runs, not present in static HTML" },
      { ko: "검색 노출 효과는 검증하지 못했습니다", en: "The effect on search results was not verified" },
    ],
  },
  {
    id: "aria-tabs-site-section-tabs",
    category: "web-platform",
    status: "live",
    name: "WAI-ARIA Tabs",
    reviewedAt: "2026-10-08",
    title: {
      ko: "긴 페이지를 '한 번에 한 묶음'으로 접는 접근 가능한 탭",
      en: "Accessible tabs that fold a long page into one section at a time",
    },
    tagline: {
      ko: "tablist, tab, tabpanel 역할과 ←/→/Home/End 키로 공개 페이지의 긴 목록을 탭으로 묶습니다.",
      en: "The tablist, tab and tabpanel roles plus the arrow, Home and End keys fold long public pages into tabs.",
    },
    keyPoints: [
      { ko: "tablist · tab · tabpanel 역할과 aria-selected/controls", en: "tablist, tab, tabpanel roles with aria-selected and controls" },
      { ko: "선택 탭만 tabIndex 0, ←/→/Home/End로 이동", en: "Only the selected tab has tabIndex 0; arrows, Home and End move" },
      { ko: "?view= 같은 쿼리로 탭 상태를 주소에 담습니다", en: "Tab state lives in the address through queries like ?view=" },
      { ko: "키보드 단위 테스트·스크린 리더 실측은 미확인", en: "No keyboard unit test or screen-reader run was found" },
    ],
  },
];

const MEDIA_IDS = new Set(WEB_PLATFORM_MEDIA_SUMMARY.map((item) => item.id));
const SYNC_FULL_MEDIA = (readTechnologyDatasetSync("atlas")?.entries ?? []).filter((entry) =>
  MEDIA_IDS.has(entry.id),
);

export const ENGINEERING_ATLAS_WEB_PLATFORM_MEDIA: readonly WebPlatformMediaSummaryItem[] =
  SYNC_FULL_MEDIA.length > 0 ? SYNC_FULL_MEDIA : WEB_PLATFORM_MEDIA_SUMMARY;
