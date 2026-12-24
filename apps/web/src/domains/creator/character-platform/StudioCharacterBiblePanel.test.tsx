// @vitest-environment jsdom

import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { useState } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { addStudioCharacter, createEmptyStudioCharacterBible } from "../studio-character-bible";
import { StudioCharacterBiblePanel } from "./StudioCharacterBiblePanel";

afterEach(cleanup);

describe("StudioCharacterBiblePanel 초점", () => {
  it("부모가 다시 그려져도 초점이 그대로 있고 Esc는 지금 넘겨받은 함수를 부른다", async () => {
    const firstClose = vi.fn();
    const latestClose = vi.fn();
    const bible = addStudioCharacter(createEmptyStudioCharacterBible(), { id: "char-minjun", name: "민준" });
    const panel = (onClose: () => void) => (
      <StudioCharacterBiblePanel open onClose={() => onClose()} bible={bible} onChange={() => undefined} />
    );
    const { rerender } = render(panel(firstClose));
    await waitFor(() => expect(document.activeElement).toBe(screen.getByRole("dialog")));

    const control = screen.getByDisplayValue("민준");
    control.focus();
    expect(document.activeElement).toBe(control);

    rerender(panel(latestClose));
    // 여는 효과가 다시 돌았다면 이 프레임까지는 초점을 가져간다.
    await act(() => new Promise<void>((resolve) => {
      requestAnimationFrame(() => resolve());
    }));
    expect(document.activeElement).toBe(control);

    fireEvent.keyDown(control, { key: "Escape" });
    expect(latestClose).toHaveBeenCalledTimes(1);
    expect(firstClose).not.toHaveBeenCalled();
  });

  it("첫 캐릭터를 만들어 그 단추가 사라져도 초점이 창 안에 남는다", async () => {
    function Host() {
      const [bible, setBible] = useState(createEmptyStudioCharacterBible);
      return <StudioCharacterBiblePanel open onClose={() => undefined} bible={bible} onChange={setBible} />;
    }
    render(<Host />);
    const create = screen.getByRole("button", { name: "첫 캐릭터 만들기" });
    create.focus();
    fireEvent.click(create);
    expect(create.isConnected).toBe(false);
    await waitFor(() => expect(document.activeElement).toBe(screen.getByRole("dialog")));
  });
});
