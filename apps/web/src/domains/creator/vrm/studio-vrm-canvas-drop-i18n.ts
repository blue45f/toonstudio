/** 2D 캔버스에 끌어 놓은 캐릭터와 모션을 고급 편집이 이어받을 때의 알림. 한국어와 영어를 함께 둔다. */
import { defineStudioVrmTexts } from "./studio-vrm-i18n";

export const { textNow: canvasDropNotice } = defineStudioVrmTexts("studio.vrmCanvasDrop.", {
  modelFailed: "끌어 놓은 VRM 캐릭터 파일을 불러오지 못했어요. 파일 상태를 확인한 뒤 다시 시도해 주세요.",
  motionFailed: "끌어 놓은 VRMA 모션 파일을 적용하지 못했어요. 정상적인 .vrma 파일인지 확인해 주세요.",
  motionApplied: "끌어 놓은 모션({file})의 첫 프레임 관절 {count}개를 포즈에 적용했어요.",
  format: "VRMA 모션 파일 형식이 올바르지 않아요. 정상적인 .vrma 파일인지 확인해 주세요.",
  header: "VRMA 모션 파일 헤더를 읽지 못했어요. glTF 2.0 기반 .vrma 파일만 불러올 수 있어요.",
  truncated: "VRMA 모션 파일이 잘려 있거나 손상되었어요. 원본 파일을 다시 확인해 주세요.",
  noMetadata: "VRMA 모션 파일에서 메타데이터를 찾지 못했어요.",
  brokenMetadata: "VRMA 모션 메타데이터(JSON)가 손상되어 불러오지 못했어요.",
  noHumanoid: "이 .vrma 파일에는 휴머노이드 모션(VRMC_vrm_animation) 정보가 없어요.",
  noKeyframes: "VRMA 모션에서 적용할 수 있는 관절 회전 키프레임을 찾지 못했어요.",
}, {
  modelFailed: "The dropped VRM character file could not be loaded. Check the file and try again.",
  motionFailed: "The dropped VRMA motion file could not be applied. Check that it is a proper .vrma file.",
  motionApplied: "The first frame of the dropped motion ({file}) was applied to the pose. Joints: {count}.",
  format: "The VRMA motion file format is not valid. Check that it is a proper .vrma file.",
  header: "The header of the VRMA motion file could not be read. Only .vrma files based on glTF 2.0 can be loaded.",
  truncated: "The VRMA motion file is cut off or damaged. Check the original file.",
  noMetadata: "No metadata was found in the VRMA motion file.",
  brokenMetadata: "The metadata (JSON) of the VRMA motion is damaged, so it could not be loaded.",
  noHumanoid: "This .vrma file has no humanoid motion data (VRMC_vrm_animation).",
  noKeyframes: "No joint rotation keyframes that can be applied were found in the VRMA motion.",
});
