/**
 * 기기 안 만화 글자 인식(검출 → 인식 → 지우기·식자)이 모듈 사이에서 주고받는 공유 계약.
 *
 * 이 파일은 타입·오류·상한만 둔다(런타임·자산·브라우저 API를 모른다). 좌표는 모두 원본 그림의 자연
 * 픽셀이다. 페이지 좌표로 옮기는 일은 studio-comic-ocr-geometry.ts가 맡는다.
 */

/** 원본 그림(자연 픽셀) 좌표의 상자. 항상 x1 <= x2, y1 <= y2. */
export interface StudioComicOcrBox {
  readonly x1: number;
  readonly y1: number;
  readonly x2: number;
  readonly y2: number;
}

/** 검출기 클래스: 0 = 말풍선, 1 = 말풍선 안 글자, 2 = 말풍선 밖 글자. */
export type StudioComicOcrLabel = "bubble" | "text_bubble" | "text_free";

/** 검출 하나. box는 원본 그림(자연 픽셀) 좌표다. */
export interface StudioComicOcrDetection {
  readonly label: StudioComicOcrLabel;
  readonly box: StudioComicOcrBox;
  readonly score: number;
}

/** 검출 조각: 자연 좌표의 정수 영역. 검출기 입력은 이 영역을 640×640으로 늘이거나 줄인 그림이다. */
export interface StudioComicOcrSlice {
  readonly index: number;
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

/** 글자 덩어리 종류: 말풍선 안 글자인지, 말풍선 밖(그림 위) 글자인지. */
export type StudioComicOcrBlockKind = "bubble-text" | "free-text";

/** 인식 전 글자 덩어리 배치 계획. */
export interface StudioComicOcrBlockPlan {
  /** 읽기 순서 식별자 "b1", "b2", … */
  readonly id: string;
  readonly kind: StudioComicOcrBlockKind;
  /** 이 덩어리의 글자 상자들을 모두 덮는 합집합 상자. */
  readonly textBox: StudioComicOcrBox;
  /** 합친 글자 상자들(위에서 아래 순서). */
  readonly textBoxes: readonly StudioComicOcrBox[];
  /** kind가 "bubble-text"일 때의 말풍선 상자. */
  readonly container?: StudioComicOcrBox;
  /** 0부터 세는 읽기 순서. */
  readonly order: number;
}

/** 0~255 채널 값의 RGB 색. */
export interface StudioComicOcrRgb {
  readonly r: number;
  readonly g: number;
  readonly b: number;
}

/** 글자 덩어리 주변의 배경색·잉크색 추정. */
export interface StudioComicOcrColors {
  /** Otsu 다수 쪽(배경) 픽셀의 채널별 중앙값. */
  readonly background: StudioComicOcrRgb;
  /** Otsu 소수 쪽(잉크) 픽셀의 채널별 중앙값. */
  readonly ink: StudioComicOcrRgb;
  /**
   * 배경 휘도의 중앙값 절대 편차(0~255). 12보다 크면 질감 있는 배경(스크린톤·그라데이션)으로 보고
   * 단색 채우기 대신 내용 인식 채우기를 쓴다.
   */
  readonly backgroundSpread: number;
  /**
   * 잉크에서 2px보다 먼 배경 픽셀의 |휘도 − 중앙값| 95번째 백분위수(0~255). 옅은 스크린톤·광택처럼 배경의 절반
   * 넘게가 종이색이라 편차가 0으로 나오는 잔무늬를 잡는다(estimateStudioComicOcrColors가 채운다).
   */
  readonly backgroundTexture?: number;
  /**
   * 영역 바깥 3px 띠의 배경 휘도 중앙값 차이 max(|위 − 아래|, |왼쪽 − 오른쪽|)(0~255). 부드러운 그라데이션을 잡는다.
   */
  readonly backgroundSlope?: number;
}

/** 인식한 글줄 하나. box는 자연 좌표, confidence는 0~1. */
export interface StudioComicOcrLine {
  readonly box: StudioComicOcrBox;
  readonly text: string;
  readonly confidence: number;
}

/** 인식까지 마친 글자 덩어리. */
export interface StudioComicOcrBlock extends StudioComicOcrBlockPlan {
  readonly lines: readonly StudioComicOcrLine[];
  /** 정규화한 줄 글자를 "\n"으로 이은 글. */
  readonly text: string;
  /** 줄 신뢰도의 최솟값. */
  readonly confidence: number;
  /** 줄 높이의 중앙값(자연 픽셀). */
  readonly lineHeight: number;
  readonly colors: StudioComicOcrColors;
}

/** 한 번 읽기의 통계. 시간은 밀리초. */
export interface StudioComicOcrStats {
  readonly slices: number;
  readonly lines: number;
  readonly detectMs: number;
  readonly recognizeMs: number;
  readonly totalMs: number;
}

/** 그림 하나를 읽은 결과. */
export interface StudioComicOcrResult {
  /** 읽은 그림의 자연 너비(px). */
  readonly width: number;
  /** 읽은 그림의 자연 높이(px). */
  readonly height: number;
  readonly blocks: readonly StudioComicOcrBlock[];
  /** 찾은 말풍선 수. */
  readonly bubbles: number;
  /** 세로쓰기로 보고 건너뛴 글자 상자 수. */
  readonly skippedVertical: number;
  /** 읽을 글자가 없어 버린 덩어리 수. */
  readonly skippedEmpty: number;
  readonly stats: StudioComicOcrStats;
}

/** 읽기 진행 상태: 모델 준비 → 말풍선 찾기(조각 단위) → 글자 읽기(줄 단위). */
export type StudioComicOcrProgress =
  | { readonly phase: "loading" }
  | { readonly phase: "detect"; readonly done: number; readonly total: number }
  | { readonly phase: "read"; readonly done: number; readonly total: number };

/** 오류 사유. 사용자 문구 키는 `studio.dialogueOcr.error.<code>`다. */
export type StudioComicOcrErrorCode =
  | "notImage"
  | "rotated"
  | "skewed"
  | "animated"
  | "adjustment"
  | "masked"
  | "locked"
  | "hidden"
  | "clipped"
  | "capture3d"
  | "masterEdit"
  | "tooLargeRead"
  | "tooLargeErase"
  | "unreadable"
  | "modelLoad"
  | "modelIntegrity"
  | "inference"
  | "tooLong"
  | "noText"
  /** 팀 문서의 공유 에셋 원본(work-asset://)이라 그림을 읽거나 픽셀을 바꿀 수 없다. */
  | "teamAsset"
  /** 연결된 3D 패스 원본(studio-opfs-cas:·bg3d-lt-artifact:)이라 브라우저로 읽거나 픽셀을 바꿀 수 없다. */
  | "linked3d"
  /** 기기 메모리가 모자라 큰 캔버스를 만들지 못했다. */
  | "memory"
  /** 지운 그림을 저장(인코딩)하지 못했다. */
  | "encode";

// 유니언에 사유를 더하고 여기를 빠뜨리면(또는 없는 사유를 적으면) 타입 오류가 난다.
const ERROR_CODE_FLAGS = {
  notImage: true,
  rotated: true,
  skewed: true,
  animated: true,
  adjustment: true,
  masked: true,
  locked: true,
  hidden: true,
  clipped: true,
  capture3d: true,
  masterEdit: true,
  tooLargeRead: true,
  tooLargeErase: true,
  unreadable: true,
  modelLoad: true,
  modelIntegrity: true,
  inference: true,
  tooLong: true,
  noText: true,
  teamAsset: true,
  linked3d: true,
  memory: true,
  encode: true,
} as const satisfies Readonly<Record<StudioComicOcrErrorCode, true>>;

function isKnownErrorCode(value: string): value is StudioComicOcrErrorCode {
  return Object.prototype.hasOwnProperty.call(ERROR_CODE_FLAGS, value);
}

/** 모든 오류 사유(문구 키 점검용). 순서는 위 유니언과 같다. */
export const STUDIO_COMIC_OCR_ERROR_CODES: readonly StudioComicOcrErrorCode[] = Object.freeze(
  Object.keys(ERROR_CODE_FLAGS).filter(isKnownErrorCode),
);

/** 사용자에게 사유별 문구로 보여 줄 글자 인식 오류. */
export class StudioComicOcrError extends Error {
  readonly code: StudioComicOcrErrorCode;
  /** 문구 틀에 채울 값(예: `{ pixels, limit }`). */
  readonly detail: Readonly<Record<string, number>>;

