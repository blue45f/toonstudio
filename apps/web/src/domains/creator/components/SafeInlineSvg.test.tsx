// @vitest-environment jsdom
import { cleanup, render } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";

import { SafeInlineSvg } from "./SafeInlineSvg";
import { sanitizeAndParseSvg } from "./safe-inline-svg-sanitizer";

afterEach(cleanup);

describe("SafeInlineSvg", () => {
  it("유효한 SVG 요소·안전한 이미지 href·내부 fragment 참조·안전한 style을 보존한다", () => {
    const markup = [
      '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 80">',
      '  <defs><clipPath id="clip-1"><rect width="120" height="80"/></clipPath></defs>',
      '  <g clip-path="url(#clip-1)" style="mix-blend-mode:multiply">',
      '    <image href="/assets/scenes/autumn-alley-morning.png" width="120" height="80"/>',
      '    <image href="data:image/png;base64,iVBORw0KGgo=" width="16" height="16"/>',
      '    <use href="#clip-1"/>',
      '    <text x="10" y="30">대사 미리보기</text>',
      "  </g>",
      "</svg>",
    ].join("");

    const { container } = render(
      <SafeInlineSvg role="img" aria-label="테스트 미리보기" markup={markup} />,
    );

    const svg = container.querySelector("svg");
    expect(svg).not.toBeNull();
    expect(svg?.getAttribute("viewBox")).toBe("0 0 120 80");
    const images = container.querySelectorAll("image");
    expect(images).toHaveLength(2);
    expect(images[0]?.getAttribute("href")).toBe("/assets/scenes/autumn-alley-morning.png");
    expect(images[1]?.getAttribute("href")).toBe("data:image/png;base64,iVBORw0KGgo=");
    const group = container.querySelector("g");
    expect(group?.getAttribute("clip-path")).toBe("url(#clip-1)");
    expect(group?.getAttribute("style")).toBe("mix-blend-mode:multiply");
    expect(container.querySelector("use")?.getAttribute("href")).toBe("#clip-1");
    expect(container.textContent).toContain("대사 미리보기");
  });

  it("script·foreignObject·SMIL·이벤트 핸들러·위험 URL·외부 style url을 제거한다", () => {
    const hostile = [
      '<svg xmlns="http://www.w3.org/2000/svg" xmlns:x="http://www.w3.org/1999/xlink" onload="alert(1)">',
      "  <script>alert(1)</script>",
      '  <foreignObject><div xmlns="http://www.w3.org/1999/xhtml">html</div></foreignObject>',
      '  <a href="javascript:alert(1)"><rect width="10" height="10"/></a>',
      '  <set attributeName="onbegin" to="alert(1)"/>',
      '  <style>@import url(https://evil.example/a.css);</style>',
      '  <image href="javascript:alert(1)" onerror="alert(2)" width="10" height="10"/>',
      '  <image href="data:image/svg+xml;base64,PHN2Zz4=" x:href="javascript:alert(4)" width="10" height="10"/>',
      '  <use href="https://evil.example/sprite.svg#x"/>',
      '  <rect width="20" height="20" onclick="alert(3)" fill="url(https://evil.example/p#g)" style="background:url(https://evil.example/x)"/>',
      "</svg>",
    ].join("");

    const { container } = render(<SafeInlineSvg markup={hostile} />);
    const svg = container.querySelector("svg");
    expect(svg).not.toBeNull();
    expect(svg?.getAttribute("onload")).toBeNull();
    expect(container.querySelector("script")).toBeNull();
    expect(container.querySelector("foreignObject")).toBeNull();
    expect(container.querySelector("a")).toBeNull();
    expect(container.querySelector("set")).toBeNull();
    expect(container.querySelector("style")).toBeNull();

    const images = container.querySelectorAll("image");
    expect(images).toHaveLength(2);
    expect(images[0]?.getAttribute("href")).toBeNull();
    expect(images[0]?.getAttribute("onerror")).toBeNull();
    expect(images[1]?.getAttribute("href")).toBeNull();
    expect(images[1]?.getAttributeNS("http://www.w3.org/1999/xlink", "href")).toBeNull();

    expect(container.querySelector("use")?.getAttribute("href")).toBeNull();

    const rect = container.querySelector("rect");
    expect(rect?.getAttribute("onclick")).toBeNull();
    expect(rect?.getAttribute("fill")).toBeNull();
    expect(rect?.getAttribute("style")).toBeNull();
  });

  it("손상된 XML이나 SVG가 아닌 루트는 fail-closed로 비운다", () => {
    expect(sanitizeAndParseSvg(document, "")).toBeNull();
    expect(sanitizeAndParseSvg(document, "<svg><unclosed>")).toBeNull();
    expect(sanitizeAndParseSvg(document, "<html><body><script>alert(1)</script></body></html>")).toBeNull();

    const { container } = render(<SafeInlineSvg markup="<div>not svg</div>" />);
    expect(container.querySelector("svg")).toBeNull();
    expect(container.querySelector("div")?.childNodes.length).toBe(0);
  });
});
