/**
 * 공개 홈(/) 10초 인터랙티브 증명 3종 · 정직한 3행 비교 · 보조 기기 스트립의
 * 순수 데이터와 결정론적 3D 투시 SVG 수학.
 * - 외부 3D 엔진 없이 핀홀 투시 계산으로 즉시 렌더링한다.
 * - 로컬 스케치 유지는 home-demo-persistence.ts(IndexedDB 전용)로 분리한다.
 */

export {
  clearHomeDemoStrokes,
  createSampleDemoStroke,
  HOME_DEMO_DB_NAME,
  HOME_DEMO_RECORD_KEY,
  HOME_DEMO_STORE_NAME,
  isValidSketchStroke,
  loadHomeDemoStrokes,
  MAX_DEMO_STROKES,
  MAX_POINTS_PER_STROKE,
  probeHomeDemoPersistence,
  saveHomeDemoStrokes,
  type HomeDemoPersistenceProbeResult,
  type SketchPoint,
  type SketchStroke,
} from "./home-demo-persistence";

export interface BilingualCopy {
  readonly ko: string;
  readonly en: string;
}

export type HonestContrastKind = "competitor-lead" | "toonstudio-advantage";

export interface HonestContrastRow {
  readonly id: "honest-limit" | "workflow-consolidation" | "local-first-and-rights";
  readonly kind: HonestContrastKind;
  readonly badge: BilingualCopy;
  readonly title: BilingualCopy;
  readonly detail: BilingualCopy;
  readonly note: BilingualCopy;
}

export interface CompanionHardwareItem {
  readonly id: "phone-qr" | "foot-pedal" | "gamepad-midi" | "eink-board";
  readonly title: BilingualCopy;
  readonly detail: BilingualCopy;
}

export interface CreatorEngineBenefitCard {
  readonly id: "home-gpu-farm" | "offline-instant-save" | "manuscript-sovereignty";
  readonly badge: BilingualCopy;
  readonly title: BilingualCopy;
  readonly detail: BilingualCopy;
  readonly highlight: BilingualCopy;
}

export interface CreatorEngineQuickLink {
  readonly id: "infrastructure" | "devices" | "guides";
  readonly href:
    | typeof INFRASTRUCTURE_ARCHITECTURE_ROUTE
    | typeof COMPANION_DEVICES_ROUTE
    | typeof COMPANION_DEVICES_MANUAL_ROUTE;
  readonly label: BilingualCopy;
  readonly primary?: boolean;
}

/** 실제 등록된 공개·스튜디오 경로 정본(marketing-destinations.test 검증 대상). */
export const HONEST_COMPARE_ROUTE = "/about/compare" as const;
export const TRY_STUDIO_ROUTE = "/studio" as const;
export const COMPANION_DEVICES_ROUTE = "/devices" as const;
export const INFRASTRUCTURE_ARCHITECTURE_ROUTE = "/about/technology/infrastructure" as const;
export const ENGINEERING_GUIDES_ROUTE = "/about/technology/guides" as const;
export const COMPANION_DEVICES_MANUAL_ROUTE = "/about/technology/guides#companion-devices" as const;

