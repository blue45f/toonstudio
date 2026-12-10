/**
 * 4계층 모션 프롬프트 디렉터 · 20종 명시적 카메라 궤적 · 선택 영역 모션 브러시 홀드 · 시작/끝 키프레임 연속성 검증기.
 *
 * - 애니·웹툰 영상화에서 발생하는 1초 이후 얼굴 붕괴(identity drift)와 배경 뭉개짐(background smearing)을 막기 위해
 *   [피사체 고정 -> 단일 핵심 동작 -> 공간·시간대 -> 카메라 궤적 + 부분 모션 홀드] 4계층 지시문을 합성한다.
 */

import type { MotionOperation } from "./motion-production-contract";

export type CinematicCameraMoveId =
  | "static-locked"
  | "slow-push-in"
  | "punch-zoom-in"
  | "pull-out-reveal"
  | "pan-left"
  | "pan-right"
  | "tilt-up-hero"
  | "tilt-down-overview"
  | "orbit-left"
  | "orbit-right"
  | "dolly-track-forward"
  | "dolly-lateral-slide"
  | "crane-rise-up"
  | "crane-descend"
  | "dutch-roll-tension"
  | "rack-focus-shift"
  | "handheld-subtle-sway"
  | "impact-micro-shake"
  | "whip-pan-transition"
  | "over-shoulder-drift";

export type SelectiveMotionRegionId =
  | "hair-and-cape-wind"
  | "eyes-and-lip-dialogue"
  | "rain-fog-particles"
  | "aura-weapon-fx"
  | "foreground-foliage";

export interface MotionDirectorPlanInput {
  readonly operation: MotionOperation;
  readonly subjectIdentityKo: string;
  readonly singleCoreActionKo: string;
  readonly sceneAtmosphereKo: string;
  readonly cameraMoveId: CinematicCameraMoveId;
  readonly motionIntensity: number;
  readonly activeMotionRegions: readonly SelectiveMotionRegionId[];
  readonly lockFaceAndCostume: boolean;
  readonly lockBackgroundPerspective: boolean;
  readonly hasStartAndEndKeyframes?: boolean;
}

export interface CompiledMotionDirectorPlan {
  readonly compiledPrompt: string;
  readonly stabilityScore: number;
  readonly warningsKo: readonly string[];
  readonly cameraDirectiveEn: string;
  readonly summaryKo: string;
}

