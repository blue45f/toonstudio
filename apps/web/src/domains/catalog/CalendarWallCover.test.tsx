// @vitest-environment jsdom
import { cleanup, fireEvent, render } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";

import { CalendarWallCover } from "./CalendarWallCover";

const COVER = "https://image-comic.pstatic.net/webtoon/1/thumbnail/a.jpg";

afterEach(cleanup);

describe("CalendarWallCover", () => {
  it("표지를 못 불러오면 깨진 그림 대신 장르 무늬를 그리고, 표지가 바뀌면 다시 불러온다", () => {
    const { container, rerender } = render(<CalendarWallCover src={COVER} genres={["판타지"]} />);
    const image = container.querySelector("img");
    if (!image) throw new Error("표지 누락");
    fireEvent.error(image);
    expect(container.querySelector("img")).toBeNull();
    expect(container.querySelector("svg")).not.toBeNull();
    rerender(<CalendarWallCover src={COVER.replace("a.jpg", "b.jpg")} genres={["판타지"]} />);
    expect(container.querySelector("img")?.getAttribute("src")).toContain("b.jpg");
  });

  it("표지 주소가 없으면 바로 장르 무늬를 그린다", () => {
    const { container } = render(<CalendarWallCover genres={["로맨스"]} />);
    expect(container.querySelector("img")).toBeNull();
    expect(container.querySelector("svg")).not.toBeNull();
  });
});