/** 타사가 앞서는 지점을 먼저 인정한 뒤 왕복 제거와 기기 우선 저장의 이점을 나란히 밝힌다. */
export const HONEST_CONTRAST_ROWS: readonly HonestContrastRow[] = [
  {
    id: "honest-limit",
    kind: "competitor-lead",
    badge: { ko: "전용 앱이 앞서는 점 먼저 인정", en: "Where dedicated tools still lead" },
    title: { ko: "브러시 생태계와 세부 필압 커스터마이징 깊이", en: "Mature brush libraries and fine nib tuning" },
    detail: {
      ko: "방대한 사용자 브러시 생태계와 세밀한 펜촉 커스터마이징 깊이는 오래된 전용 드로잉 앱이 여전히 앞섭니다.",
      en: "Long-established dedicated drawing apps still lead in vast community brush ecosystems and fine nib customization.",
    },
    note: {
      ko: "PSD 가져오기·내보내기 호환으로 익숙한 드로잉 도구와 함께 쓸 수 있으며, 제품별 비교는 비교표(/about/compare)에서 출처와 함께 확인합니다.",
      en: "Coexists with your current drawing tools via PSD import and export; see attributed tool-by-tool comparisons on /about/compare.",
    },
  },
  {
    id: "workflow-consolidation",
    kind: "toonstudio-advantage",
    badge: { ko: "왕복 제거", en: "Fewer app handoffs" },
    title: { ko: "여러 앱 왕복을 브라우저 탭 하나로 정리", en: "Consolidate disconnected apps into one browser tab" },
    detail: {
      ko: "드로잉 앱·3D 툴·문서 앱·메신저를 오가며 파일을 저장하고 넘기던 콘티, 3D 배경 구도, 작화, 식자, 팀 피드백을 브라우저 탭 하나에 묶었습니다.",
      en: "Storyboard, 3D scene framing, drawing, lettering, and team feedback stay inside one browser tab instead of bouncing files across drawing apps, 3D tools, docs, and messengers.",
    },
    note: {
      ko: "한 화가 완성될 때까지 창을 갈아타고 다시 내보내는 시간을 줄입니다.",
      en: "Cuts repeated export-and-reimport loops from rough storyboard to final cut.",
    },
  },
  {
    id: "local-first-and-rights",
    kind: "toonstudio-advantage",
    badge: { ko: "기기 우선 저장 · 권리 안심", en: "Browser-first & license-safe" },
    title: { ko: "설치 없이 시작하고, 끊겨도 이 브라우저에 우선 보관", en: "Zero install, kept in this browser first even offline" },
    detail: {
      ko: "프로그램 설치 없이 바로 작업을 시작하고, 인터넷이 끊겨도 원고는 이 브라우저에 남습니다(시크릿 창·사이트 데이터 삭제 시 지워짐). 출고 전에는 등록 소재의 라이선스를 자동 점검합니다.",
      en: "Start immediately with no desktop install. Even if the network drops, pages stay in this browser across reloads (cleared in private windows or when site data is cleared), and asset licenses are checked before export.",
    },
    note: {
      ko: "작업 중단 걱정과 연재 출고 전 권리 누락 불안을 함께 덜어 줍니다.",
      en: "Reduces both lost-work risk and last-minute asset licensing surprises.",
    },
  },
];

/** 서랍 속 스마트폰이나 기존 입력 장비를 작업실 보조 도구로 연결하는 안내 목록. */
export const COMPANION_HARDWARE_ITEMS: readonly CompanionHardwareItem[] = [
  {
    id: "phone-qr",
    title: { ko: "구형 폰 QR 팔레트", en: "Old phone QR palette" },
    detail: { ko: "남는 스마트폰을 보조 색상환·단축키 패드로 연결", en: "Pair a spare phone as a touch palette & shortcut deck" },
  },
  {
    id: "foot-pedal",
    title: { ko: "3스위치 풋 페달", en: "3-switch foot pedal" },
    detail: { ko: "실행 취소·브러시 전환·화면 이동을 발로 조작", en: "Trigger undo, brush switch, and pan hands-free" },
  },
  {
    id: "gamepad-midi",
    title: { ko: "게임패드 · MIDI 다이얼", en: "Gamepad & MIDI dials" },
    detail: { ko: "한 손 게임패드와 MIDI 노브로 캔버스 회전과 브러시 크기 조절", en: "Rotate canvas and dial brush size with a one-hand gamepad or MIDI knob" },
  },
  {
    id: "eink-board",
    title: { ko: "전자잉크 보조 보드", en: "E-ink reference board" },
    detail: { ko: "콘티와 대본을 눈이 편한 보조 화면에 고정", en: "Keep scripts and storyboards on an eye-friendly screen" },
  },
];

