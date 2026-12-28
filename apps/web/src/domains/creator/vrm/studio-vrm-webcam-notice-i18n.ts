/** 카메라 상태에 따라 바로 시도할 수 있는 조작을 안내한다. */
import { defineStudioVrmTexts } from "./studio-vrm-i18n";

const { textNow: rawWebcamNotice } = defineStudioVrmTexts("studio.vrmWebcamNotice.", {
  insecure: "이 연결에서는 카메라를 사용할 수 없어요. 브라우저에서 ToonStudio 공식 사이트를 열어 주세요.",
  unsupported: "이 브라우저에서는 카메라를 사용할 수 없어요. 다른 브라우저에서 열거나 사진으로 포즈를 잡아 주세요.",
  denied: "카메라 사용이 차단됐어요. 브라우저의 사이트 설정에서 카메라 권한을 허용하고 다시 시도해 주세요.",
  notFound: "카메라를 찾을 수 없어요. 카메라 연결을 확인하거나 사진으로 포즈를 잡아 주세요.",
  busy: "카메라를 켤 수 없어요. 카메라를 사용하는 다른 앱이나 탭을 닫고 다시 시도해 주세요.",
  policy: "이 화면에서는 카메라 사용이 제한돼요. 브라우저에서 ToonStudio를 직접 열어 주세요.",
  accessFailed: "카메라를 켜지 못했어요. 브라우저의 카메라 권한을 확인하고 다시 시도해 주세요.",
  engineFailed: "추적 모델을 준비하지 못했어요. 인터넷 연결을 확인하고 다시 시도해 주세요.",
  previewUnopened: "카메라 미리보기를 열지 못했어요. 카메라를 다시 켜 주세요.",
  previewUnplayed: "카메라 미리보기를 재생하지 못했어요. 카메라를 다시 켜 주세요.",
  startFailed: "동작 인식을 시작하지 못했어요. 잠시 후 다시 시도해 주세요.",
}, {
  insecure: "The camera needs a secure connection. Open the official ToonStudio site in your browser.",
  unsupported: "This browser can’t use the camera. Try another browser or use a photo to pose your character.",
  denied: "Camera access is blocked. Allow camera access in your browser’s site settings and try again.",
  notFound: "No camera was found. Check the camera connection or use a photo to pose your character.",
  busy: "The camera can’t start. Close any other apps or tabs using it and try again.",
  policy: "Camera access is restricted here. Open ToonStudio directly in your browser.",
  accessFailed: "The camera couldn’t start. Check your browser’s camera permissions and try again.",
  engineFailed: "The tracking model couldn’t load. Check your internet connection and try again.",
  previewUnopened: "The camera preview couldn’t open. Turn the camera on again.",
  previewUnplayed: "The camera preview couldn’t play. Turn the camera on again.",
  startFailed: "Motion tracking couldn’t start. Try again in a moment.",
});

/** Keep warning glyphs in the accessible UI icon, not in translated notice text. */
export const webcamNotice = (...args: Parameters<typeof rawWebcamNotice>) =>
  rawWebcamNotice(...args).replace(/^\u26a0\uFE0F?\s*/u, "");
