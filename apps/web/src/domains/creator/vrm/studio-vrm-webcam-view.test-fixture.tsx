/** 웹캠을 켠 뷰포트에서 캐릭터를 움직이는 부분만, 그리지 않고 프레임을 넘겨 가며 돌린다. */
import { act, advance, createRoot } from "@react-three/fiber";

import { EMPTY_STUDIO_VRM_POSE_TRANSLATIONS } from "./studio-vrm-pose-translations";
import { DEFAULT_VRM_MATERIAL_FX, type PoseBoneMap } from "./studio-vrm-poser-utils";
import { VrmActor } from "./StudioVrmActor";
import { DEFAULT_STUDIO_VRM_TEXTURE_PAINT_SETTINGS } from "./StudioVrmPoserTypes";
import { StudioVrmRuntimeCommit } from "./StudioVrmWardrobePropsProjection";
import { StudioVrmWebcamGround } from "./StudioVrmWebcamGround";

import type { VrmTrackingData } from "./studio-vrm-webcam-frame";
import type { VRM } from "@pixiv/three-vrm";
import type { ReactNode } from "react";

const noop = () => undefined;
const NOTHING_SEEN: VrmTrackingData = { bones: {}, expressions: {} };

/** 웹캠을 켜기 전에 작가가 정해 둔 것. */
export const WEBCAM_VIEW_BODY = {
  poseTranslations: EMPTY_STUDIO_VRM_POSE_TRANSLATIONS, fingerEdits: {}, bodyScale: { height: 1, width: 1 },
};
/** 다시 그릴 때마다 새 값이면 액터가 자세를 처음부터 다시 입힌다. */
const EXPRESSIONS = {};

/** `pose`를 `yOffset` 높이에 세운 캐릭터에 웹캠을 켠다. `children`은 같은 화면에 함께 돌린다. 다 쓰면 `close`를 부른다. */
export async function openWebcamView({ vrm, pose = {}, yOffset = 0, floorHeight = 0, children }: {
  readonly vrm: VRM; readonly pose?: PoseBoneMap; readonly yOffset?: number; readonly floorHeight?: number; readonly children?: ReactNode;
}) {
  const tracking: { current: VrmTrackingData | null } = { current: NOTHING_SEEN };
  const canvas = document.createElement("canvas");
  const root = createRoot(canvas);
  await root.configure({
    gl: {
      domElement: canvas, render: noop, setSize: noop, setPixelRatio: noop, getPixelRatio: () => 1,
      xr: { enabled: false, isPresenting: false, addEventListener: noop, removeEventListener: noop, setAnimationLoop: noop },
    } as never,
    frameloop: "never", dpr: 1, size: { width: 10, height: 10, top: 0, left: 0 },
  });
  const show = ({ webcamActive = true, capturePaused = false } = {}) => act(async () => {
    root.render(<>
      <VrmActor
        vrm={vrm} bodyRotation={0} customBones={pose} customYOffset={yOffset} {...WEBCAM_VIEW_BODY}
        expressionWeights={EXPRESSIONS} customColors={{}} materialFx={DEFAULT_VRM_MATERIAL_FX} idleAnimation={false} rigRevision={0}
        webcamActive={webcamActive} trackingDataRef={tracking} capturePaused={capturePaused}
        texturePaintEnabled={false} texturePaintMutationBlockedRef={{ current: false }} texturePaintRuntime={null}
        texturePaintSettings={DEFAULT_STUDIO_VRM_TEXTURE_PAINT_SETTINGS} texturePaintEyedropperActive={false}
        onTexturePaintColorSampled={noop} onTexturePaintEyedropperComplete={noop} onTexturePaintSurfaceStateChange={noop}
      />
      {children}
      <StudioVrmRuntimeCommit vrm={vrm} physicsPreview={false} webcamActive={webcamActive} capturePaused={capturePaused} />
      <StudioVrmWebcamGround
        vrm={vrm} webcamActive={webcamActive} trackingDataRef={tracking} yOffset={yOffset} floorHeight={floorHeight}
        capturePaused={capturePaused}
      />
    </>);
  });
  await show();
  let seconds = 0;
  return {
    show,
    /** 웹캠이 이 결과만 내놓은 채로 시간이 흐른다. `each`는 프레임을 그릴 때마다 부른다. */
    see: (frame: Partial<VrmTrackingData> | null, during: number, each: () => void = noop) => act(async () => {
      tracking.current = frame && { ...NOTHING_SEEN, ...frame };
      for (let count = 0; count < Math.round(during * 30); count += 1) {
        advance(seconds += 1 / 30);
        each();
      }
    }),
    close: () => act(async () => { root.unmount(); }),
  };
}
