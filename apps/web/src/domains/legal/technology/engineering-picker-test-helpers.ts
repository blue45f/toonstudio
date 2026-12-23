import { fireEvent, screen, within } from "@testing-library/react";

const pickerButton = (group: string | RegExp): HTMLElement =>
  within(screen.getByRole("group", { name: group })).getByRole("button");

/** 고르는 단추를 열고 안의 항목을 돌려준다. */
export function openPicker(group: string | RegExp): HTMLElement[] {
  fireEvent.keyDown(pickerButton(group), { key: "Enter" });
  return within(screen.getByRole("menu")).getAllByRole("menuitemcheckbox");
}

/** 단추를 열어 항목 하나를 고르고, 이름표가 바뀐 단추를 돌려준다. */
export function choosePicker(group: string | RegExp, option: string | RegExp): HTMLElement {
  openPicker(group);
  fireEvent.click(within(screen.getByRole("menu")).getByRole("menuitemcheckbox", { name: option }));
  return pickerButton(group);
}

/** 지금 켜진 항목의 글자. 읽고 나면 목록을 닫는다. */
export function pickedOption(group: string | RegExp): string {
  const active = openPicker(group).filter((item) => item.getAttribute("aria-checked") === "true");
  const text = active.map((item) => item.textContent ?? "").join(" / ");
  fireEvent.keyDown(screen.getByRole("menu"), { key: "Escape" });
  return text;
}
