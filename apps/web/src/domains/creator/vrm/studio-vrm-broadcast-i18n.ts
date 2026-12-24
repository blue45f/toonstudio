/**
 * 방송 미리보기의 ko/en 사전. 구역이 평가될 때 동기 등록한다.
 *
 * 배경 이름과 막힌 이유의 한국어 정본은 `studio-vrm-broadcast-preview.ts`다.
 */
import {
  STUDIO_VRM_BROADCAST_BACKGROUNDS,
  createStudioVrmBroadcastPreviewPlan,
  type StudioVrmBroadcastBackgroundId,
  type StudioVrmBroadcastBlocker,
} from "./studio-vrm-broadcast-preview";
import { defineStudioVrmTexts } from "./studio-vrm-i18n";

export const { useText: useBroadcastText } = defineStudioVrmTexts("studio.vrmBroadcast.", {
  title: "방송 미리보기",
  about: "현재 VRM 장면을 고정 크로마 배경에서 확인해요. 녹화·송출 연결은 만들지 않으며, 카메라와 배경 선택을 프로젝트, OPFS, Undo 기록에 저장하지 않아요.",
  backgrounds: "방송 미리보기 배경",
  verifiedBackgrounds: "검증된 배경",
  ready: "현재 카메라 구도를 그대로 사용하며 편집 UI와 장면 환경·바닥 그림자만 임시로 숨겨요.",
  open: "방송 화면 열기",
  sessionOnly: "{background} · 세션 전용",
  exit: "방송 미리보기 종료",
  backToEditor: "편집기로 돌아가기",
  running: "방송 미리보기 실행 중 · 녹화와 송출은 외부 도구에서 제어해요.",
}, {
  title: "Broadcast preview",
  about: "Check the current VRM scene on a fixed chroma background. This doesn’t connect to recording or streaming, and your camera and background choices aren’t saved to the project, OPFS, or undo history.",
  backgrounds: "Broadcast preview background",
  verifiedBackgrounds: "Verified backgrounds",
  ready: "Keeps the current camera framing. Only the editing UI, scene background, and floor shadow are hidden for now.",
  open: "Open broadcast view",
  sessionOnly: "{background} · This session only",
  exit: "Exit broadcast preview",
  backToEditor: "Back to editor",
  running: "Broadcast preview is on · Control recording and streaming in your external tool.",
});

const BACKGROUNDS_EN: Readonly<Record<StudioVrmBroadcastBackgroundId, string>> = {
  green: "Chroma green",
  blue: "Chroma blue",
  black: "Black",
};

export const { useText: useBroadcastBackgroundName } = defineStudioVrmTexts(
  "studio.vrmBroadcast.backgroundNames.",
  Object.fromEntries(STUDIO_VRM_BROADCAST_BACKGROUNDS.map(({ id, label }) => [id, label])),
  BACKGROUNDS_EN,
);

const BLOCKERS_EN: Readonly<Record<StudioVrmBroadcastBlocker, string>> = {
  "model-unavailable": "Load a VRM model to show in the broadcast view first.",
  "model-loading": "You can open the broadcast view once the VRM model and scene are ready.",
  "asset-mutation": "You can open the broadcast view once the model upload, deletion, or library update finishes.",
  capture: "You can open the broadcast view once capturing or sharing finishes.",
  "creative-persistence": "You can open the broadcast view once the pose or state is saved.",
  "texture-paint": "You can open the broadcast view once surface painting is saved or canceled.",
  "pose-transaction": "You can open the broadcast view once the pose, body shape, and joints finish updating.",
  "camera-motion": "Stop the turntable to open the broadcast view with the current camera.",
  "tracking-transition": "You can open the broadcast view once camera tracking finishes starting or calibrating.",
};

const blockerReason = (blocker: StudioVrmBroadcastBlocker): string => {
  const plan = createStudioVrmBroadcastPreviewPlan({ backgroundId: "green", blockers: [blocker] });
  return plan.ok ? "" : plan.reason;
};

