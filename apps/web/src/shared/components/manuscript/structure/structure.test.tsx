// @vitest-environment jsdom
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it } from "vitest";

import { BeforeAfterPanels } from "./BeforeAfterPanels";
import { EditorProofBase } from "./proof-bases/editor";
import { EDITOR_PROOF_SPOTS, EDITOR_PROOF_VIEWBOX } from "./proof-bases/editor-geometry";
import type { ProofPin } from "./ProofSheet";
import { ProofSheet } from "./ProofSheet";
import { StorageDiagram } from "./StorageDiagram";

const HERE = path.dirname(fileURLToPath(import.meta.url));

afterEach(cleanup);

const PINS: readonly ProofPin[] = [
  { n: 1, x: EDITOR_PROOF_SPOTS.brush[0], y: EDITOR_PROOF_SPOTS.brush[1], label: { ko: "그리기", en: "Draw" }, href: "/studio/canvas", side: "left", slotY: 120 },
  { n: 2, x: EDITOR_PROOF_SPOTS.review[0], y: EDITOR_PROOF_SPOTS.review[1], label: { ko: "검토", en: "Review" }, href: "/production", side: "right", slotY: 380, plate: "teal" },
  { n: 3, x: EDITOR_PROOF_SPOTS.space[0], y: EDITOR_PROOF_SPOTS.space[1], label: { ko: "공간", en: "Space" }, side: "left", slotY: 430 },
];

function renderProof(activePins?: readonly number[]) {
  return render(
    <MemoryRouter>
      <ProofSheet
        base={<EditorProofBase plate="vermilion" tones={{ review: "teal" }} />}
        viewBox={EDITOR_PROOF_VIEWBOX}
        pins={PINS}
        plate="vermilion"
        label={{ ko: "작업실 교정지", en: "Studio proof" }}
        activePins={activePins}
      />
    </MemoryRouter>,
  );
}

describe("교정지(ProofSheet)", () => {
  it("원근 클립과 망점 패턴이 고유 ID를 쓰고 클립 참조는 올바른 대상을 가리킨다", () => {
    const { container } = renderProof();
    const ids = [...container.querySelectorAll("svg [id]")].map((element) => element.id);
    expect(new Set(ids).size).toBe(ids.length);
    const clip = container.querySelector("clipPath[id$='-perspective-clip']");
    expect(clip).not.toBeNull();
    expect(container.querySelector("path[clip-path]")?.getAttribute("clip-path")).toBe(`url(#${clip?.id})`);
  });

  it("핀마다 번호 이름표 하나 — href 가 있으면 링크, 없으면 글자 — 를 한 목록에 둔다", () => {
    renderProof();
    const figure = screen.getByRole("figure", { name: "작업실 교정지" });
    const items = within(figure).getAllByRole("listitem");
    expect(items).toHaveLength(3);
    expect(within(figure).getAllByRole("link")).toHaveLength(2);
    expect(figure.querySelectorAll(".ps-proof__hit")).toHaveLength(2);
    expect(items[0]?.querySelector("[data-for-pin='1']")?.closest("a")?.getAttribute("href")).toBe("/studio/canvas");
    expect(items[2]?.querySelector(".ps-proof__hit")).toBeNull();
    expect(within(figure).getByRole("link", { name: /그리기/ }).getAttribute("href")).toBe("/studio/canvas");
    expect(within(figure).getByRole("link", { name: /검토/ }).getAttribute("href")).toBe("/production");
    expect(within(figure).queryByRole("link", { name: /공간/ })).toBeNull();
    // 넓은 칸 배치용 높이(slotY/높이)와 여백 쪽이 목록 칸에 실린다.
    expect(items[1]!.getAttribute("data-side")).toBe("right");
    expect(items[0]!.style.getPropertyValue("--ps-slot")).toBe(`${(120 / EDITOR_PROOF_VIEWBOX[1]) * 100}%`);
  });

  it("핀 원은 먹 테두리 + 판 채움이고, 길잡이 핀은 자기 판을, 꺼진 핀은 종이색을 쓴다", () => {
    const { container } = renderProof([1, 2]);
    const pin = (n: number) => container.querySelector(`.ps-proof__pin[data-n="${n}"]`)!;
    const [face, ring] = [...pin(2).querySelectorAll("circle")];
    expect(face!.getAttribute("fill")).toBe("var(--print-plate-teal)");
    expect(ring!.getAttribute("stroke")).toBe("var(--print-ink)");
    expect(pin(1).querySelector("circle")!.getAttribute("fill")).toBe("var(--print-plate-vermilion)");
    expect(pin(3).hasAttribute("data-active")).toBe(false);
    expect(pin(3).querySelector("circle")!.getAttribute("fill")).toBe("var(--print-paper)");
    expect(container.querySelectorAll(".ps-proof__leader")).toHaveLength(3);
  });

  it("이름표에 포인터를 올리면 다른 핀이 흐려진다(색·불투명도만)", () => {
    const { container } = renderProof();
    fireEvent.pointerEnter(screen.getByRole("link", { name: /검토/ }));
    expect(container.querySelector('.ps-proof__pin[data-n="1"]')!.hasAttribute("data-dim")).toBe(true);
    expect(container.querySelector('.ps-proof__pin[data-n="2"]')!.hasAttribute("data-dim")).toBe(false);
  });

  it("넓으면 여백 이름표, 좁으면 번호 목록 — 컨테이너 쿼리로 같은 목록을 두 배치로 보인다", () => {
    const css = readFileSync(path.join(HERE, "structure.css"), "utf8");
    expect(css).toMatch(/\.ps-proof \{[^}]*container-type: inline-size/u);
    const wide = /@container \(min-width: 720px\) \{([\s\S]*?)\n\}/u.exec(css)?.[1] ?? "";
    expect(wide).toMatch(/\.ps-proof__item \{[^}]*position: absolute/u);
    expect(wide).toMatch(/\.ps-proof__leader \{ display: inline; \}/u);
    // 이름표 링크는 44px 이상.
    expect(css).toMatch(/\.ps-proof__link \{[^}]*min-height: 3rem/u);
  });
});