/** 작가가 작업실에서 체감하는 3대 핵심 창작 엔진 혜택 카드. */
export const CREATOR_ENGINE_BENEFIT_CARDS: readonly CreatorEngineBenefitCard[] = [
  {
    id: "home-gpu-farm",
    badge: { ko: "원격 4K 렌더링", en: "Remote 4K rendering" },
    title: { ko: "내 집 PC를 나만의 4K 원격 렌더 팜으로", en: "Turn your home PC into a private 4K render farm" },
    detail: {
      ko: "외출 중 태블릿·노트북에서도 집 데스크톱 GPU로 3D·4K 컷을 암호화 연결로 렌더링하며, 직결 P2P 연결 시 중앙 서버를 거치지 않고 릴레이 사용 시에도 종단간 암호화를 유지합니다.",
      en: "Render 3D scenes and 4K panels on your home desktop GPU from a tablet or laptop—direct P2P bypasses central servers, and relay fallback stays end-to-end encrypted.",
    },
    highlight: {
      ko: "집 PC가 꺼져 있거나 응답이 지연되면 작업 중인 기기의 로컬 GPU로 자동 전환됩니다.",
      en: "If your home PC is offline or unreachable, rendering automatically switches to your current device GPU.",
    },
  },
  {
    id: "offline-instant-save",
    badge: { ko: "로컬 우선 저장", en: "Local-first saving" },
    title: { ko: "인터넷이 끊겨도 브라우저 로컬 우선 저장·복구", en: "Browser-first local save and recovery even offline" },
    detail: {
      ko: "네트워크 응답을 기다리지 않는 브라우저 로컬 저장을 우선해 대용량 원고도 안정적으로 편집하고, 재연결 시 팀원과 변경분을 동기화합니다.",
      en: "Edit large manuscripts reliably with browser-first local saving without waiting on network round-trips, then sync changes with your team once you reconnect.",
    },
    highlight: {
      ko: "이동 중이나 Wi-Fi가 불안정한 환경에서도 로컬 저장본을 유지한 채 작업을 이어갈 수 있습니다.",
      en: "Keep your local save intact and continue working even on unstable mobile or cafe Wi-Fi.",
    },
  },
  {
    id: "manuscript-sovereignty",
    badge: { ko: "원고 주권 · 저작권 보호", en: "Manuscript sovereignty" },
    title: { ko: "창작자 원고 주권 · 온디바이스 저작권 증명", en: "Creator manuscript sovereignty & on-device provenance" },
    detail: {
      ko: "미공개 원고는 기본 비학습 경로로 분리해 보관하고, 내 기기에서 직접 C2PA 원본 서명을 생성합니다.",
      en: "Keep unreleased manuscripts separated on default non-training paths and sign C2PA origin credentials directly on your own device.",
    },
    highlight: {
      ko: "출고 전 등록 소재의 라이선스와 창작자 서명 이력을 함께 점검할 수 있습니다.",
      en: "Review registered asset licenses and creator signing history together before release.",
    },
  },
];

/** 홈 창작 엔진 혜택 카드 하단 1클릭 기술·기기 진입 링크. */
export const CREATOR_ENGINE_QUICK_LINKS: readonly CreatorEngineQuickLink[] = [
  {
    id: "infrastructure",
    href: INFRASTRUCTURE_ARCHITECTURE_ROUTE,
    label: { ko: "분산 아키텍처·인프라 구성도 보기", en: "View distributed architecture & infrastructure map" },
    primary: true,
  },
  {
    id: "devices",
    href: COMPANION_DEVICES_ROUTE,
    label: { ko: "멀티기기 연결 허브", en: "Multi-device connection hub" },
  },
  {
    id: "guides",
    href: COMPANION_DEVICES_MANUAL_ROUTE,
    label: { ko: "보조 디바이스 기술 매뉴얼", en: "Companion device technical manual" },
  },
];

/* -------------------------------------------------------------------------- */
/* Demo 1: 결정론적 3D 구도 -> 웹툰 컷 선화/톤 SVG 투시 수학                   */
/* -------------------------------------------------------------------------- */

export type ScenePresetId = "classroom" | "rooftop" | "cafe";

interface Vec3 {
  readonly x: number;
  readonly y: number;
  readonly z: number;
}

interface SceneSegment3D {
  readonly id: string;
  readonly a: Vec3;
  readonly b: Vec3;
  readonly kind: "structure" | "detail";
}

interface SceneQuad3D {
  readonly id: string;
  readonly corners: readonly [Vec3, Vec3, Vec3, Vec3];
  readonly shade: "light" | "mid" | "shadow";
}

export interface ScenePreset {
  readonly id: ScenePresetId;
  readonly label: BilingualCopy;
  readonly caption: BilingualCopy;
  readonly defaultYaw: number;
  readonly defaultPitch: number;
  readonly segments: readonly SceneSegment3D[];
  readonly quads: readonly SceneQuad3D[];
}

