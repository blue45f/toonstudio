// @vitest-environment jsdom
import { cleanup, render } from "@testing-library/react";
import { StrictMode, useRef } from "react";
import { afterEach, describe, expect, it } from "vitest";
import { acquireModalBackgroundElementIsolation, useModalBackgroundInert } from "./use-modal-background-inert";

function TestModal({ active, lockScroll = false }: { active: boolean; lockScroll?: boolean }) {
  const ref = useRef<HTMLDivElement>(null);
  useModalBackgroundInert(ref, active, { lockScroll });
  return (
    <div ref={ref} role="dialog" aria-modal="true" data-testid="modal">
      모달 본문
    </div>
  );
}

describe("useModalBackgroundInert", () => {
  afterEach(() => {
    cleanup();
    document.body.style.overflow = "";
    document.documentElement.style.overflow = "";
    document.body.innerHTML = "";
  });

  it("모달이 열리면 배경 형제 트리에 inert와 aria-hidden을 설정하고 닫힐 때 복원한다", () => {
    const background = document.createElement("div");
    background.id = "studio-background";
    background.setAttribute("aria-hidden", "false");
    document.body.appendChild(background);

    const mount = document.createElement("div");
    document.body.appendChild(mount);

    const view = render(<TestModal active />, { container: mount });
    expect(background.hasAttribute("inert")).toBe(true);
    expect(background.getAttribute("aria-hidden")).toBe("true");
    expect(mount.hasAttribute("inert")).toBe(false);

    view.rerender(<TestModal active={false} />);
    expect(background.hasAttribute("inert")).toBe(false);
    expect(background.getAttribute("aria-hidden")).toBe("false");
  });

  it("StrictMode 재마운트와 엇갈린 정리 순서에서도 배경에 inert가 남지 않는다", () => {
    const background = document.createElement("div");
    background.id = "root";
    document.body.appendChild(background);
    const mount = document.createElement("div");
    document.body.appendChild(mount);

    const releaseFirst = acquireModalBackgroundElementIsolation(background);
    const view = render(
      <StrictMode>
        <TestModal active />
      </StrictMode>,
      { container: mount },
    );

    expect(background.hasAttribute("inert")).toBe(true);
    expect(background.getAttribute("aria-hidden")).toBe("true");

    releaseFirst();
    expect(background.hasAttribute("inert")).toBe(true);

    view.unmount();
    expect(background.hasAttribute("inert")).toBe(false);
    expect(background.hasAttribute("aria-hidden")).toBe(false);
  });

  it("lockScroll=true 일 때만 html/body overflow를 hidden으로 잠근다", () => {
    const background = document.createElement("div");
    document.body.appendChild(background);
    const mount = document.createElement("div");
    document.body.appendChild(mount);

    const view = render(<TestModal active lockScroll />, { container: mount });
    expect(document.body.style.overflow).toBe("hidden");
    expect(document.documentElement.style.overflow).toBe("hidden");

    view.unmount();
    expect(document.body.style.overflow).toBe("");
    expect(document.documentElement.style.overflow).toBe("");
  });
});
