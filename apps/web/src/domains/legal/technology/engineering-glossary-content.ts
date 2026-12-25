import { BASE_GLOSSARY } from "./engineering-glossary-core-entries";
import { ENGINEERING_GLOSSARY_MORE } from "./engineering-glossary-more";
import type { LocalizedText } from "./engineering-story-content";

const t = (ko: string, en: string): LocalizedText => ({ ko, en });

export type GlossaryCategoryId =
  | "brush"
  | "web"
  | "spatial"
  | "collab"
  | "sound"
  | "ai"
  | "craft"
  | "input"
  | "data"
  | "oss";

export interface GlossaryCategory {
  readonly id: GlossaryCategoryId;
  readonly label: LocalizedText;
  readonly hint: LocalizedText;
}

export const GLOSSARY_CATEGORIES: readonly GlossaryCategory[] = [
  {
    id: "brush",
    label: t("브러시 · 렌더링", "Brush · Rendering"),
    hint: t("펜의 움직임이 화면의 선이 되기까지", "From pen movement to pixels"),
  },
  {
    id: "web",
    label: t("웹 플랫폼", "Web platform"),
    hint: t("브라우저의 한계를 넘는 방법", "Pushing past browser limits"),
  },
  {
    id: "spatial",
    label: t("3D · 공간", "3D · Space"),
    hint: t("입체 장면과 캐릭터", "Scenes and characters in 3D"),
  },
  {
    id: "collab",
    label: t("협업 · 연결", "Collaboration · Connectivity"),
    hint: t("함께 작업하고 밖에 공유하기", "Working together and sharing out"),
  },
  {
    id: "sound",
    label: t("사운드 · 모션", "Sound · Motion"),
    hint: t("들리는 분위기와 움직이는 설명", "Atmosphere you hear, explanations that move"),
  },
  {
    id: "ai",
    label: t("AI", "AI"),
    hint: t("기계가 돕고 사람이 정하는 일", "Machines propose, humans decide"),
  },
  {
    id: "craft",
    label: t("개발 문화 · 배포", "Craft · Delivery"),
    hint: t("팀이 코드를 다루는 방식", "How the team treats code"),
  },
  {
    id: "input",
    label: t("입력 · 상호작용", "Input · Interaction"),
    hint: t("손과 키보드의 움직임이 동작이 되기까지", "From hand and keyboard to action"),
  },
  {
    id: "data",
    label: t("저장 · 백엔드 · 보안", "Data · Backend · Security"),
    hint: t("작품이 안전하게 남고 오가는 방법", "How work is stored safely and moves around"),
  },
  {
    id: "oss",
    label: t("오픈소스 · Open API", "Open source · Open APIs"),
    hint: t("남의 코드와 데이터를 안전하게 쓰는 법", "Using others' code and data safely"),
  },
];

export interface GlossaryTerm {
  readonly id: string;
  readonly category: GlossaryCategoryId;
  readonly term: LocalizedText;
  /** 한 줄 정의 — 사전처럼 짧게 */
  readonly definition: LocalizedText;
  /** 쉬운 비유 — 청중이 바로 그릴 수 있는 그림 */
  readonly analogy: LocalizedText;
  /** 툰스튜디오에서는 — 실제 파일·숫자·선택 이야기 */
  readonly inToonstudio: LocalizedText;
  /** 더 읽을 챕터 id */
  readonly chapters: readonly string[];
  /** 같은 대상을 깊게 설명하는 기술 도감 카드 id(실제로 있는 카드만 — 테스트가 확인) */
  readonly atlasIds?: readonly string[];
}

/**
 * 발표 Q&A 방어용 기술 용어집.
 * 규칙: 정의는 한 줄, 비유는 일상 사물, "툰스튜디오에서는"은 실제 파일명·숫자·선택 이유.
 * 지어낸 내용은 넣지 않는다 — inToonstudio는 코드에서 확인된 것만.
 */
/** 기본 용어 + 확장 용어(engineering-glossary-more.ts)를 한 목록으로 합친다. */
export const ENGINEERING_GLOSSARY: readonly GlossaryTerm[] = [...BASE_GLOSSARY, ...ENGINEERING_GLOSSARY_MORE];

export const GLOSSARY_TERM_COUNT = ENGINEERING_GLOSSARY.length;
