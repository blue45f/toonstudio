// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";

import { MoreMenu } from "./MoreMenu";
import { PictureTile } from "./PictureTile";
import { plainText, spokenName } from "./spoken-name";

afterEach(cleanup);

describe("소리로 읽는 이름", () => {
  it("보이는 글자가 빠져 있으면 앞에 붙인다", () => {
    expect(spokenName("그리기", "작업 고르기")).toBe("그리기, 작업 고르기");
  });

  it("이미 들어 있으면 그대로 두고, 낱말 가운데가 겹친 것은 들어 있다고 보지 않는다", () => {
    expect(spokenName("작업", "작업 고르기")).toBe("작업 고르기");
    expect(spokenName("서재", "서재. 소장·읽음·대여")).toBe("서재. 소장·읽음·대여");
    expect(spokenName("작", "작업 고르기")).toBe("작, 작업 고르기");
  });

  it("보이는 글자가 이름을 품고 있으면 같은 말을 두 번 읽지 않는다", () => {
    expect(spokenName("전체 분야", "분야")).toBe("전체 분야");
  });

  it("보이는 글자가 없으면 이름만 쓴다", () => {
    expect(spokenName(undefined, "더보기")).toBe("더보기");
    expect(spokenName(" ", "더보기")).toBe("더보기");
  });

  it("화면에만 있는 글자는 읽지 않는다", () => {
    expect(plainText([<b key="a">3D</b>, <i key="b" aria-hidden="true">·</i>, 19])).toBe("3D 19");
  });

  it("고른 값이 보이는 메뉴는 그 값으로 부를 수 있다", () => {
    render(<MoreMenu label="보기 방식" text="격자" items={[{ label: "격자" }, { label: "목록" }]} />);
    expect(screen.getByRole("button", { name: "격자, 보기 방식" }).textContent).toContain("격자");
  });

  it("그림 단추는 이름과 수를 다 읽는다", () => {
    render(<PictureTile label="식자" note={8} description="말풍선과 효과음" onSelect={() => undefined} />);
    expect(screen.getByRole("button", { name: "식자 8. 말풍선과 효과음" })).toBeTruthy();
  });
});