export interface ProjectedLine {
  readonly id: string;
  readonly x1: number;
  readonly y1: number;
  readonly x2: number;
  readonly y2: number;
  readonly kind: "structure" | "detail";
}

export interface ProjectedPolygon {
  readonly id: string;
  readonly points: string;
  readonly shade: "light" | "mid" | "shadow";
}

export interface ProjectedSceneGeometry {
  readonly width: number;
  readonly height: number;
  readonly horizonY: number;
  readonly vanishingX: number;
  readonly segments: readonly ProjectedLine[];
  readonly polygons: readonly ProjectedPolygon[];
}

export const SCENE_VIEWBOX_WIDTH = 320;
export const SCENE_VIEWBOX_HEIGHT = 196;
export const SCENE_FOCAL_LENGTH = 248;
export const YAW_MIN = -45;
export const YAW_MAX = 45;
export const PITCH_MIN = -20;
export const PITCH_MAX = 25;

const v = (x: number, y: number, z: number): Vec3 => ({ x, y, z });
const seg = (id: string, a: Vec3, b: Vec3, kind: "structure" | "detail" = "structure"): SceneSegment3D => ({ id, a, b, kind });

function boxSegments(
  prefix: string,
  x0: number,
  x1: number,
  y0: number,
  y1: number,
  z0: number,
  z1: number,
  kind: "structure" | "detail" = "structure",
): readonly SceneSegment3D[] {
  const c000 = v(x0, y0, z0), c100 = v(x1, y0, z0), c110 = v(x1, y1, z0), c010 = v(x0, y1, z0);
  const c001 = v(x0, y0, z1), c101 = v(x1, y0, z1), c111 = v(x1, y1, z1), c011 = v(x0, y1, z1);
  return [
    seg(`${prefix}-f0`, c000, c100, kind), seg(`${prefix}-f1`, c100, c110, kind),
    seg(`${prefix}-f2`, c110, c010, kind), seg(`${prefix}-f3`, c010, c000, kind),
    seg(`${prefix}-b0`, c001, c101, kind), seg(`${prefix}-b1`, c101, c111, kind),
    seg(`${prefix}-b2`, c111, c011, kind), seg(`${prefix}-b3`, c011, c001, kind),
    seg(`${prefix}-s0`, c000, c001, kind), seg(`${prefix}-s1`, c100, c101, kind),
    seg(`${prefix}-s2`, c110, c111, kind), seg(`${prefix}-s3`, c010, c011, kind),
  ];
}

