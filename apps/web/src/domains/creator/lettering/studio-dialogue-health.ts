/**
 * 대사량 예산과 원치 않는 문자 점검.
 *
 * 페이지당 글자 수 기준은 절대 규칙이 아니라 호흡을 가늠하는 예산이다.
 * 기준을 넘었다고 저장을 막지 않고, 어느 페이지·대사가 무거운지만 보여 준다.
 * 보이지 않는 문자(너비 없는 문자·제어 문자·깨진 문자)는 식자 사고로 이어져 따로 센다.
 */

export interface DialogueHealthItem {
  readonly id: string;
  readonly pageId: string;
  readonly pageIndex: number;
  readonly text: string;
  readonly textColor?: string;
  readonly backgroundColor?: string;
}

export type DialogueHealthIssueKind =
  | "empty"
  | "item-too-long"
  | "page-over-budget"
  | "unwanted-character"
  | "double-space"
  | "trailing-space"
  | "low-contrast";

export interface DialogueHealthIssue {
  readonly kind: DialogueHealthIssueKind;
  readonly itemId: string | null;
  readonly pageIndex: number;
  readonly messageKo: string;
  readonly messageEn: string;
}

export interface DialoguePageBudget {
  readonly pageId: string;
  readonly pageIndex: number;
  readonly itemCount: number;
  readonly charCount: number;
  /** 예산 대비 비율. 1을 넘으면 예산 초과다. */
  readonly budgetRatio: number;
}

export interface DialogueHealthReport {
  readonly totalItems: number;
  readonly totalChars: number;
  readonly pageCharBudget: number;
  readonly pages: readonly DialoguePageBudget[];
  readonly issues: readonly DialogueHealthIssue[];
}

function hasUnwantedCharacter(text: string): boolean {
  // 너비 없는 문자, BOM, 깨진 문자, 줄바꿈·탭을 뺀 제어 문자
  for (const character of text) {
    const code = character.codePointAt(0) ?? 0;
    if (
      (code >= 0x200b && code <= 0x200d) ||
      code === 0xfeff ||
      code === 0xfffd ||
      code === 0x7f ||
      (code < 0x20 && code !== 0x09 && code !== 0x0a && code !== 0x0d)
    ) {
      return true;
    }
  }
  return false;
}

function parseHexColor(value: string | undefined): [number, number, number] | null {
  if (!value) return null;
  const match = /^#([0-9a-f]{3}|[0-9a-f]{6})$/iu.exec(value.trim());
  if (!match?.[1]) return null;
  const hex = match[1].length === 3
    ? [...match[1]].map((digit) => digit + digit).join("")
    : match[1];
  return [
    Number.parseInt(hex.slice(0, 2), 16),
    Number.parseInt(hex.slice(2, 4), 16),
    Number.parseInt(hex.slice(4, 6), 16),
  ];
}

