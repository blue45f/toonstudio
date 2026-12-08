import { INTERACTION_REVIEWED_AT, t } from "./engineering-atlas-interaction-kit";

import type { EngineeringAtlasEntry } from "./engineering-atlas-types";

/** interaction · 포인터 3D 틸트 및 스페큘러 광택(usePointerTilt) 카드. */

const SHARED_HOOK = "apps/web/src/shared/hooks/use-pointer-tilt.ts";

export const POINTER_TILT_SPECULAR_SHEEN: EngineeringAtlasEntry = {
  id: "pointer-tilt-specular-sheen",
  category: "interaction",
  name: "Pointer Tilt & Specular Sheen",
  title: t("React 리렌더 없이 포인터 3D 틸트·스페큘러 광택·시차 구동하기", "Driving 3D tilt, specular sheen & parallax without React re-renders"),
  status: "live",
  tagline: t(
    "포인터 위치를 rAF 1회 쓰로틀로 3D 기울기·광택·시차 CSS 변수에 직접 반영해 React 리렌더를 피합니다.",
    "Writes pointer coordinates once per rAF into 3D tilt, sheen and parallax CSS variables to skip React re-renders.",
  ),
  background: [
    t(
      "작품 표지나 인터랙티브 무대 위에서 마우스 포인터를 움직일 때 미세하게 기울어지는 원근감과 반사 광택은, React 상태를 매 프레임 바꾸면 컴포넌트 트리 전체가 다시 그려져 입력 지연이 생깁니다.",
      "Updating React state on every pointer move for subtle perspective tilt and specular sheen would force full component re-renders and drop frames on hover.",
    ),
    t(
      "usePointerTilt 훅은 경계 사각형(rect)을 진입 시 한 번만 캐시하고, requestAnimationFrame당 최대 한 번 --tilt-rx, --tilt-ry, --sheen-x, --sheen-y, --stage-px, --stage-py CSS 변수만 직접 씁니다.",
      "usePointerTilt caches the bounding rect on pointerenter and updates --tilt-rx, --tilt-ry, --sheen-x, --sheen-y, --stage-px and --stage-py directly once per rAF.",
    ),
    t(
      "모션 줄이기 설정(prefers-reduced-motion), 강제 색상 모드, 고대비 테마(contrast), 터치 전용 환경에서는 호버 추적을 건너뛰며, pointerleave나 cancel 시 즉시 원점으로 초기화합니다.",
      "Hover tracking automatically turns off under prefers-reduced-motion, forced-colors, high-contrast theme or touch-only pointers, and resets cleanly on leave or cancel.",
    ),
  ],
  keyPoints: [
    t("프레임당 1회 rAF 쓰로틀과 CSS 변수 직접 갱신으로 리렌더 차단", "Once-per-rAF CSS variable writes eliminate React hover re-renders"),
    t("고대비·reduced-motion·강제색상 환경 자동 감지 및 원점 복귀", "Auto-disables in contrast, reduced-motion & forced-colors modes"),
    t("홈 히어로 · 시작 허브 · 표지 카드 전반에서 단일 훅 재사용", "Shared hook across Home hero, CreateStart & CoverCard surfaces"),
  ],
  diagram: {
    id: "pointer-tilt-sheen-diagram",
    kind: "graph",
    title: t("usePointerTilt 1프레임 갱신 흐름", "Per-frame CSS variable pipeline in usePointerTilt"),
    caption: t(
      "환경 제약을 먼저 거른 뒤 rAF 1회 쓰로틀로 CSS 사용자 지정 속성만 갱신하고, 이탈 시 0deg·50%로 초기화합니다.",
      "Environment guards gate tracking; valid moves coalesce into one rAF CSS variable write and reset on exit.",
    ),
    alt: t(
      "pointerenter에서 호버 지원과 모션 허용을 확인해 사각형 크기를 캐시합니다. pointermove가 들어오면 requestAnimationFrame으로 묶어 기울기 각도와 광택 백분율 CSS 변수를 갱신하고, pointerleave나 cancel이면 원점으로 초기화합니다.",
      "pointerenter checks hover and motion settings to cache the rect, pointermove coalesces via requestAnimationFrame to update tilt and sheen CSS variables, and leave or cancel resets them.",
    ),
    nodes: [
      { id: "enter", label: t("pointerenter", "pointerenter"), sub: t("모션·호버 가드 통과 시 rect 캐시", "Cache rect if hover allowed"), tone: "local", shape: "pill", at: [0, 1] },
      { id: "guard", label: t("모션 허용?", "Can tilt?"), sub: t("고대비·터치 제외", "Skip touch"), tone: "warn", shape: "diamond", at: [1, 1] },
      { id: "raf", label: t("rAF 1회 병합", "Coalesced rAF"), sub: t("프레임당 최대 1회 계산", "At most 1 write/frame"), tone: "local", at: [2, 1] },
      { id: "cssvars", label: t("CSS 변수 쓰기", "Write CSS vars"), sub: t("--tilt-rx/ry · --sheen-x/y", "--tilt-rx/ry, --sheen-x/y"), tone: "good", at: [3, 1] },
      { id: "reset", label: t("이탈 시 초기화", "Reset on exit"), sub: t("0deg · 50% · 0 복원", "0deg, 50%, 0"), tone: "neutral", at: [2, 2] },
    ],
    edges: [
      { from: "enter", to: "guard" },
      { from: "guard", to: "raf", label: t("허용", "allowed") },
      { from: "raf", to: "cssvars" },
      { from: "enter", to: "reset", style: "dashed", label: t("leave/cancel", "leave/cancel") },
    ],
  },
  usage: [
    {
      feature: t("3D 틸트·스페큘러 광택 공통 훅", "Shared 3D tilt & specular sheen hook"),
      role: t("원근 거리(--stage-perspective), 틸트 각도(--tilt-rx/ry), 광택 좌표(--sheen-x/y) 및 시차(--stage-px/py)를 DOM 스타일에 직접 기록합니다.", "Writes perspective, tilt angles, specular highlight ratios and parallax offsets straight to DOM styles."),
      paths: [SHARED_HOOK, "apps/web/src/app/styles/atelier-depth-stages.css"],
    },
    {
      feature: t("홈 씬 히어로 · 시작 카드 적용처", "Home scene reel & CreateStart surfaces"),
      role: t("홈 히어로 무대와 CreateStart 스토리 카드·CoverCard 표지에 최대 4.5°~6° 각도 상한으로 일관되게 연결되어 있습니다.", "Attached cleanly to Home hero stages, CreateStart cards and CoverCard tiles with 4.5-6 deg bounds."),
      paths: [
        "apps/web/src/domains/marketing/home-scene-reel/HomeSceneReelHero.tsx",
        "apps/web/src/domains/creator/CreateStartPage.tsx",
        "apps/web/src/shared/components/cover-card.tsx",
      ],
      route: "/create",
    },
  ],
  samples: [
    {
      kind: "simplified",
      title: t("정규화 포인터 비율로 틸트 각도와 광택 좌표 쓰기", "Writing normalized tilt angles and sheen coordinates"),
      language: "ts",
      code: [
        "function applyTilt(el: HTMLElement, rect: DOMRect, x: number, y: number, maxTilt: number): void {",
        "  const xRatio = Math.max(0, Math.min(1, (x - rect.left) / rect.width));",
        "  const yRatio = Math.max(0, Math.min(1, (y - rect.top) / rect.height));",
        "  const nx = (xRatio - 0.5) * 2;",
        "  const ny = (yRatio - 0.5) * 2;",
        "  el.dataset.tiltActive = \"true\";",
        "  el.style.setProperty(\"--tilt-rx\", `${(-ny * maxTilt).toFixed(2)}deg`);",
        "  el.style.setProperty(\"--tilt-ry\", `${(nx * maxTilt).toFixed(2)}deg`);",
        "  el.style.setProperty(\"--sheen-x\", `${(xRatio * 100).toFixed(1)}%`);",
        "  el.style.setProperty(\"--sheen-y\", `${(yRatio * 100).toFixed(1)}%`);",
        "}",
      ].join("\n"),
      codeEn: [
        "function applyTilt(el: HTMLElement, rect: DOMRect, x: number, y: number, maxTilt: number): void {",
        "  const xRatio = Math.max(0, Math.min(1, (x - rect.left) / rect.width));",
        "  const yRatio = Math.max(0, Math.min(1, (y - rect.top) / rect.height));",
        "  const nx = (xRatio - 0.5) * 2;",
        "  const ny = (yRatio - 0.5) * 2;",
        "  el.dataset.tiltActive = \"true\";",
        "  el.style.setProperty(\"--tilt-rx\", `${(-ny * maxTilt).toFixed(2)}deg`);",
        "  el.style.setProperty(\"--tilt-ry\", `${(nx * maxTilt).toFixed(2)}deg`);",
        "  el.style.setProperty(\"--sheen-x\", `${(xRatio * 100).toFixed(1)}%`);",
        "  el.style.setProperty(\"--sheen-y\", `${(yRatio * 100).toFixed(1)}%`);",
        "}",
      ].join("\n"),
      explain: t(
        "use-pointer-tilt.ts의 applyFromPoint 핵심 계산입니다. React setState 대신 CSS 변수만 바꾸고 requestAnimationFrame 핸들로 다음 프레임 전 중복 갱신을 막습니다.",
        "Core math from applyFromPoint in use-pointer-tilt.ts. Writes CSS variables directly instead of React state and coalesces moves behind one rAF handle.",
      ),
      source: SHARED_HOOK,
      verify: "types",
    },
  ],
  links: [
    {
      title: "MDN · Using CSS custom properties",
      url: "https://developer.mozilla.org/en-US/docs/Web/CSS/Using_CSS_custom_properties",
      kind: "docs",
      note: t("CSS 변수 직접 갱신으로 레이아웃 재계산 최소화", "Minimizing style recalculation scope via CSS variables"),
    },
    {
      title: "MDN · prefers-reduced-motion",
      url: "https://developer.mozilla.org/en-US/docs/Web/CSS/@media/prefers-reduced-motion",
      kind: "docs",
      note: t("모션 민감 사용자를 위한 동작 축소 규격", "Honoring user motion-reduction preferences"),
    },
  ],
  chapterIds: ["performance", "brush-engine"],
  talk: {
    pitch: t(
      "홈 무대와 작업 시작 카드가 포인터에 반응해 부드럽게 기울고 빛나는 효과는 React 상태가 아니라 usePointerTilt 훅이 rAF당 한 번씩 CSS 변수만 갱신해 만듭니다. 덕분에 수백 개 노드가 있는 페이지에서도 60fps 응답을 지키고, 고대비나 모션 감소 설정에서는 자동으로 멈춥니다.",
      "Interactive card tilt and sheen are driven by usePointerTilt updating CSS custom properties once per rAF rather than React state, preserving smooth hover frames while turning off automatically for high contrast or reduced motion.",
    ),
    analogy: t(
      "액자 전체를 매번 새로 인쇄하지 않고 조명 각도 다이얼만 부드럽게 돌리는 것과 같습니다.",
      "Like tilting a gallery spotlight smoothly without reprinting the entire framed artwork.",
    ),
    questions: [
      {
        question: t("왜 CSS transition만 쓰지 않고 rAF + CSS 변수 훅을 두었나요?", "Why use a rAF + CSS custom property hook instead of plain CSS hover?"),
        answer: t(
          "포인터 위치에 따른 비대칭 X/Y 틸트 각도(--tilt-rx/ry)와 반사 하이라이트 좌표(--sheen-x/y), 다층 시차(--stage-px/py)를 동시에 계산하려면 좌표 입력이 필요하며, 훅에서 모션·고대비·터치 예외를 한 곳에서 일관되게 통제할 수 있기 때문입니다.",
          "Pointer-tracked perspective angles, specular rim positions and multi-layer parallax need normalized pointer ratios, and centralizing them in one hook enforces contrast, reduced-motion and touch guards uniformly.",
        ),
      },
    ],
    pitfall: t(
      "터치 기기에서는 호버 추적을 켜지 않으며, pointerdown 시 0.45 비율의 짧은 탭 침강 후 즉시 원점으로 복귀시킵니다.",
      "Do not claim hover tracking runs on touch screens; touch input only applies a subtle 0.45 press dip on pointerdown and resets on release.",
    ),
  },
  technologies: ["Pointer Events", "requestAnimationFrame", "CSS Custom Properties", "React"],
  facts: [
    {
      value: "4.5° ~ 6°",
      label: t("표지 카드(6°) · 대형 무대(3.5°~4.5°) 최대 기울기 상한", "Max tilt bounds: 6 deg cards, 3.5-4.5 deg large stages"),
      source: SHARED_HOOK,
    },
    {
      value: "0.45x",
      label: t("터치 pointerdown 시 미세 침강 비율(즉시 해제)", "Subtle touch press tilt ratio before instant reset"),
      source: SHARED_HOOK,
    },
  ],
  reviewedAt: INTERACTION_REVIEWED_AT,
};

export const ENGINEERING_ATLAS_INTERACTION_TILT_SHEEN: readonly EngineeringAtlasEntry[] = [
  POINTER_TILT_SPECULAR_SHEEN,
];