describe("전·후 두 컷(BeforeAfterPanels)", () => {
  it("두 컷의 이름표와 내용을 차례로 놓고, 그림 이름을 '앞 → 뒤'로 단다", () => {
    render(<BeforeAfterPanels plate="blue" labels={{ before: { ko: "지금", en: "Now" }, after: { ko: "뒤", en: "After" } }} before={<span>앞 내용</span>} after={<span>뒤 내용</span>} />);
    const figure = screen.getByRole("figure", { name: "지금 → 뒤" });
    const text = figure.textContent ?? "";
    expect(text.indexOf("지금")).toBeLessThan(text.indexOf("앞 내용"));
    expect(text.indexOf("앞 내용")).toBeLessThan(text.indexOf("뒤 내용"));
    expect(figure.querySelector(".ps-pair__arrow")).not.toBeNull();
  });
});

describe("저장 위치(StorageDiagram)", () => {
  const holds = { browser: [{ ko: "일기", en: "Diary" }], account: [{ ko: "서재", en: "Shelf" }, { ko: "평가", en: "Ratings" }] };

  it("로그인하면 계정 칸 판을 켜고 '로그인됨' 이름표를 함께 단다", () => {
    const { container } = render(<StorageDiagram signedIn holds={holds} plate="blue" />);
    const lit = container.querySelector("g[data-lit]");
    expect(lit).not.toBeNull();
    expect(lit!.querySelector("rect")!.getAttribute("fill")).toBe("var(--print-plate-blue)");
    const status = screen.getByText("로그인됨");
    expect(status.closest(".ps-store__status")!.hasAttribute("data-signed-in")).toBe(true);
    expect(screen.queryByText("로그인 안 됨")).toBeNull();
    expect(screen.getByText("서재 · 평가")).toBeTruthy();
    expect(screen.getByText("일기")).toBeTruthy();
  });

  it("로그인 전에는 판이 꺼지고 '로그인 안 됨' 이름표 — 계정 몫도 이 브라우저 칸에 있다", () => {
    const { container } = render(<StorageDiagram signedIn={false} holds={holds} plate="blue" />);
    expect(container.querySelector("g[data-lit]")).toBeNull();
    expect(container.innerHTML).not.toContain("var(--print-plate-blue)\"");
    expect(screen.getByText("로그인 안 됨")).toBeTruthy();
    expect(screen.queryByText("로그인됨")).toBeNull();
    expect(screen.getByText("서재 · 평가 · 일기")).toBeTruthy();
    expect(screen.getByText("서재 · 평가").closest(".ps-store__col")!.hasAttribute("data-pending")).toBe(true);
  });

  it("sm 크기는 칸 이름과 로그인 이름표만 보인다", () => {
    render(<StorageDiagram signedIn holds={holds} size="sm" plate="blue" />);
    expect(screen.getByText("로그인됨")).toBeTruthy();
    expect(screen.queryByText("서재 · 평가")).toBeNull();
  });
});
