/**
 * 고급 편집 창의 틀(제목 · 탭 · 아래 단추), 3D 화면의 단추와 도움말, 포즈 탭 머리글의 ko/en 사전.
 *
 * 탭 이름의 한국어 정본은 `PANEL_TABS`다. 영어는 나머지 언어의 번역 원문으로도 올린다.
 */
import { useMemo } from "react";

import {
  registerI18nEnglishSourceEntries,
  registerI18nLocaleEntries,
  useI18n,
  useT,
} from "@/shared/lib/i18n";

import { PANEL_TABS } from "./studio-vrm-poser-catalogs";

const PREFIX = "studio.vrmPoserFrame.";

const KO = {
  eyebrow: "VRM 캐릭터 빌더",
  title: "3D 캐릭터 만들기",
  paintTitle: "팀 컷 표면 채색",
  addsTransparent: "{model} · 캐릭터만 투명 PNG로 패널에 추가",
  addsWithBackground: "{model} · 배경색 포함 PNG로 패널에 추가",
  noModel: "내 VRM을 불러와 패널에 추가",
  emptyTitle: "VRM 모델을 불러와 장면을 시작하세요.",
  emptyHint: "내 .vrm 파일을 업로드하거나 모델 라이브러리에서 준비된 모델을 선택하세요. 불러온 뒤 조형, 포즈, 의상과 소품을 자유롭게 편집할 수 있어요.",
  emptyLibrary: "모델 라이브러리",
  emptySample: "루미 불러오기",
  retrySaving: "기기 저장 다시 시도",
  close: "닫기",
  closeHint: "닫기 (Esc)",
  closeWhileCapturing: "캡처가 끝난 뒤 닫을 수 있어요.",
  closeWhilePainting: "닫기 · 진행 중인 표면 페인트 작업은 취소돼요. (Esc)",
  tabs: "컨트롤 카테고리",
  paintRegion: "표면 채색",
  insert: "이 포즈로 추가",
  viewLabel: "3D 캐릭터 편집 뷰포트",
  viewGuide: "3D 캐릭터 편집 뷰포트예요. 관절 원을 끌면 해당 부위를 직접 회전하고 손·발 마름모를 끌면 IK 목표를 이동해요. 우클릭 또는 터치 길게 누르기로 관절을 잠그며, 빈 공간 드래그와 휠·핀치로 시점을 조절하세요.",
  paintViewLabel: "3D 캐릭터 표면 페인트 뷰포트",
  paintViewGuide: "3D 캐릭터 표면 페인트 모드예요. 캐릭터 회전은 잠겨 있어요. B로 직접 그리기, F로 ColorDrop, I로 스포이드를 선택해요. 직접 그리기는 검증된 round 촉으로 UV 경계를 안전하게 나누고, 한 번의 제스처를 하나의 실행 취소 단계로 저장해요.",
  undo: "실행 취소",
  redo: "다시 실행",
  lowConfidence: "저신뢰 관절 {count}개 · 노란색 마커 클릭으로 수동 보정",
  lowConfidenceClose: "저신뢰 관절 표시 닫기",
  cameraLocked: "3D 캡처 중에는 카메라를 고정해요.",
  zoomIn: "확대",
  zoomOut: "축소",
  resetView: "시점 초기화",
  turntableStart: "턴테이블 회전 시작",
  turntableStop: "턴테이블 회전 중지",
  turntableLocked: "표면 페인트 중에는 캐릭터가 움직이지 않도록 턴테이블을 잠가요.",
  tipPaint: "표면 칠하기 · 회전 잠김 · 휠·핀치 또는 우측 줌 버튼",
  tipJoints: "관절 원 드래그: 회전 · 손발 마름모: IK · 우클릭/길게: 잠금",
  tipView: "빈 공간 드래그: 시점 회전 · 휠·핀치: 확대/축소",
  poseTitle: "포즈",
  mirror: "반전",
  mirrorHint: "현재 포즈를 좌우로 반전",
  save: "저장",
  keepExpression: "포즈 적용 시 캐릭터 표정 유지",
} as const;

export type StudioVrmPoserFrameTextId = keyof typeof KO;
type PanelTabId = (typeof PANEL_TABS)[number]["id"];