const NOTICES_KO = {
  ...(Object.fromEntries(
    (Object.keys(BLOCKERS_EN) as StudioVrmBroadcastBlocker[]).map((id) => [id, blockerReason(id)]),
  ) as Record<StudioVrmBroadcastBlocker, string>),
  invalidBackground: "검증된 방송 배경색을 선택해 주세요.",
  invalidCssEdge: "방송 뷰포트의 실제 CSS 크기를 안전한 범위에서 확인할 수 없어요.",
  invalidDpr: "이 디스플레이의 픽셀 배율을 안전한 범위에서 확인할 수 없어요.",
  byteOverflow: "방송 프레임버퍼 예상 크기를 안전한 정수 범위에서 계산할 수 없어요.",
  pixelOverflow: "방송 프레임버퍼 픽셀 크기를 안전한 정수 범위에서 계산할 수 없어요.",
  estimateOverflow: "방송 프레임버퍼 예상 바이트를 안전한 정수 범위에서 계산할 수 없어요.",
  byteBudget: "64 MiB 방송 프레임버퍼 예산 안에서 읽을 수 있는 해상도를 확보할 수 없어요.",
  edgeLimit: "방송 프레임버퍼의 한 변을 안전한 GPU 범위 안에 맞출 수 없어요.",
  sceneNotReady: "방송 화면에서 숨길 배경 환경과 바닥 그림자가 아직 준비되지 않았어요.",
  backgroundFailed: "방송 배경을 기존 3D 렌더러에 안전하게 적용하지 못했어요.",
  cameraNotReady: "현재 카메라 구도를 확인한 뒤 방송 화면을 열 수 있어요.",
  cameraNotRestored: "기존 3D 카메라 구도를 복원하지 못했어요. 편집기를 닫았다가 다시 열어 주세요.",
  sizeNotObserved: "방송 뷰포트의 실제 크기를 안전하게 관찰할 수 없어요.",
};

const { useText: useNoticeText } = defineStudioVrmTexts("studio.vrmBroadcast.notices.", NOTICES_KO, {
  ...BLOCKERS_EN,
  invalidBackground: "Choose one of the verified broadcast backgrounds.",
  invalidCssEdge: "The size of the broadcast view is outside the supported range.",
  invalidDpr: "This display’s pixel ratio is outside the supported range.",
  byteOverflow: "Couldn’t work out how much memory the broadcast view needs.",
  pixelOverflow: "Couldn’t work out the pixel size of the broadcast view.",
  estimateOverflow: "The broadcast view needs more memory than can be measured safely.",
  byteBudget: "The broadcast view can’t reach a readable resolution within its 64 MiB memory limit.",
  edgeLimit: "The broadcast view is too wide or too tall for the GPU.",
  sceneNotReady: "The scene background and floor shadow to hide in the broadcast view aren’t ready yet.",
  backgroundFailed: "Couldn’t apply the broadcast background to the 3D view.",
  cameraNotReady: "You can open the broadcast view once the current camera framing is available.",
  cameraNotRestored: "Couldn’t restore the previous 3D camera framing. Close the editor and open it again.",
  sizeNotObserved: "Couldn’t read the actual size of the broadcast view.",
});

type NoticeId = keyof typeof NOTICES_KO;
const noticeIds = new Map(Object.entries(NOTICES_KO).map(([id, message]) => [message, id as NoticeId]));

/** 상태에 담을 한국어 정본. 화면은 `useBroadcastNotice`로 고른 언어를 읽는다. */
export const broadcastNotice = (id: NoticeId): string => NOTICES_KO[id];

/** 상태에는 한국어 정본이 담기므로 그릴 때 id로 바꿔 읽는다. 이미 번역된 글이나 모르는 글은 그대로 보여 준다. */
export function useBroadcastNotice(): (message: string) => string {
  const text = useNoticeText();
  return (message) => {
    const id = noticeIds.get(message);
    return id === undefined ? message : text(id);
  };
}
