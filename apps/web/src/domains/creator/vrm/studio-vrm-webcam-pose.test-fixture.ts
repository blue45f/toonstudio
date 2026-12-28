import { afterEach, beforeEach, vi } from "vitest";

// 웹캠을 켜도 인식 엔진과 카메라는 열지 않는다. 추적 값은 시험이 직접 넣는다.
vi.mock("./studio-vrm-webcam-tracking", async (importOriginal) => ({
  ...await importOriginal<object>(),
  initFaceLandmarker: () => new Promise(() => {}),
  initPoseLandmarker: () => new Promise(() => {}),
}));

const mediaDevices = Object.getOwnPropertyDescriptor(navigator, "mediaDevices");
beforeEach(() => {
  vi.stubGlobal("isSecureContext", true);
  Object.defineProperty(navigator, "mediaDevices", { configurable: true, value: { getUserMedia: vi.fn() } });
});

afterEach(() => {
  if (mediaDevices) Object.defineProperty(navigator, "mediaDevices", mediaDevices);
  else Reflect.deleteProperty(navigator, "mediaDevices");
  vi.unstubAllGlobals();
});