const EN: Readonly<Record<StudioVrmPoserFrameTextId, string>> = {
  eyebrow: "VRM character builder",
  title: "Make a 3D character",
  paintTitle: "Paint the surface of a team cut",
  addsTransparent: "{model} · Adds only the character to the panel as a transparent PNG",
  addsWithBackground: "{model} · Adds a PNG with the background color to the panel",
  noModel: "Load your own VRM and add it to the panel",
  emptyTitle: "Load a VRM model to start the scene.",
  emptyHint: "Upload your own .vrm file or pick a ready-made model from the model library. After it loads, you can edit the sculpt, pose, outfit, and props freely.",
  emptyLibrary: "Model library",
  emptySample: "Load Lumi",
  retrySaving: "Retry device saving",
  close: "Close",
  closeHint: "Close (Esc)",
  closeWhileCapturing: "You can close this after the capture finishes.",
  closeWhilePainting: "Close · The surface painting in progress will be canceled. (Esc)",
  tabs: "Control categories",
  paintRegion: "Surface painting",
  insert: "Add with this pose",
  viewLabel: "3D character editing view",
  viewGuide: "This is the 3D character editing view. Drag a joint circle to rotate that part, and drag a hand or foot diamond to move its IK target. Right-click or press and hold to lock a joint. Drag empty space or use the wheel or a pinch to change the view.",
  paintViewLabel: "3D character surface painting view",
  paintViewGuide: "This is the surface painting mode of the 3D character. Rotating the character is locked. Press B to paint directly, F for ColorDrop, and I for the eyedropper. Direct painting uses a verified round tip that splits safely at UV borders and saves each gesture as one undo step.",
  undo: "Undo",
  redo: "Redo",
  lowConfidence: "Low-confidence joints: {count} · Click a yellow marker to correct it by hand",
  lowConfidenceClose: "Hide the low-confidence joints",
  cameraLocked: "The camera stays fixed during a 3D capture.",
  zoomIn: "Zoom in",
  zoomOut: "Zoom out",
  resetView: "Reset the view",
  turntableStart: "Start the turntable",
  turntableStop: "Stop the turntable",
  turntableLocked: "The turntable is locked during surface painting so the character does not move.",
  tipPaint: "Surface painting · Rotation locked · Wheel, pinch, or the zoom buttons on the right",
  tipJoints: "Drag a joint circle: rotate · Hand and foot diamonds: IK · Right-click or hold: lock",
  tipView: "Drag empty space: turn the view · Wheel or pinch: zoom",
  poseTitle: "Pose",
  mirror: "Mirror",
  mirrorHint: "Mirror the current pose left and right",
  save: "Save",
  keepExpression: "Keep the character’s expression when a pose is applied",
};
const TABS_EN: Readonly<Record<PanelTabId, readonly [name: string, hint: string]>> = {
  character: ["Character", "Model · Outfit · Color"],
  pose: ["Pose", "Presets · Joints · Idle"],
  face: ["Face", "Expressions · Blend · Webcam"],
  scene: ["Scene", "Camera · Lighting · Physics"],
  props: ["Props", "Attach · Place"],
};
const tabKey = (id: PanelTabId, field: "name" | "hint") => `${PREFIX}tabs.${id}.${field}`;
const withPrefix = (texts: Readonly<Record<string, string>>) =>
  Object.entries(texts).map(([id, text]) => [`${PREFIX}${id}`, text] as const);

registerI18nLocaleEntries("ko", Object.fromEntries([
  ...withPrefix(KO),
  ...PANEL_TABS.flatMap(({ id, label, hint }) => [[tabKey(id, "name"), label], [tabKey(id, "hint"), hint]] as const),
]));
registerI18nEnglishSourceEntries(Object.fromEntries([
  ...withPrefix(EN),
  ...PANEL_TABS.flatMap(({ id }) => [[tabKey(id, "name"), TABS_EN[id][0]], [tabKey(id, "hint"), TABS_EN[id][1]]] as const),
]));

/**
 * 창의 틀이 쓰는 문구. 언어나 번역 묶음이 바뀔 때만 새로 만들어, 자주 다시 그려지는 창과 3D 화면의 기억을 깨지 않으면서
 * 늦게 도착한 번역도 화면에 닿게 한다. React Compiler가 이 훅을 기억하면 그 갱신을 놓치므로 끈다.
 */
export function useStudioVrmPoserFrameText() {
  "use no memo";
  const t = useT();
  const revision = useI18n((state) => state.translationBundleRevision);
  return useMemo(() => ({
    revision,
    text: (id: StudioVrmPoserFrameTextId, values: Readonly<Record<string, string | number>> = {}) => t(`${PREFIX}${id}`, values),
    tab: (id: PanelTabId, field: "name" | "hint") => t(tabKey(id, field)),
  }), [t, revision]);
}