export const CINEMATIC_CAMERA_MOVES: readonly {
  readonly id: CinematicCameraMoveId;
  readonly labelKo: string;
  readonly directiveEn: string;
  readonly isHighMotionCamera: boolean;
}[] = Object.freeze([
  { id: "static-locked", labelKo: "01 · 트라이포드 정지 고정", directiveEn: "Locked-off static tripod camera, zero camera drift", isHighMotionCamera: false },
  { id: "slow-push-in", labelKo: "02 · 서서히 줌인 (감정 집중)", directiveEn: "Slow controlled push-in toward the subject's eyes", isHighMotionCamera: false },
  { id: "punch-zoom-in", labelKo: "03 · 급격한 펀치 줌 (충격·각성)", directiveEn: " Crisp dramatic punch-in zoom on the reaction beat", isHighMotionCamera: true },
  { id: "pull-out-reveal", labelKo: "04 · 풀아웃 줌아웃 (공간 공개)", directiveEn: "Smooth pull-back reveal from close-up to wide environment", isHighMotionCamera: false },
  { id: "pan-left", labelKo: "05 · 수평 좌측 패닝", directiveEn: "Smooth horizontal pan left preserving background perspective lines", isHighMotionCamera: false },
  { id: "pan-right", labelKo: "06 · 수평 우측 패닝", directiveEn: "Smooth horizontal pan right preserving background perspective lines", isHighMotionCamera: false },
  { id: "tilt-up-hero", labelKo: "07 · 로우앵글 틸트업 (위압감)", directiveEn: "Low-angle vertical tilt up along the character silhouette", isHighMotionCamera: false },
  { id: "tilt-down-overview", labelKo: "08 · 하이앵글 틸트다운 (조감)", directiveEn: "High-angle vertical tilt down settling onto the subject", isHighMotionCamera: false },
  { id: "orbit-left", labelKo: "09 · 좌측 완만한 오빗 회전", directiveEn: "Gentle 15-degree arc orbit left with parallax depth", isHighMotionCamera: true },
  { id: "orbit-right", labelKo: "10 · 우측 완만한 오빗 회전", directiveEn: "Gentle 15-degree arc orbit right with parallax depth", isHighMotionCamera: true },
  { id: "dolly-track-forward", labelKo: "11 · 전진 달리 트래킹", directiveEn: "Forward dolly tracking shot keeping subject scale anchored", isHighMotionCamera: true },
  { id: "dolly-lateral-slide", labelKo: "12 · 측면 패럴랙스 슬라이드", directiveEn: "Lateral slider tracking move with clean foreground/background separation", isHighMotionCamera: false },
  { id: "crane-rise-up", labelKo: "13 · 크레인 상승 (엔딩 여운)", directiveEn: "Vertical crane rise lifting gently above the scene", isHighMotionCamera: false },
  { id: "crane-descend", labelKo: "14 · 크레인 하강 진입", directiveEn: "Vertical crane descent entering eye-level framing", isHighMotionCamera: false },
  { id: "dutch-roll-tension", labelKo: "15 · 더치 앵글 기울임 (불안)", directiveEn: "Subtle Dutch-angle roll emphasizing psychological tension", isHighMotionCamera: false },
  { id: "rack-focus-shift", labelKo: "16 · 전경→후경 초점 이동", directiveEn: "Shallow depth-of-field rack focus from foreground prop to character face", isHighMotionCamera: false },
  { id: "handheld-subtle-sway", labelKo: "17 · 핸드헬드 미세 호흡", directiveEn: "Subtle organic handheld breathing motion without background blur", isHighMotionCamera: false },
  { id: "impact-micro-shake", labelKo: "18 · 타격 순간 마이크로 셰이크", directiveEn: "Brief impact camera micro-shake settling immediately to locked frame", isHighMotionCamera: true },
  { id: "whip-pan-transition", labelKo: "19 · 고속 휩팬 전환", directiveEn: "Fast directional whip-pan motion blur transition", isHighMotionCamera: true },
  { id: "over-shoulder-drift", labelKo: "20 · 어깨 너머 시선 드리프트", directiveEn: "Over-the-shoulder slow drift framing the dialogue partner", isHighMotionCamera: false },
]);

export const SELECTIVE_MOTION_REGIONS: readonly {
  readonly id: SelectiveMotionRegionId;
  readonly labelKo: string;
  readonly directiveEn: string;
}[] = Object.freeze([
  { id: "hair-and-cape-wind", labelKo: "머리카락·의상 자락 바람 흔들림", directiveEn: "Animate hair strands and coat/cape hem gently in the breeze" },
  { id: "eyes-and-lip-dialogue", labelKo: "눈 깜빡임·입술 미세 감정 표현", directiveEn: "Natural eye blink and subtle facial micro-expression" },
  { id: "rain-fog-particles", labelKo: "빗방울·안개·먼지 입자 흐름", directiveEn: "Move atmospheric rain, mist, and light particles only" },
  { id: "aura-weapon-fx", labelKo: "마력 오라·검기 광원 파동", directiveEn: "Pulse glowing energy aura and specular highlights" },
  { id: "foreground-foliage", labelKo: "전경 나뭇잎·소품 패럴랙스", directiveEn: "Subtle foreground prop sway for depth parallax" },
]);

function clampIntensity(value: number): number {
  if (!Number.isFinite(value)) return 45;
  return Math.round(Math.min(100, Math.max(10, value)));
}

