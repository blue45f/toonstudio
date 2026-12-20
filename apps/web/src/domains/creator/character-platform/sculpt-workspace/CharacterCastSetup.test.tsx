// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { useState } from "react";
import { afterEach, expect, it, vi } from "vitest";

import { vrmPoserHostFixture } from "../runtime/__fixtures__/vrm-poser-host.test-fixture";
import { CharacterCastSetup } from "./CharacterCastSetup";
import { buildCharacterStageCast, createDefaultDuoSceneState } from "./character-sculpt-duo-scene";

import type { CharacterShaperBinding } from "./character-sculpt-ui-contract";

afterEach(cleanup);

it("주연의 현재 자세를 보존하며 세 사람의 배역과 방향을 정한다", () => {
  const commit = vi.fn<CharacterShaperBinding["commit"]>();
  function TestPanel({ comparing = false }) {
    const [state, update] = useState(createDefaultDuoSceneState);
    const cast = buildCharacterStageCast(state);
    return <>
      <CharacterCastSetup h={vrmPoserHostFixture({ castSetup: { state, update } })}
        binding={{ commit, compareActive: comparing, busyReason: null }} locked={false} />
      <output data-testid="placement">{JSON.stringify(cast?.guests.map(g => [g.modelId, g.position[0]]))}</output>
    </>;
  }
  const view = render(<TestPanel />);
  fireEvent.click(screen.getByRole("button", { name: "상대역 추가" }));
  expect(screen.queryByRole("button", { name: "주연 보기" })).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "세 사람" }));
  expect(screen.getByRole("button", { name: "3인 삼각", pressed: true })).toBeDefined();
  fireEvent.change(screen.getByRole("combobox", { name: /상대역/ }), {
    target: { value: "ts-vrm-hero-v1-romance-male" },
  });
  fireEvent.change(screen.getByRole("combobox", { name: /조연/ }), {
    target: { value: "ts-vrm-hero-v1-academy-male" },
  });
  fireEvent.change(screen.getByRole("slider", { name: "인물 간격" }), { target: { value: "0.8" } });
  fireEvent.click(screen.getByRole("button", { name: "자리 바꾸기" }));
  fireEvent.click(screen.getByRole("button", { name: "주연 보기", pressed: false }));
  expect(screen.getByRole("img", { name: /조연, 주연, 상대역\. 상대역과 조연이 주연을 바라봅니다/ })).toBeDefined();
  expect(screen.getByTestId("placement").textContent).toBe(JSON.stringify([
    ["ts-vrm-hero-v1-romance-male", 0.8], ["ts-vrm-hero-v1-academy-male", -0.8],
  ]));
  expect(commit).not.toHaveBeenCalled();
  view.rerender(<TestPanel comparing />);
  expect(screen.getByRole("button", { name: "주연 보기", pressed: true }).hasAttribute("disabled")).toBe(true);
  expect(screen.getByRole("button", { name: "자리 바꾸기" }).hasAttribute("disabled")).toBe(true);
  expect(screen.getByRole("combobox", { name: /상대역/ }).hasAttribute("disabled")).toBe(true);
  view.rerender(<TestPanel />);
  fireEvent.click(screen.getByRole("button", { name: "주연만 남기기" }));
  expect(screen.getByTestId("placement").textContent).toBe("");
});