export const SCENE_PRESETS: readonly ScenePreset[] = [
  {
    id: "classroom",
    label: { ko: "교실 복도", en: "School hallway" },
    caption: { ko: "창가 채광과 사물함 소실점", en: "Window light & locker perspective" },
    defaultYaw: -14,
    defaultPitch: 4,
    segments: [
      seg("cl-fl", v(-2.0, -1.1, 1.6), v(-2.0, -1.1, 8.4)),
      seg("cl-fr", v(2.0, -1.1, 1.6), v(2.0, -1.1, 8.4)),
      seg("cl-tl", v(-2.0, 1.5, 1.6), v(-2.0, 1.5, 8.4)),
      seg("cl-tr", v(2.0, 1.5, 1.6), v(2.0, 1.5, 8.4)),
      seg("cl-end-b", v(-2.0, -1.1, 8.4), v(2.0, -1.1, 8.4)),
      seg("cl-end-t", v(-2.0, 1.5, 8.4), v(2.0, 1.5, 8.4)),
      seg("cl-end-l", v(-2.0, -1.1, 8.4), v(-2.0, 1.5, 8.4)),
      seg("cl-end-r", v(2.0, -1.1, 8.4), v(2.0, 1.5, 8.4)),
      seg("cl-win-b", v(-2.0, 0.0, 2.1), v(-2.0, 0.0, 7.5)),
      seg("cl-win-t", v(-2.0, 1.2, 2.1), v(-2.0, 1.2, 7.5)),
      seg("cl-win-p1", v(-2.0, 0.0, 3.4), v(-2.0, 1.2, 3.4), "detail"),
      seg("cl-win-p2", v(-2.0, 0.0, 5.0), v(-2.0, 1.2, 5.0), "detail"),
      seg("cl-win-p3", v(-2.0, 0.0, 6.6), v(-2.0, 1.2, 6.6), "detail"),
      seg("cl-tile-1", v(-2.0, -1.1, 3.2), v(2.0, -1.1, 3.2), "detail"),
      seg("cl-tile-2", v(-2.0, -1.1, 5.0), v(2.0, -1.1, 5.0), "detail"),
      seg("cl-tile-3", v(-2.0, -1.1, 6.8), v(2.0, -1.1, 6.8), "detail"),
      ...boxSegments("cl-locker", 1.35, 2.0, -1.1, 0.55, 2.7, 6.2),
    ],
    quads: [
      { id: "cl-sun-patch", corners: [v(-1.9, -1.1, 2.4), v(0.35, -1.1, 2.8), v(0.35, -1.1, 6.2), v(-1.9, -1.1, 5.8)], shade: "light" },
      { id: "cl-right-wall", corners: [v(2.0, -1.1, 1.8), v(2.0, -1.1, 8.4), v(2.0, 1.5, 8.4), v(2.0, 1.5, 1.8)], shade: "shadow" },
    ],
  },
  {
    id: "rooftop",
    label: { ko: "도심 옥상", en: "City rooftop" },
    caption: { ko: "철망 난간과 원경 빌딩 스카이라인", en: "Fence rail & skyline backdrop" },
    defaultYaw: 18,
    defaultPitch: 8,
    segments: [
      seg("rt-floor-l", v(-2.6, -1.15, 1.8), v(-2.6, -1.15, 6.4)),
      seg("rt-floor-r", v(2.6, -1.15, 1.8), v(2.6, -1.15, 6.4)),
      seg("rt-rail-b", v(-2.6, -0.65, 5.4), v(2.6, -0.65, 5.4)),
      seg("rt-rail-t", v(-2.6, 0.35, 5.4), v(2.6, 0.35, 5.4)),
      seg("rt-post-1", v(-2.2, -1.15, 5.4), v(-2.2, 0.35, 5.4), "detail"),
      seg("rt-post-2", v(-0.75, -1.15, 5.4), v(-0.75, 0.35, 5.4), "detail"),
      seg("rt-post-3", v(0.75, -1.15, 5.4), v(0.75, 0.35, 5.4), "detail"),
      seg("rt-post-4", v(2.2, -1.15, 5.4), v(2.2, 0.35, 5.4), "detail"),
      ...boxSegments("rt-bldg-1", -2.5, -1.1, -0.6, 1.85, 7.8, 9.4),
      ...boxSegments("rt-bldg-2", -0.5, 0.9, -0.6, 2.35, 8.6, 10.2),
      ...boxSegments("rt-bldg-3", 1.35, 2.75, -0.6, 1.55, 7.6, 9.1, "detail"),
      ...boxSegments("rt-unit", -2.35, -1.25, -1.15, -0.2, 2.7, 4.1, "detail"),
    ],
    quads: [
      { id: "rt-sky-tower", corners: [v(-0.5, -0.6, 8.6), v(0.9, -0.6, 8.6), v(0.9, 2.35, 8.6), v(-0.5, 2.35, 8.6)], shade: "mid" },
      { id: "rt-floor-shadow", corners: [v(-2.6, -1.15, 2.2), v(2.6, -1.15, 2.2), v(2.6, -1.15, 5.4), v(-2.6, -1.15, 5.4)], shade: "light" },
    ],
  },
  {
    id: "cafe",
    label: { ko: "카페 창가", en: "Corner cafe" },
    caption: { ko: "2인 테이블과 통유리 바깥 거리", en: "Two-seat table & street window" },
    defaultYaw: -8,
    defaultPitch: -6,
    segments: [
      seg("cf-win-l", v(-2.2, -1.0, 5.6), v(-2.2, 1.6, 5.6)),
      seg("cf-win-m", v(0.2, -1.0, 5.6), v(0.2, 1.6, 5.6), "detail"),
      seg("cf-win-r", v(2.2, -1.0, 5.6), v(2.2, 1.6, 5.6)),
      seg("cf-sill", v(-2.2, -0.35, 5.6), v(2.2, -0.35, 5.6)),
      seg("cf-top", v(-2.2, 1.6, 5.6), v(2.2, 1.6, 5.6)),
      ...boxSegments("cf-table", -0.85, 0.85, -0.45, -0.32, 3.0, 4.3),
      seg("cf-leg-1", v(-0.65, -1.15, 3.2), v(-0.65, -0.45, 3.2), "detail"),
      seg("cf-leg-2", v(0.65, -1.15, 3.2), v(0.65, -0.45, 3.2), "detail"),
      seg("cf-leg-3", v(-0.65, -1.15, 4.1), v(-0.65, -0.45, 4.1), "detail"),
      seg("cf-leg-4", v(0.65, -1.15, 4.1), v(0.65, -0.45, 4.1), "detail"),
      ...boxSegments("cf-chair-l", -1.55, -0.95, -1.15, -0.58, 3.25, 4.05, "detail"),
      ...boxSegments("cf-chair-r", 0.95, 1.55, -1.15, -0.58, 3.25, 4.05, "detail"),
      ...boxSegments("cf-counter", 1.35, 2.35, -1.15, -0.05, 1.9, 4.8),
    ],
    quads: [
      { id: "cf-table-top", corners: [v(-0.85, -0.32, 3.0), v(0.85, -0.32, 3.0), v(0.85, -0.32, 4.3), v(-0.85, -0.32, 4.3)], shade: "light" },
      { id: "cf-counter-side", corners: [v(1.35, -1.15, 1.9), v(1.35, -1.15, 4.8), v(1.35, -0.05, 4.8), v(1.35, -0.05, 1.9)], shade: "shadow" },
    ],
  },
];

