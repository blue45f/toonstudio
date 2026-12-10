export class StudioBg3dMaterialCaptureError extends Error {
  constructor() {
    super("편집 재질의 투명도·양면·와이어프레임을 깊이/노멀 패스에서 보존하는 기능은 준비 중이에요. 현재는 일반 컬러 이미지로 출력해 주세요.");
    this.name = "StudioBg3dMaterialCaptureError";
  }
}
