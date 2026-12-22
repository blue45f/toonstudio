import { act, fireEvent, screen, within } from "@testing-library/react";
import { vi } from "vitest";

/** 한 줄 접기를 펴고, 처음 펼 때 불러오는 안쪽 화면까지 기다린다. */
export async function openProductionFold(target: string | HTMLElement): Promise<HTMLElement> {
  const element = typeof target === "string" ? await screen.findByTestId(target) : target;
  if (!(element instanceof HTMLDetailsElement)) throw new Error("접기가 아니에요");
  const summary = element.querySelector("summary");
  if (!summary) throw new Error("접기 이름표가 없어요");
  if (!element.open) fireEvent.click(summary);
  await act(async () => { await vi.dynamicImportSettled(); });
  return element;
}

/** 이름표로 접기를 찾는다. */
export function productionFold(label: string, scope: HTMLElement = document.body): HTMLDetailsElement {
  const fold = [...scope.querySelectorAll<HTMLDetailsElement>("details[data-production-fold]")]
    .find((entry) => entry.querySelector("summary > span")?.textContent === label);
  if (!fold) throw new Error(`"${label}" 접기가 없어요`);
  return fold;
}

/** 작품 머리의 ⋯에서 항목을 고르고, 열리는 판을 기다린다. */
export async function openProjectMenuDialog(name: string): Promise<HTMLElement> {
  fireEvent.keyDown(screen.getByRole("button", { name: "작품 메뉴" }), { key: "Enter" });
  fireEvent.click(screen.getByRole("menuitem", { name }));
  return screen.findByRole("dialog", { name });
}

export function closeProductionDialog(dialog: HTMLElement): void {
  fireEvent.click(within(dialog).getByRole("button", { name: "대화상자 닫기" }));
}

/** ⋯ → 보기·권한에서 내 역할을 바꾸고 판을 닫는다. */
export async function chooseRoleLens(value: string): Promise<void> {
  const dialog = await openProjectMenuDialog("보기·권한");
  fireEvent.change(within(dialog).getByRole("combobox", { name: /내 역할/u }), { target: { value } });
  closeProductionDialog(dialog);
}
