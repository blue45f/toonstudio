/**
 * 인쇄 입고 기반 모델 (골격).
 *
 * 규격 정의와 검수(프리플라이트) 판정, 제출 패키지 목록만 다룬다.
 * 실제 입고 제출과 인쇄소 연동은 이 파일에 없다.
 */

export interface PrintSpec {
  readonly id: string;
  readonly label: string;
  /** 재단 크기(mm). */
  readonly trimWidthMm: number;
  readonly trimHeightMm: number;
  /** 도련(mm). 재단 밖으로 그림이 이어져야 하는 폭. */
  readonly bleedMm: number;
  readonly minDpi: number;
  readonly colorMode: "cmyk" | "rgb";
  /** 안쪽 여백 최소값(mm). 제본 쪽 글자가 묻히지 않게 한다. */
  readonly innerMarginMm: number;
}

export const PRINT_SPECS: readonly PrintSpec[] = [
  { id: "b5", label: "B5", trimWidthMm: 182, trimHeightMm: 257, bleedMm: 3, minDpi: 350, colorMode: "cmyk", innerMarginMm: 15 },
  { id: "a5", label: "A5", trimWidthMm: 148, trimHeightMm: 210, bleedMm: 3, minDpi: 350, colorMode: "cmyk", innerMarginMm: 12 },
  { id: "a4", label: "A4", trimWidthMm: 210, trimHeightMm: 297, bleedMm: 3, minDpi: 300, colorMode: "cmyk", innerMarginMm: 15 },
];

export interface PrintPageCheck {
  readonly pageNumber: number;
  readonly widthPx: number;
  readonly heightPx: number;
  readonly dpi: number;
  readonly colorMode: "cmyk" | "rgb";
  readonly hasBleed: boolean;
}

export type PrintIssueKind =
  | "dpi-too-low"
  | "color-mode-mismatch"
  | "bleed-missing"
  | "page-size-mismatch";

export interface PrintIssue {
  readonly pageNumber: number;
  readonly kind: PrintIssueKind;
  /** 무엇이 얼마나 모자란지 수치로 적는다. 자동 축소로 숨기지 않는다. */
  readonly detail: string;
}

const MM_PER_INCH = 25.4;

export function requiredPrintPixels(spec: PrintSpec): { readonly width: number; readonly height: number } {
  const widthMm = spec.trimWidthMm + spec.bleedMm * 2;
  const heightMm = spec.trimHeightMm + spec.bleedMm * 2;
  return {
    width: Math.ceil((widthMm / MM_PER_INCH) * spec.minDpi),
    height: Math.ceil((heightMm / MM_PER_INCH) * spec.minDpi),
  };
}

export function checkPrintPage(spec: PrintSpec, page: PrintPageCheck): readonly PrintIssue[] {
  const issues: PrintIssue[] = [];
  const required = requiredPrintPixels(spec);
  if (page.dpi < spec.minDpi) {
    issues.push({ pageNumber: page.pageNumber, kind: "dpi-too-low", detail: `${page.dpi}dpi < ${spec.minDpi}dpi` });
  }
  if (page.colorMode !== spec.colorMode) {
    issues.push({ pageNumber: page.pageNumber, kind: "color-mode-mismatch", detail: `${page.colorMode} != ${spec.colorMode}` });
  }
  if (!page.hasBleed) {
    issues.push({ pageNumber: page.pageNumber, kind: "bleed-missing", detail: `도련 ${spec.bleedMm}mm 없음` });
  }
  if (page.widthPx < required.width || page.heightPx < required.height) {
    issues.push({
      pageNumber: page.pageNumber,
      kind: "page-size-mismatch",
      detail: `${page.widthPx}x${page.heightPx}px < ${required.width}x${required.height}px`,
    });
  }
  return issues;
}

export interface PrintSubmissionPackage {
  readonly specId: string;
  readonly pageCount: number;
  readonly issues: readonly PrintIssue[];
  /** 검수를 통과해야만 제출 가능으로 표시한다. 제출 실행은 별도 결정이다. */
  readonly submittable: boolean;
}

export function buildPrintSubmissionPackage(
  spec: PrintSpec,
  pages: readonly PrintPageCheck[],
): PrintSubmissionPackage {
  const issues = pages.flatMap((page) => checkPrintPage(spec, page));
  return {
    specId: spec.id,
    pageCount: pages.length,
    issues,
    submittable: pages.length > 0 && issues.length === 0,
  };
}
