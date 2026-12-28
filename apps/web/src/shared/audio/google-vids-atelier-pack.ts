/**
 * Google Vids Omni 10초 미리보기 클립 6종 · Lyria 3 연주 배경음 4곡 정적 카탈로그.
 * 런타임 외부 fetch, 계정 조회, 스토리지 쓰기를 수행하지 않는다.
 * 모든 비디오·오디오 요소는 클릭 후 마운트(preload="none")로만 재생한다.
 */

export const GOOGLE_VIDS_URL = "https://vids.new" as const;

export type GoogleVidsWalkthroughId =
  | "vids-quickstart-draw"
  | "vids-workflow-5steps"
  | "vids-export-3choices"
  | "vids-rights-safe-check"
  | "vids-3d-pose-to-ink"
  | "vids-promo-trailer-cut";

export type GoogleVidsLyriaTrackId =
  | "lyria-morning-ink-sketch"
  | "lyria-celadon-3d-atelier"
  | "lyria-manuscript-proof-calm"
  | "lyria-trailer-opening-pulse";

export interface GoogleVidsWalkthroughClip {
  readonly id: GoogleVidsWalkthroughId;
  readonly videoSrc: string;
  readonly posterSrc: string;
  readonly captionsKoSrc: string;
  readonly captionsEnSrc: string;
  readonly durationSec: 9.5;
  readonly width: 960;
  readonly height: 540;
  readonly titleKo: string;
  readonly titleEn: string;
  readonly summaryKo: string;
  readonly summaryEn: string;
  readonly altKo: string;
  readonly altEn: string;
}

export interface GoogleVidsLyriaTrack {
  readonly id: GoogleVidsLyriaTrackId;
  readonly audioSrc: string;
  readonly durationSec: 30.7;
  readonly titleKo: string;
  readonly titleEn: string;
  readonly moodKo: string;
  readonly moodEn: string;
}

const WALKTHROUGH_BASE = "/brand/google-vids-walkthroughs";
const LYRIA_BASE = "/audio/google-vids-lyria";

export const GOOGLE_VIDS_WALKTHROUGH_CLIPS: Readonly<
  Record<GoogleVidsWalkthroughId, GoogleVidsWalkthroughClip>