export function clampCameraAngle(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.max(min, Math.min(max, Math.round(value)));
}

export function getScenePreset(id: ScenePresetId): ScenePreset {
  return SCENE_PRESETS.find((preset) => preset.id === id) ?? SCENE_PRESETS[0];
}

function projectPoint3D(
  point: Vec3,
  yawRad: number,
  pitchRad: number,
  width: number,
  height: number,
): { readonly x: number; readonly y: number; readonly z: number } | null {
  const pivotZ = 4.6;
  const rx = point.x;
  const ry = point.y;
  const rz = point.z - pivotZ;

  const cosY = Math.cos(yawRad);
  const sinY = Math.sin(yawRad);
  const x1 = rx * cosY + rz * sinY;
  const z1 = -rx * sinY + rz * cosY;

  const cosP = Math.cos(pitchRad);
  const sinP = Math.sin(pitchRad);
  const y2 = ry * cosP - z1 * sinP;
  const z2 = ry * sinP + z1 * cosP + pivotZ;

  if (z2 <= 0.55) return null;
  return {
    x: Number((width / 2 + (x1 / z2) * SCENE_FOCAL_LENGTH).toFixed(1)),
    y: Number((height / 2 - (y2 / z2) * SCENE_FOCAL_LENGTH).toFixed(1)),
    z: z2,
  };
}

/** 3D 프리셋과 카메라 각도(yaw·pitch)를 결정론적 2D SVG 선분·톤 면으로 투영한다. */
export function projectSceneWireframe(
  presetId: ScenePresetId,
  yawDeg: number,
  pitchDeg: number,
): ProjectedSceneGeometry {
  const preset = getScenePreset(presetId);
  const clampedYaw = clampCameraAngle(yawDeg, YAW_MIN, YAW_MAX);
  const clampedPitch = clampCameraAngle(pitchDeg, PITCH_MIN, PITCH_MAX);
  const yawRad = (clampedYaw * Math.PI) / 180;
  const pitchRad = (clampedPitch * Math.PI) / 180;

  const segments: ProjectedLine[] = [];
  for (const segment of preset.segments) {
    const start = projectPoint3D(segment.a, yawRad, pitchRad, SCENE_VIEWBOX_WIDTH, SCENE_VIEWBOX_HEIGHT);
    const end = projectPoint3D(segment.b, yawRad, pitchRad, SCENE_VIEWBOX_WIDTH, SCENE_VIEWBOX_HEIGHT);
    if (!start || !end) continue;
    segments.push({ id: segment.id, x1: start.x, y1: start.y, x2: end.x, y2: end.y, kind: segment.kind });
  }

  const polygons: ProjectedPolygon[] = [];
  for (const quad of preset.quads) {
    const projected = quad.corners.map((corner) =>
      projectPoint3D(corner, yawRad, pitchRad, SCENE_VIEWBOX_WIDTH, SCENE_VIEWBOX_HEIGHT),
    );
    if (projected.some((point) => point === null)) continue;
    const points = projected.map((point) => `${point?.x ?? 0},${point?.y ?? 0}`).join(" ");
    polygons.push({ id: quad.id, points, shade: quad.shade });
  }

  // projectPoint3D와 동일한 focal(SCENE_FOCAL_LENGTH)로 실제 깊이선 수렴 소실점과 지평선을 계산한다.
  const horizonY = Number(
    Math.max(
      24,
      Math.min(SCENE_VIEWBOX_HEIGHT - 24, SCENE_VIEWBOX_HEIGHT / 2 + Math.tan(pitchRad) * SCENE_FOCAL_LENGTH),
    ).toFixed(1),
  );
  const vanishingX = Number(
    Math.max(
      28,
      Math.min(
        SCENE_VIEWBOX_WIDTH - 28,
        SCENE_VIEWBOX_WIDTH / 2 + (Math.tan(yawRad) / Math.cos(pitchRad)) * SCENE_FOCAL_LENGTH,
      ),
    ).toFixed(1),
  );

  return { width: SCENE_VIEWBOX_WIDTH, height: SCENE_VIEWBOX_HEIGHT, horizonY, vanishingX, segments, polygons };
}