function relativeLuminance([red, green, blue]: [number, number, number]): number {
  const channel = (value: number) => {
    const ratio = value / 255;
    return ratio <= 0.03928 ? ratio / 12.92 : ((ratio + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * channel(red) + 0.7152 * channel(green) + 0.0722 * channel(blue);
}

/** 글자색과 말풍선 배경색의 대비 비율. 색을 읽을 수 없으면 null이다. */
export function dialogueContrastRatio(
  textColor: string | undefined,
  backgroundColor: string | undefined,
): number | null {
  const text = parseHexColor(textColor);
  const background = parseHexColor(backgroundColor);
  if (!text || !background) return null;
  const lighter = Math.max(relativeLuminance(text), relativeLuminance(background));
  const darker = Math.min(relativeLuminance(text), relativeLuminance(background));
  return (lighter + 0.05) / (darker + 0.05);
}

export function analyzeDialogueHealth(
  items: readonly DialogueHealthItem[],
  options: {
    readonly pageCharBudget?: number;
    readonly itemCharBudget?: number;
  } = {},
): DialogueHealthReport {
  const pageCharBudget = Math.max(1, Math.round(options.pageCharBudget ?? 900));
  const itemCharBudget = Math.max(1, Math.round(options.itemCharBudget ?? 180));
  const issues: DialogueHealthIssue[] = [];
  const pageMap = new Map<string, DialoguePageBudget & { charCount: number; itemCount: number }>();

  for (const item of items) {
    const text = typeof item.text === "string" ? item.text : "";
    const charCount = [...text.replace(/\s/gu, "")].length;
    const page = pageMap.get(item.pageId) ?? {
      pageId: item.pageId,
      pageIndex: item.pageIndex,
      itemCount: 0,
      charCount: 0,
      budgetRatio: 0,
    };
    page.itemCount += 1;
    page.charCount += charCount;
    pageMap.set(item.pageId, page);

    if (!text.trim()) {
      issues.push({
        kind: "empty",
        itemId: item.id,
        pageIndex: item.pageIndex,
        messageKo: `${item.pageIndex + 1}페이지에 빈 대사가 있어요.`,
        messageEn: `Page ${item.pageIndex + 1} has an empty line.`,
      });
    }
    if (charCount > itemCharBudget) {
      issues.push({
        kind: "item-too-long",
        itemId: item.id,
        pageIndex: item.pageIndex,
        messageKo: `${item.pageIndex + 1}페이지 대사 하나가 ${charCount}자로 길어요. 나누는 편이 읽기 쉬워요.`,
        messageEn: `A line on page ${item.pageIndex + 1} is ${charCount} characters long. Splitting it reads easier.`,
      });
    }
    if (hasUnwantedCharacter(text)) {
      issues.push({
        kind: "unwanted-character",
        itemId: item.id,
        pageIndex: item.pageIndex,
        messageKo: `${item.pageIndex + 1}페이지 대사에 보이지 않는 문자가 섞여 있어요.`,
        messageEn: `A line on page ${item.pageIndex + 1} contains invisible characters.`,
      });
    }
    if (/ {2,}/u.test(text)) {
      issues.push({
        kind: "double-space",
        itemId: item.id,
        pageIndex: item.pageIndex,
        messageKo: `${item.pageIndex + 1}페이지 대사에 띄어쓰기가 겹친 곳이 있어요.`,
        messageEn: `A line on page ${item.pageIndex + 1} has doubled spaces.`,
      });
    }
    const contrast = dialogueContrastRatio(item.textColor, item.backgroundColor);
    if (contrast !== null && contrast < 4.5) {
      issues.push({
        kind: "low-contrast",
        itemId: item.id,
        pageIndex: item.pageIndex,
        messageKo: `${item.pageIndex + 1}페이지 말풍선 글자 대비가 ${contrast.toFixed(1)}:1로 낮아요. 4.5:1 이상이면 읽기 편해요.`,
        messageEn: `Balloon text contrast on page ${item.pageIndex + 1} is low at ${contrast.toFixed(1)}:1. Aim for at least 4.5:1.`,
      });
    }
    if (/[ \t]+\n|\n[ \t]+|[ \t]+$/mu.test(text)) {
      issues.push({
        kind: "trailing-space",
        itemId: item.id,
        pageIndex: item.pageIndex,
        messageKo: `${item.pageIndex + 1}페이지 대사 줄 끝에 공백이 남아 있어요.`,
        messageEn: `A line on page ${item.pageIndex + 1} has trailing spaces.`,
      });
    }
  }

  const pages = [...pageMap.values()]
    .sort((a, b) => a.pageIndex - b.pageIndex)
    .map((page) => ({ ...page, budgetRatio: page.charCount / pageCharBudget }));
  // 페이지 예산 초과는 개별 대사 지적보다 먼저 보여준다. 목록을 잘라 보여주는
  // 화면에서 뒤에 붙이면 정작 페이지 단위 문제가 가려지기 때문이다.
  const pageIssues: DialogueHealthIssue[] = [];
  for (const page of pages) {
    if (page.budgetRatio > 1) {
      pageIssues.push({
        kind: "page-over-budget",
        itemId: null,
        pageIndex: page.pageIndex,
        messageKo: `${page.pageIndex + 1}페이지 대사량이 예산의 ${Math.round(page.budgetRatio * 100)}%예요.`,
        messageEn: `Page ${page.pageIndex + 1} dialogue is at ${Math.round(page.budgetRatio * 100)}% of budget.`,
      });
    }
  }
  issues.unshift(...pageIssues);

  return {
    totalItems: items.length,
    totalChars: pages.reduce((sum, page) => sum + page.charCount, 0),
    pageCharBudget,
    pages,
    issues,
  };
}