> = {
  "vids-quickstart-draw": {
    id: "vids-quickstart-draw",
    videoSrc: `${WALKTHROUGH_BASE}/vids-quickstart-draw.mp4`,
    posterSrc: `${WALKTHROUGH_BASE}/vids-quickstart-draw.webp`,
    captionsKoSrc: `${WALKTHROUGH_BASE}/vids-quickstart-draw.ko.vtt`,
    captionsEnSrc: `${WALKTHROUGH_BASE}/vids-quickstart-draw.en.vtt`,
    durationSec: 9.5,
    width: 960,
    height: 540,
    titleKo: "바로 컷 선화 시작",
    titleEn: "Start sketching right away",
    summaryKo: "화면을 열자마자 컷 선화와 말풍선 작업을 시작하는 첫 흐름을 10초로 보여줍니다.",
    summaryEn: "Open a canvas and begin sketching panel frames and speech balloons immediately.",
    altKo: "아틀리에 캔버스에서 컷 선화와 말풍선을 바로 그리는 10초 미리보기 포스터",
    altEn: "Poster frame of opening the canvas and sketching panel frames and speech balloons",
  },
  "vids-workflow-5steps": {
    id: "vids-workflow-5steps",
    videoSrc: `${WALKTHROUGH_BASE}/vids-workflow-5steps.mp4`,
    posterSrc: `${WALKTHROUGH_BASE}/vids-workflow-5steps.webp`,
    captionsKoSrc: `${WALKTHROUGH_BASE}/vids-workflow-5steps.ko.vtt`,
    captionsEnSrc: `${WALKTHROUGH_BASE}/vids-workflow-5steps.en.vtt`,
    durationSec: 9.5,
    width: 960,
    height: 540,
    titleKo: "원고 완성 5단계 흐름",
    titleEn: "Five-step manuscript flow",
    summaryKo: "기획·콘티부터 그리기, 3D 인물, 식자·오디오, 출고 검수까지 5단계 순서를 10초로 정리합니다.",
    summaryEn: "Follow five clear stages from storyboarding and drawing to 3D poses, lettering, and publishing.",
    altKo: "기획 콘티에서 출고 검수까지 5단계 작업 흐름을 담은 10초 미리보기 포스터",
    altEn: "Poster frame showing five clear production stages from storyboard to publishing",
  },
  "vids-export-3choices": {
    id: "vids-export-3choices",
    videoSrc: `${WALKTHROUGH_BASE}/vids-export-3choices.mp4`,
    posterSrc: `${WALKTHROUGH_BASE}/vids-export-3choices.webp`,
    captionsKoSrc: `${WALKTHROUGH_BASE}/vids-export-3choices.ko.vtt`,
    captionsEnSrc: `${WALKTHROUGH_BASE}/vids-export-3choices.en.vtt`,
    durationSec: 9.5,
    width: 960,
    height: 540,
    titleKo: "출고 방식 3가지 고르기",
    titleEn: "Three export choices",
    summaryKo: "완성한 원고를 이미지 바로 저장, 웹툰 연재 분할, 인쇄·PDF 묶음 중 목적에 맞게 고르는 화면입니다.",
    summaryEn: "Export finished pages as quick PNG images, vertical webtoon slices, or print-ready PDF packs.",
    altKo: "이미지 저장, 웹툰 세로 분할, 인쇄 PDF 묶음 세 가지 출고 선택 미리보기 포스터",
    altEn: "Poster frame comparing PNG export, vertical webtoon slices, and print-ready PDF packs",
  },
  "vids-rights-safe-check": {
    id: "vids-rights-safe-check",
    videoSrc: `${WALKTHROUGH_BASE}/vids-rights-safe-check.mp4`,
    posterSrc: `${WALKTHROUGH_BASE}/vids-rights-safe-check.webp`,
    captionsKoSrc: `${WALKTHROUGH_BASE}/vids-rights-safe-check.ko.vtt`,
    captionsEnSrc: `${WALKTHROUGH_BASE}/vids-rights-safe-check.en.vtt`,
    durationSec: 9.5,
    width: 960,
    height: 540,
    titleKo: "출고 전 권리·출처 점검",
    titleEn: "Pre-release rights check",
    summaryKo: "외부 소재의 라이선스와 출처 표기를 출고 전에 한 번에 확인하고 안전하게 기록합니다.",
    summaryEn: "Verify third-party asset licenses and attribution records in one clear check before release.",
    altKo: "출고 전 외부 소재 라이선스와 출처 표기를 확인하는 점검 화면 포스터",
    altEn: "Poster frame showing third-party asset license and attribution verification before release",
  },
  "vids-3d-pose-to-ink": {
    id: "vids-3d-pose-to-ink",
    videoSrc: `${WALKTHROUGH_BASE}/vids-3d-pose-to-ink.mp4`,
    posterSrc: `${WALKTHROUGH_BASE}/vids-3d-pose-to-ink.webp`,
    captionsKoSrc: `${WALKTHROUGH_BASE}/vids-3d-pose-to-ink.ko.vtt`,
    captionsEnSrc: `${WALKTHROUGH_BASE}/vids-3d-pose-to-ink.en.vtt`,
    durationSec: 9.5,
    width: 960,
    height: 540,
    titleKo: "3D 포즈에서 2D 선화로",
    titleEn: "3D pose to 2D ink",
    summaryKo: "3D 인체 포즈와 조명 각도를 잡은 뒤 곧바로 2D 선화 가이드로 옮겨 그리는 과정을 보여줍니다.",
    summaryEn: "Adjust 3D mannequin pose and rim lighting, then trace crisp 2D ink lines directly over the reference.",
    altKo: "3D 인체 포즈와 조명 각도를 잡은 뒤 2D 선화로 옮겨 그리는 미리보기 포스터",
    altEn: "Poster frame of posing a 3D mannequin with rim lighting and tracing crisp 2D ink lines",
  },
  "vids-promo-trailer-cut": {
    id: "vids-promo-trailer-cut",
    videoSrc: `${WALKTHROUGH_BASE}/vids-promo-trailer-cut.mp4`,
    posterSrc: `${WALKTHROUGH_BASE}/vids-promo-trailer-cut.webp`,
    captionsKoSrc: `${WALKTHROUGH_BASE}/vids-promo-trailer-cut.ko.vtt`,
    captionsEnSrc: `${WALKTHROUGH_BASE}/vids-promo-trailer-cut.en.vtt`,
    durationSec: 9.5,
    width: 960,
    height: 540,
    titleKo: "Google Vids 예고편 컷 연동",
    titleEn: "Google Vids trailer cut pairing",
    summaryKo: "Google Vids에서 내려받은 MP4 클립을 홍보실로 가져와 자막과 콘티 컷에 바로 연결합니다.",
    summaryEn: "Import an exported Google Vids MP4 clip into Promo Studio to pair captions and capture storyboard frames.",
    altKo: "Google Vids MP4 클립을 홍보실로 가져와 자막과 콘티 컷에 연결하는 미리보기 포스터",
    altEn: "Poster frame of importing a Google Vids MP4 clip into Promo Studio to pair captions and storyboard cuts",
  },
};

export const GOOGLE_VIDS_LYRIA_TRACKS: Readonly<
  Record<GoogleVidsLyriaTrackId, GoogleVidsLyriaTrack>
> = {
  "lyria-morning-ink-sketch": {
    id: "lyria-morning-ink-sketch",
    audioSrc: `${LYRIA_BASE}/lyria-morning-ink-sketch.mp3`,
    durationSec: 30.7,
    titleKo: "아침 펜선 스케치",
    titleEn: "Morning ink sketch",
    moodKo: "잔잔한 어쿠스틱 피아노 · 선화 집중",
    moodEn: "Gentle acoustic piano for line art focus",
  },
  "lyria-celadon-3d-atelier": {
    id: "lyria-celadon-3d-atelier",
    audioSrc: `${LYRIA_BASE}/lyria-celadon-3d-atelier.mp3`,
    durationSec: 30.7,
    titleKo: "청자빛 3D 작업실",
    titleEn: "Celadon 3D atelier",
    moodKo: "차분한 실내 현악 · 구도와 조명 정리",
    moodEn: "Calm chamber strings for staging and lighting",
  },
  "lyria-manuscript-proof-calm": {
    id: "lyria-manuscript-proof-calm",
    audioSrc: `${LYRIA_BASE}/lyria-manuscript-proof-calm.mp3`,
    durationSec: 30.7,
    titleKo: "원고 교정과 차분한 숨",
    titleEn: "Calm manuscript proof",
    moodKo: "낮은 톤 앰비언트 · 식자와 출고 점검",
    moodEn: "Soft low-tone ambient for lettering and proofing",
  },
  "lyria-trailer-opening-pulse": {
    id: "lyria-trailer-opening-pulse",
    audioSrc: `${LYRIA_BASE}/lyria-trailer-opening-pulse.mp3`,
    durationSec: 30.7,
    titleKo: "예고편 오프닝 리듬",
    titleEn: "Trailer opening pulse",
    moodKo: "경쾌한 퍼커션 펄스 · 예고편 컷 편집",
    moodEn: "Crisp percussive pulse for trailer cut timing",
  },
};