export function compileMotionDirectorPlan(
  input: MotionDirectorPlanInput,
): CompiledMotionDirectorPlan {
  const intensity = clampIntensity(input.motionIntensity);
  const camera =
    CINEMATIC_CAMERA_MOVES.find((item) => item.id === input.cameraMoveId) ??
    CINEMATIC_CAMERA_MOVES[0]!;
  const warningsKo: string[] = [];

  if (camera.isHighMotionCamera && intensity >= 75) {
    warningsKo.push(
      "고속 카메라 이동과 높은 모션 강도(75%+)를 동시에 쓰면 배경 선화가 뭉개질 수 있어요. 모션 강도를 55% 이하로 낮추거나 고정 카메라를 권장해요.",
    );
  }
  if (input.activeMotionRegions.length >= 4) {
    warningsKo.push(
      "동시에 움직이는 영역이 4곳 이상이면 피사체 비례가 흔들릴 수 있어요. 핵심 움직임 1~2곳에 집중하면 안정도가 높아져요.",
    );
  }
  if (input.operation === "transition" && !input.hasStartAndEndKeyframes) {
    warningsKo.push(
      "시작·끝 장면 전환(transition)에서는 두 프레임의 조명 색온도와 인물 크기 비율을 비슷하게 맞춘 뒤 시작·끝 이미지 ID를 모두 연결하세요.",
    );
  }

  const subjectLine = input.subjectIdentityKo.trim() || "웹툰 주인공 정면 바스트업";
  const actionLine = input.singleCoreActionKo.trim() || "천천히 고개를 들어 정면을 응시한다";
  const sceneLine = input.sceneAtmosphereKo.trim() || "비 내리는 밤거리 네온 역광";

  const regionDirectives = input.activeMotionRegions
    .map((id) => SELECTIVE_MOTION_REGIONS.find((r) => r.id === id)?.directiveEn)
    .filter((v): v is string => Boolean(v));

  const holdClauses: string[] = [];
  if (input.lockFaceAndCostume) {
    holdClauses.push("Keep character face proportions, hair color, and costume details strictly consistent across all frames");
  }
  if (input.lockBackgroundPerspective) {
    holdClauses.push("Hold architectural background linework and perspective stable without smearing");
  }

  const speedQualifier =
    intensity <= 35 ? "subtle low-amplitude motion" : intensity <= 68 ? "controlled medium-tempo motion" : "dynamic high-energy motion";

  const isImageAnchored =
    input.operation === "image-to-video" ||
    input.operation === "transition" ||
    input.operation === "reference-to-video" ||
    input.operation === "multi-transition";

  const blocks = [
    isImageAnchored
      ? `[Motion Focus] ${actionLine} (${speedQualifier}, intensity ${intensity}%).`
      : `[Subject] ${subjectLine}. [Action] ${actionLine} (${speedQualifier}, intensity ${intensity}%). [Scene] ${sceneLine}.`,
    `[Camera] ${camera.directiveEn}.`,
    regionDirectives.length > 0 ? `[Selective Motion Brush] ${regionDirectives.join("; ")}.` : "",
    holdClauses.length > 0 ? `[Consistency Lock] ${holdClauses.join(". ")}.` : "",
  ].filter(Boolean);

  const compiledPrompt = blocks.join(" ").slice(0, 2048);
  const penalty =
    (camera.isHighMotionCamera && intensity >= 75 ? 18 : 0) +
    Math.max(0, input.activeMotionRegions.length - 2) * 8 +
    (!input.lockFaceAndCostume ? 10 : 0) +
    (!input.lockBackgroundPerspective ? 7 : 0);
  const stabilityScore = Math.max(40, Math.min(99, 96 - penalty));

  return Object.freeze({
    compiledPrompt,
    stabilityScore,
    warningsKo: Object.freeze(warningsKo),
    cameraDirectiveEn: camera.directiveEn,
    summaryKo: `${camera.labelKo} · 모션 강도 ${intensity}% · 움직임 영역 ${input.activeMotionRegions.length}곳 · 일관성 안정도 ${stabilityScore}점`,
  });
}
