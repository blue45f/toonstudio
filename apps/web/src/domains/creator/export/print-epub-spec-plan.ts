/**
 * 인쇄·EPUB·동인지 입고 규격 골격. 확인하지 못한 규격은 숫자로 적지
 * 않고 확인 필요로 표시한다. 출고 검사는 입력이 있을 때만 판정하고,
 * 없으면 통과로 바꾸지 않는다.
 */

export type PrintEpubPresetId = "print-book" | "epub" | "doujinshi-intake";

export interface PrintEpubPreset {
  readonly id: PrintEpubPresetId;
  readonly labelKo: string;
  /** 판형·입고 규격. 확인 전이면 null. */
  readonly trimLabelKo: string | null;
  readonly specStatus: "needs-confirmation";
  readonly noteKo: string;
}

export const PRINT_EPUB_PRESETS: readonly PrintEpubPreset[] = [
  {
    id: "print-book", labelKo: "단행본 인쇄", trimLabelKo: null,
    specStatus: "needs-confirmation",
    noteKo: "인쇄소 판형·도련·색상 규격을 확인한 뒤 확정해요.",
  },
  {
    id: "epub", labelKo: "EPUB", trimLabelKo: null,
    specStatus: "needs-confirmation",
    noteKo: "고정 레이아웃과 이미지 대체 텍스트 기준을 확인해요.",
  },
  {
    id: "doujinshi-intake", labelKo: "동인지 입고", trimLabelKo: null,
    specStatus: "needs-confirmation",
    noteKo: "입고처 페이지 수·판형·파일 규격을 확인해요.",
  },
];

export type PrintEpubCheckStatus = "pass" | "warn" | "needs-confirmation";

export interface PrintEpubCheck {
  readonly id: string;
  readonly labelKo: string;
  readonly status: PrintEpubCheckStatus;
  readonly noteKo: string;
}

export function buildPrintEpubChecks(input: {
  readonly presetId: PrintEpubPresetId;
  readonly pageSizesConsistent?: boolean | null;
  readonly hasBleed?: boolean | null;
  readonly colorMode?: "rgb" | "cmyk" | null;
  readonly fontsEmbedded?: boolean | null;
  readonly hasImageAltText?: boolean | null;
}): readonly PrintEpubCheck[] {
  const unknown = (
    id: string, labelKo: string, value: boolean | null | undefined,
    passNoteKo: string, warnNoteKo: string,
  ): PrintEpubCheck => ({
    id, labelKo,
    status: value == null ? "needs-confirmation" : value ? "pass" : "warn",
    noteKo: value == null ? "아직 확인하지 않았어요." : value ? passNoteKo : warnNoteKo,
  });
  const checks: PrintEpubCheck[] = [
    unknown("page-size", "페이지 크기 일치", input.pageSizesConsistent,
      "모든 페이지 크기가 같아요.", "페이지 크기가 서로 달라요."),
    {
      id: "spec", labelKo: "입고·인쇄 규격",
      status: "needs-confirmation",
      noteKo: "규격을 확인하기 전에는 확정값으로 표시하지 않아요.",
    },
  ];
  if (input.presetId === "epub") {
    checks.push(unknown("alt-text", "이미지 대체 텍스트", input.hasImageAltText,
      "대체 텍스트가 있어요.", "대체 텍스트가 비어 있어요."));
  } else {
    checks.push(unknown("bleed", "도련(바깥 여백)", input.hasBleed,
      "재단선 밖까지 채웠어요.", "재단하면 흰 테두리가 남을 수 있어요."));
    checks.push({
      id: "color", labelKo: "색상 모드",
      status: input.colorMode == null
        ? "needs-confirmation"
        : input.colorMode === "cmyk" ? "pass" : "warn",
      noteKo: input.colorMode == null
        ? "아직 확인하지 않았어요."
        : input.colorMode === "cmyk"
          ? "인쇄용 색상이에요."
          : "화면용 색상이라 인쇄 색이 달라질 수 있어요.",
    });
    checks.push(unknown("fonts", "글꼴 포함", input.fontsEmbedded,
      "글꼴이 파일에 포함됐어요.", "글꼴이 빠지면 다른 글꼴로 보일 수 있어요."));
  }
  return checks;
}
