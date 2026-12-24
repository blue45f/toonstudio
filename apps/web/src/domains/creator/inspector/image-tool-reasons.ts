/** 이미지 도구가 막힌 까닭의 영어 짝. 한국어는 편집기가 만들고, 첫 화면이 부르는 코드를 늘리지 않도록 보여 주는 자리에서만 옮긴다. */
const REASONS_EN: Readonly<Record<string, string>> = {
  // workspace/linked-3d-raster-edit-policy.ts · project/work-asset-edit-guard.ts
  "연결된 3D 선화는 원본 Scene과 패스 영수증이 함께 관리돼요. 픽셀을 직접 바꾸려면 편집 가능한 정적 복사본을 먼저 만들어 주세요.":
    "This line art stays linked to its 3D scene. To edit its pixels, make an editable copy first.",
  "6패스 원본은 장면·역할·봉인 영수증과 함께 관리돼요. 픽셀을 바꾸려면 편집 가능한 정적 복사본을 먼저 만드세요.":
    "This 3D render stays linked to its scene. To edit its pixels, make an editable copy first.",
  "팀 소재 원본은 안전하게 버전을 바꿀 수 있을 때까지 픽셀을 직접 바꾸는 편집을 쓸 수 없어요. 배치나 필터처럼 원본을 건드리지 않는 편집을 써 주세요.":
    "Pixels of a shared team asset can't be edited yet. Use edits that leave the original alone, such as moving it or adding filters.",
  // layer/studio-layer-lift-disabled-reason.ts
  "저장된 팀 원고에 소재를 함께 저장하는 기능은 아직 연결하고 있어요. 지금 베타는 새 로컬 원고에서 쓸 수 있어요.":
    "This beta doesn't work in saved team projects yet. You can use it in a new project on this device.",
  "작업면 검토 잠금을 해제한 뒤 레이어를 복원하세요.": "Unlock the page under review first.",
  "현재 베타는 페이지 이미지 레이어에서만 사용할 수 있어요. 마스터 편집을 종료해 주세요.": "This beta works only on page images. Leave master editing first.",
  "타임라인 재생을 멈춘 뒤 레이어를 복원하세요.": "Stop the timeline first.",
  "타임랩스 캡처가 끝난 뒤 레이어를 복원하세요.": "Wait for the time-lapse capture to finish.",
  "저장이 끝난 뒤 레이어를 복원하세요.": "Wait for saving to finish.",
  // layer/studio-layer-lift-availability.ts
  "레이어로 분리할 이미지 하나를 선택해 주세요.": "Select one image to split into layers.",
  "첫 베타에서는 이미지 레이어 하나만 분리할 수 있어요.": "This beta splits one image layer at a time.",
  "선택한 레이어를 현재 페이지에서 찾을 수 없어요.": "The selected layer isn't on this page.",
  "같은 ID의 레이어가 둘 이상 있어 안전하게 원본을 고를 수 없어요.": "Two layers share an ID, so the original can't be picked safely.",
  "첫 베타에서는 정적 이미지 레이어만 분리할 수 있어요.": "This beta splits still image layers only.",
  "선택 이미지의 ID가 의미 레이어 분리 계약에 맞지 않아요.": "This image can't be split into layers.",
  "숨긴 이미지 레이어는 표시한 뒤 분리해 주세요.": "Show the hidden image layer first.",
  "잠긴 이미지 레이어는 잠금을 해제한 뒤 분리해 주세요.": "Unlock the image layer first.",
  "그룹에 속한 이미지는 그룹에서 꺼낸 뒤 분리해 주세요.": "Take the image out of its group first.",
  "클리핑 관계가 있는 이미지는 먼저 평탄화한 뒤 분리해 주세요.": "Flatten the clipped image first.",
  "레이어·필터 마스크가 있는 이미지는 마스크 외형 일치 지원 후 분리할 수 있어요.": "Images with a layer or filter mask can't be split yet.",
  "애니메이션 이미지와 GIF는 현재 한 장의 의미 레이어로 분리할 수 없어요.": "Animated images and GIFs can't be split yet.",
  "재편집 가능한 3D·VRM 장면 이미지는 먼저 래스터 복사본을 만들어 주세요.": "Make an image copy of the 3D scene first.",
  "레이어 불투명도가 100%인 이미지부터 분리할 수 있어요.": "Set the layer's opacity to 100% first.",
  "혼합 모드가 보통인 이미지부터 분리할 수 있어요.": "Set the layer's blend mode to Normal first.",
  "그림자·둥근 모서리 레이어 스타일은 먼저 평탄화한 뒤 분리해 주세요.": "Flatten the shadow and rounded corners first.",
  "이미지의 위치, 크기, 회전, 반전, 기울기 값이 올바르지 않아요.": "The image's position, size, rotation, flip, or slant isn't valid.",
  "선택 이미지의 표시 해상도가 의미 레이어 분리 안전 한도를 넘어요.": "The image is too large to split safely.",
  "PNG, JPEG, WebP 정적 이미지부터 의미 레이어로 분리할 수 있어요.": "Only still PNG, JPEG, and WebP images can be split.",
  "선택 이미지의 읽을 수 있는 원본을 아직 준비하지 못했어요.": "The image is still loading.",
  "현재 이미지 상태를 안전하게 고정할 수 없어 분리를 시작하지 않았어요.": "The image changed just now, so splitting didn't start. Try again.",
};

const HANGUL = /[가-힣]/u;

/** 화면 언어로 보여 줄 까닭. 짝이 없는 한국어 까닭은 영어 화면에서 할 일로 바꾼다. */
export function imageToolReason(reason: string | null | undefined, korean: boolean): string | null {
  if (!reason) return null;
  if (korean || !HANGUL.test(reason)) return reason;
  return REASONS_EN[reason] ?? "This isn't available right now. Check that the layer and the page are unlocked, then try again.";
}