  constructor(code: StudioComicOcrErrorCode, detail: Readonly<Record<string, number>> = {}) {
    super("comic-ocr:" + code);
    this.name = "StudioComicOcrError";
    this.code = code;
    this.detail = detail;
  }
}

/**
 * 글자 인식 오류인지 확인한다. 같은 클래스의 인스턴스가 아니어도(모듈이 두 번 실린 경우 등) 이름과
 * 알려진 사유·detail 모양이 맞으면 같은 오류로 본다.
 */
export function isStudioComicOcrError(value: unknown): value is StudioComicOcrError {
  if (value instanceof StudioComicOcrError) return true;
  if (!(value instanceof Error) || value.name !== "StudioComicOcrError") return false;
  const code: unknown = Reflect.get(value, "code");
  const detail: unknown = Reflect.get(value, "detail");
  return typeof code === "string" && isKnownErrorCode(code) && typeof detail === "object" && detail !== null;
}

/** 읽기·지우기 상한과 모델 입력 크기, 문턱값. */
export const STUDIO_COMIC_OCR_LIMITS = {
  /** 읽을 수 있는 그림의 최대 자연 픽셀 수(조각 단위로 그리므로 전체 캔버스는 필요 없다). */
  readMaxPixels: 33_554_432,
  /** 지울 수 있는 그림의 최대 자연 픽셀 수(4096², iOS 캔버스 면적 한도). */
  eraseMaxPixels: 16_777_216,
  /** 그림 하나에서 검출할 최대 조각 수. */
  maxSlices: 40,
  /** 그림 하나에서 읽을 최대 줄 수. */
  maxLines: 600,
  /** 검출기 입력 한 변(px). */
  detectorSize: 640,
  /** 인식기 입력 높이(px). */
  lineHeight: 48,
  /** 인식기 입력 최대 너비(px). */
  lineMaxWidth: 640,
  /** 이 점수보다 낮은 검출은 버린다. */
  detectScoreThreshold: 0.3,
  /** 이 신뢰도보다 낮은 줄은 버린다. */
  minLineConfidence: 0.2,
  /** 이 신뢰도보다 낮은 덩어리는 "원문을 꼭 확인하세요"로 표시한다. */
  lowConfidence: 0.6,
  /** 배경 휘도 편차가 이 값보다 크면 질감 있는 배경으로 본다. */
  texturedSpread: 12,
} as const;
