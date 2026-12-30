import { expect, test, type Locator, type TestInfo } from "@playwright/test";

import { changedArea, checkStageAssistantLayout, PREPARE, renderedStageSample } from "./studio-stage-journey";

type Activate = (control: Locator) => Promise<void>;
const button = (root: Locator, name: string) => root.getByRole("button", { name, exact: true }).filter({ visible: true });

/** 컷 가장자리 경고와 가림 해소를 실제 캔버스에서 확인한다. 검사 자체가 카메라를 다시 맞추면 안 된다. */
export async function checkStageFaceReport(
  assistant: Locator, info: TestInfo, activate: Activate, state: "outside" | "clear",
) {
  const check = button(assistant, "얼굴 가림·잘림 확인");
  const outside = state === "outside";
  const message = outside ? /루미.*얼굴이 컷 밖으로 나가요/u : /컷 안에서 얼굴을 가리는 물체를 찾지 못했어요/u;
  await test.step(outside ? "얼굴 확인은 구도를 유지하고 컷 밖에 있는 루미를 알려 준다" : "장소를 옮긴 뒤 같은 구도에서 가림이 사라졌는지 다시 확인한다", async () => {
    const canvas = assistant.getByTestId("studio-bg3d-viewport").locator("canvas:visible").first();
    await expect(check).toBeEnabled({ timeout: PREPARE });
    const aspect = assistant.getByRole("combobox", { name: "삽입 비율" });
    const ratio = await aspect.inputValue();
    const before = await renderedStageSample(canvas);
    await activate(check);
    await expect(check).toHaveAccessibleDescription(message);
    const id = await check.getAttribute("aria-describedby");
    if (!id) throw new Error("얼굴 확인 결과가 버튼에 연결되지 않았습니다.");
    const report = assistant.locator('[id="' + id + '"]');
    await expect(report).toHaveAttribute("aria-live", "polite");
    await expect(report).toContainText(message);
    if (outside) await expect(report.locator("strong")).toContainText("루미");
    await report.scrollIntoViewIfNeeded();
    await expect(report).toBeInViewport();
    await expect(aspect).toHaveValue(ratio);
    const after = await renderedStageSample(canvas);
    expect(after.length).toBe(before.length);
    expect(changedArea(before, after), "얼굴을 확인하는 동안 구도가 움직였습니다.").toBeLessThan(0.06);
    await checkStageAssistantLayout(assistant.page(), info, "face-" + state);
    await assistant.page().screenshot({ path: info.outputPath("face-" + state + ".png") });
  });
  return check;
}

/** 장면에서 연 원본 편집의 닫기는 사용자가 명시적으로 저장하고 복귀하는 동작과 구별한다. */
export async function checkStageCharacterDiscard(
  assistant: Locator, room: Locator, info: TestInfo, activate: Activate,
) {
  await test.step("닫기를 취소하면 편집을 유지하고 버리면 저장 전 머리로 원본을 다시 연다", async () => {
    const page = room.page();
    const hair = room.locator('[data-character-slot-card="hair:bob"]');
    const selected = room.locator('[data-character-slot-card^="hair:"][aria-pressed="true"]').filter({ visible: true });
    const submit = button(room, "저장하고 장면으로 돌아가기");
    const close = button(room, "닫기");
    const edit = button(assistant, "원본 캐릭터 편집");
    const refresh = assistant.locator("[data-stage-source-refresh]");
    await expect(selected).toHaveCount(1);
    const prior = await selected.getAttribute("data-character-slot-card");
    if (!prior || prior === "hair:bob") throw new Error("원본 헤어와 임시 단발을 구분할 수 없습니다.");
    await activate(hair);
    await expect(hair).toHaveAttribute("aria-pressed", "true");
    await expect(submit).toBeEnabled({ timeout: PREPARE });

    const requestClose = async (discard: boolean) => {
      await expect(close).toBeEnabled({ timeout: PREPARE });
      const [response] = await Promise.all([
        page.waitForEvent("dialog", { timeout: 35_000 }).then(async dialog => {
          const result = { type: dialog.type(), message: dialog.message() };
          if (discard) await dialog.accept();
          else await dialog.dismiss();
          return result;
        }),
        activate(close),
      ]);
      expect(response).toEqual({ type: "confirm", message: "저장하지 않은 변경을 버리고 장면으로 돌아갈까요?" });
    };
    await requestClose(false);
    await expect(room).toBeVisible();
    await expect(hair).toHaveAttribute("aria-pressed", "true");
    await expect(submit).toBeEnabled({ timeout: PREPARE });
    await page.screenshot({ path: info.outputPath("discard-cancelled.png") });

    await requestClose(true);
    await expect(room).toBeHidden({ timeout: PREPARE });
    await expect(edit).toBeEnabled({ timeout: PREPARE });
    await expect(refresh).toHaveCount(0);
    await activate(edit);
    await expect(submit).toBeEnabled({ timeout: PREPARE });
    await activate(room.locator('[data-character-category="hair"]'));
    await expect(selected).toHaveAttribute("data-character-slot-card", prior, { timeout: PREPARE });
    await expect(hair).toHaveAttribute("aria-pressed", "false");
    await expect(submit).toBeEnabled({ timeout: PREPARE });
    await checkStageAssistantLayout(page, info, "discard-restored", "character");
    await page.screenshot({ path: info.outputPath("discard-restored.png") });
  });
}
