import type { ReactNode } from "react";

import { StudioBg3dCaptureEnvironmentAuthority } from "./StudioBg3dCaptureEnvironmentAuthority";
import { StudioBg3dHdriEnvironment } from "./StudioBg3dHdriEnvironment";
import { StudioBg3dScenePanorama } from "./StudioBg3dScenePanorama";
import { StudioBg3dSolidBackground } from "./StudioBg3dSolidBackground";
import type { StudioBg3dCaptureEnvironmentIntent } from "./studio-bg3d-capture-environment-intent";

/** 화면과 캡처가 같은 환경 요청과 슬롯 소유자를 사용한다. */
export function StudioBg3dSceneEnvironment({ intent, children }: {
  readonly intent: StudioBg3dCaptureEnvironmentIntent;
  readonly children?: ReactNode;
}) {
  return <StudioBg3dCaptureEnvironmentAuthority intent={intent}>
    {!intent.immersiveAr && <StudioBg3dScenePanorama
      presetId={intent.skyPresetId} rotationDegrees={intent.panoramaRotationDegrees}
      environmentOwner={intent.environment === "hdri" ? "hdri" : "panorama"}
      backgroundOwner={intent.background === "none" ? "panorama" : intent.background}
      transparentBackground={intent.transparentBackground}
    />}
    <StudioBg3dHdriEnvironment settings={intent.settings} fileTier={intent.fileTier} enabled={!intent.immersiveAr}
      transparentBackground={intent.transparentBackground} backgroundVisible={intent.background === "hdri"} />
    {intent.background === "color" && intent.backgroundColor !== undefined && <StudioBg3dSolidBackground color={intent.backgroundColor} />}
    {children}
  </StudioBg3dCaptureEnvironmentAuthority>;
}
