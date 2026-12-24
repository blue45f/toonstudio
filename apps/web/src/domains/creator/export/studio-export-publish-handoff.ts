type DraftChoice = "include" | "exclude";

interface CapturedPages {
  pages: HTMLCanvasElement[];
  indices: number[];
  rangeLabel: string;
}

export async function prepareStudioExportPublishHandoff(input: {
  capture: (purpose: "publish", onDraftDecision: (choice: DraftChoice) => void) => Promise<CapturedPages>;
  title: string;
  sourceWorkId?: string | null;
  pageLabels: readonly string[];
  isCurrent: () => boolean;
}): Promise<{ href: string; count: number; rangeLabel: string } | null> {
  const selection: { draftChoice?: DraftChoice } = {};
  const captured = await input.capture("publish", (choice) => { selection.draftChoice = choice; });
  if (!input.isCurrent()) return null;
  if (selection.draftChoice !== "include" && selection.draftChoice !== "exclude") {
    throw new Error("초안 포함 여부가 확인되지 않았어요. 원고를 다시 준비해 주세요.");
  }
  const handoff = await import("../publishing/publish-handoff");
  if (!input.isCurrent()) return null;
  const record = await handoff.prepareStudioPublishHandoffFromCanvases({
    title: input.title, sourceWorkId: input.sourceWorkId, canvases: captured.pages, draftChoice: selection.draftChoice,
    pageNames: captured.indices.map((index) => input.pageLabels[index] ?? `page-${index + 1}`),
  });
  if (!input.isCurrent()) return null;
  return {
    href: handoff.studioPublishHandoffHref(record.id, record.sourceWorkId),
    count: captured.pages.length,
    rangeLabel: captured.rangeLabel,
  };
}