/* -------------------------------------------------------------------------- */
/* Demo 3: 대사 -> 말풍선 + 꼬리 4방향 + PD 레드라인 핀                        */
/* -------------------------------------------------------------------------- */

export type BalloonTailDirection = "bottom-left" | "bottom-right" | "top-left" | "top-right";

export interface BalloonTailOption {
  readonly id: BalloonTailDirection;
  readonly label: BilingualCopy;
}

export const BALLOON_TAIL_OPTIONS: readonly BalloonTailOption[] = [
  { id: "bottom-left", label: { ko: "왼쪽 아래", en: "Bottom left" } },
  { id: "bottom-right", label: { ko: "오른쪽 아래", en: "Bottom right" } },
  { id: "top-left", label: { ko: "왼쪽 위", en: "Top left" } },
  { id: "top-right", label: { ko: "오른쪽 위", en: "Top right" } },
];

export interface DialoguePreset {
  readonly id: string;
  readonly label: BilingualCopy;
  readonly text: BilingualCopy;
}

export const DIALOGUE_PRESETS: readonly DialoguePreset[] = [
  {
    id: "waiting",
    label: { ko: "재회 장면", en: "Reunion beat" },
    text: { ko: "그 문 뒤에서 계속 기다리고 있었구나.", en: "You were waiting behind that door all along." },
  },
  {
    id: "deadline",
    label: { ko: "마감 결심", en: "Deadline push" },
    text: { ko: "오늘 밤 마감 전엔 꼭 한 화를 끝낸다!", en: "We are finishing this episode before midnight!" },
  },
  {
    id: "suspense",
    label: { ko: "긴장 전환", en: "Suspense turn" },
    text: { ko: "잠깐, 방금 복도에서 그 소리 들었어?", en: "Wait — did you just hear that in the hall?" },
  },
];

export const PD_REDLINE_NOTE = {
  author: { ko: "담당 PD 레드라인", en: "Editor redline" },
  message: {
    ko: "3컷 대사 1줄 줄이면 모바일 호흡이 더 살아나요",
    en: "Trim one line in panel 3 so mobile scroll pacing breathes better",
  },
} as const;

export interface BalloonMetrics {
  readonly displayText: string;
  readonly charCount: number;
  readonly estimatedLines: number;
  readonly compactForMobile: boolean;
}

/** 말풍선 대사 길이와 예상 줄 수를 결정론적으로 계산한다. */
export function evaluateBalloonMetrics(rawText: string, fallbackText: string): BalloonMetrics {
  const normalized = rawText.trim().replace(/\s+/gu, " ");
  const displayText = normalized.length > 0 ? normalized : fallbackText;
  const charCount = [...displayText].length;
  const estimatedLines = Math.max(1, Math.ceil(charCount / 14));
  return { displayText, charCount, estimatedLines, compactForMobile: estimatedLines <= 3 };
}
