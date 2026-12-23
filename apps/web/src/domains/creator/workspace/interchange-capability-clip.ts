/**
 * CLIP STUDIO FORMAT(.clip)과 여러 쪽짜리 작품(.cmc) 교환 능력 정의.
 *
 * 레지스트리(`studio-interchange-capabilities.ts`)가 800줄 초과 기록 파일이라
 * 이 정의는 별도 파일에 두고 레지스트리는 한 줄로만 참조한다(소스 파일 크기 래칫).
 */
import type { StudioInterchangeCapabilityDefinition } from "../studio-interchange-capabilities";

const MiB = 1024 * 1024;

export const STUDIO_CLIP_INTERCHANGE_CAPABILITY_DEFINITION: StudioInterchangeCapabilityDefinition = {
  id: "clip",
  label: "CLIP STUDIO FORMAT",
  extensions: [".clip", ".cmc"],
  mime: ["application/octet-stream"],
  category: "document",
  import: "partial",
  export: "unsupported",
  roundTrip: "partial",
  lossModel: [
    "래스터·벡터·텍스트·색조 보정·채움 레이어를 편집 가능한 Studio 요소로 바꾸고, 3D·소재·키프레임은 그린 이미지로 가져옴",
    "레이어 효과(테두리·톤·텍스처·수채 경계·선 추출)와 질감이 있는 획은 보이는 모양 그대로 이미지로 가져와 따로 고칠 수 없음",
    "일부 합성 모드·글꼴·글자 꾸밈(밑줄·윤곽선 등) 같은 세부 설정은 근사하거나 생략하고 손실 미리보기에서 확인",
    "원본 .clip 파일은 프로젝트에 보관하지 않음(CSP에서 다시 열려면 원본을 따로 보관)",
  ],
  runtimeRequirement: [
    "@sqlite.org/sqlite-wasm lazy chunk",
    "Canvas 2D",
    "공통 손실 미리보기",
  ],
  sizeBudget: {
    maxFileBytes: 1_073_741_824,
    maxDecodedBytes: 128 * MiB,
    notes: "청크형 SQLite 코덱 한도(레이어 20,000개·캔버스 한 변 262,144px)를 따르고, 영구 프로젝트 포함 자산은 모바일 64MiB·데스크톱 128MiB로 제한",
  },
  status: "partial",
  notes: [
    "여러 쪽짜리 작품은 작품 파일(.cmc)과 같은 폴더의 .clip을 함께 고르면 작품의 차례대로 새 페이지로 가져옵니다.",
    "가져오기는 레이어 순서·좌표·유효 opacity/visibility·지원 blend mode·마스크를 보존합니다.",
    "중첩 폴더는 ORA와 같이 ‘상위 / 하위’ 경로명의 Studio 그룹 하나로 합쳐져요.",
    "가져온 모습은 CELSYS 공식 샘플 파일에 저장된 미리보기와 대조했습니다. 원본에 쓴 글꼴이 없으면 글자 모양이 달라집니다.",
  ],
  recommendedBridge: ["PSD", "PNG", "SVG"],
  proprietary: true,
};
