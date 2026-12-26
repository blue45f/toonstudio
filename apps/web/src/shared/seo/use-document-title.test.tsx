// @vitest-environment jsdom

import { cleanup, render, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import {
  formatProductTitle,
  useDocumentTitle,
  useMetaRobots,
  usePageSocialMeta,
} from "./use-document-title";
import { useRouteSeoPolicy } from "./use-route-seo-policy";

import { useI18n } from "@/shared/lib/i18n";

function MetaProbe({ path, title }: { path: string; title: string }) {
  usePageSocialMeta({
    canonicalPath: path,
    title,
    description: "창작 리소스를 실제 Studio 호환성과 함께 탐색합니다.",
    type: "article",
    imageAlt: "창작 마켓 공유 카드",
  });
  return null;
}

function TitleProbe({ title }: { title?: string }) {
  useDocumentTitle(title);
  return null;
}

function PolicyProbe({ path }: { path: string }) {
  useRouteSeoPolicy(path);
  return null;
}

function PageRobotsOverrideProbe({ path }: { path: string }) {
  useMetaRobots("noindex,nofollow,noarchive");
  useRouteSeoPolicy(path);
  return null;
}

function installHeadFixtures(): void {
  document.head.innerHTML = `
    <link rel="canonical" href="https://www.toonstudio.cloud/">
    <meta property="og:type" content="website">
    <meta property="og:title" content="기본 제목">
    <meta property="og:description" content="기본 설명">
    <meta property="og:url" content="https://www.toonstudio.cloud/">
    <meta property="og:image" content="https://www.toonstudio.cloud/images/og-image.webp">
    <meta property="og:image:type" content="image/webp">
    <meta property="og:image:alt" content="기본 이미지">
    <meta name="twitter:title" content="기본 제목">
    <meta name="twitter:description" content="기본 설명">
    <meta name="twitter:image" content="https://www.toonstudio.cloud/images/og-image.webp">
    <meta name="robots" content="index,follow">
    <meta name="googlebot" content="index,follow">
  `;
}

beforeEach(() => {
  useI18n.setState({ lang: "ko" });
});

afterEach(() => {
  cleanup();
  document.head.innerHTML = "";
  document.title = "";
});

describe("formatProductTitle", () => {
  it("replaces legacy product suffixes without duplicating the canonical brand", () => {
    expect(formatProductTitle("먹선 브러시 · 툰스튜디오", "툰스튜디오"))
      .toBe("먹선 브러시 · 툰스튜디오");
    expect(formatProductTitle("먹선 브러시 · 툰스튜디오", "툰스튜디오"))
      .toBe("먹선 브러시 · 툰스튜디오");
    expect(formatProductTitle("ToonStudio", "툰스튜디오"))
      .toBe("툰스튜디오");
  });
});

describe("useDocumentTitle", () => {
  it("uses the localized canonical product name", () => {
    render(<TitleProbe title="창작 마켓" />);
    expect(document.title).toBe("창작 마켓 · 툰스튜디오");
  });
});

describe("useRouteSeoPolicy", () => {
  it("정책을 읽는 동안 다른 경로로 옮기면 마지막 경로의 대표 주소만 기록한다", async () => {
    installHeadFixtures();
    const canonical = document.querySelector('link[rel="canonical"]');
    const changes: (string | null)[] = [];
    const observer = new MutationObserver(updates => {
      for (const update of updates) changes.push(update.oldValue);
    });
    if (!canonical) throw new Error("대표 주소 태그가 없어요.");
    observer.observe(canonical, { attributes: true, attributeFilter: ["href"], attributeOldValue: true });
    try {
      const view = render(<PolicyProbe path="/tour" />);
      view.rerender(<PolicyProbe path="/collaborate/positions" />);
      await waitFor(() => expect(canonical.getAttribute("href")).toBe("https://www.toonstudio.cloud/collaborate/positions"));
      expect(changes).toEqual(["https://www.toonstudio.cloud/"]);
    } finally {
      observer.disconnect();
    }
  });

  it("초기 canonical이 없어도 정본 하나를 만들고 페이지 이동 시 갱신한다", async () => {
    installHeadFixtures();
    document.querySelector('link[rel="canonical"]')?.remove();
    const view = render(<PolicyProbe path="/collaborate/positions" />);
    await waitFor(() => expect(document.querySelector('link[rel="canonical"]')?.getAttribute("href"))
      .toBe("https://www.toonstudio.cloud/collaborate/positions"));
    expect(document.querySelectorAll('link[rel="canonical"]')).toHaveLength(1);
    view.rerender(<PolicyProbe path="/tour" />);
    await waitFor(() => expect(document.querySelector('link[rel="canonical"]')?.getAttribute("href"))
      .toBe("https://www.toonstudio.cloud/product-tour"));
    expect(document.querySelectorAll('link[rel="canonical"]')).toHaveLength(1);
  });

  it("canonicalizes aliases and applies the route robots policy", async () => {
    installHeadFixtures();
    render(<PolicyProbe path="/shaper" />);

    await waitFor(() => expect(document.querySelector('link[rel="canonical"]')?.getAttribute("href"))
      .toBe("https://www.toonstudio.cloud/studio/assets/characters/new"));
    expect(document.querySelector('meta[name="robots"]')?.getAttribute("content"))
      .toBe("noindex,nofollow,noarchive");
    expect(document.querySelector('meta[name="googlebot"]')?.getAttribute("content"))
      .toBe("noindex,nofollow,noarchive");
  });

  it("keeps search crawlable while excluding it from search indexes", async () => {
    installHeadFixtures();
    render(<PolicyProbe path="/search" />);
    await waitFor(() => expect(document.querySelector('meta[name="robots"]')?.getAttribute("content"))
      .toBe("noindex,follow"));
  });

  it("preserves a page-level noindex override over the route default", async () => {
    installHeadFixtures();
    render(<PageRobotsOverrideProbe path="/title/sample-work" />);
    await waitFor(() => expect(document.querySelector('link[rel="canonical"]')?.getAttribute("href"))
      .toBe("https://www.toonstudio.cloud/title/sample-work"));
    expect(document.querySelector('meta[name="robots"]')?.getAttribute("content"))
      .toBe("noindex,nofollow,noarchive");
    expect(document.querySelector('meta[name="googlebot"]')?.getAttribute("content"))
      .toBe("noindex,nofollow,noarchive");
  });
});

describe("usePageSocialMeta", () => {
  it("updates canonical, Open Graph (including og:image:type), and Twitter metadata for a route", () => {
    installHeadFixtures();
    render(<MetaProbe path="/market/resource/resource-1" title="먹선 브러시 · 툰스튜디오" />);

    expect(document.querySelector('link[rel="canonical"]')?.getAttribute("href"))
      .toBe("https://www.toonstudio.cloud/market/resource/resource-1");
    expect(document.querySelector('meta[property="og:type"]')?.getAttribute("content"))
      .toBe("article");
    expect(document.querySelector('meta[property="og:title"]')?.getAttribute("content"))
      .toBe("먹선 브러시 · 툰스튜디오");
    expect(document.querySelector('meta[property="og:image"]')?.getAttribute("content"))
      .toBe("https://www.toonstudio.cloud/og-web.png");
    expect(document.querySelector('meta[property="og:image:type"]')?.getAttribute("content"))
      .toBe("image/png");
    expect(document.querySelector('meta[name="twitter:description"]')?.getAttribute("content"))
      .toBe("창작 리소스를 실제 Studio 호환성과 함께 탐색합니다.");
  });

  it("canonicalizes historical aliases in social metadata", () => {
    installHeadFixtures();
    // /create는 자체 정본 경로(시작 시트)라 별칭이 아니다. 살아 있는 별칭 /shaper로 정규화를 검증한다.
    render(<MetaProbe path="/shaper" title="창작자 쇼케이스" />);
    expect(document.querySelector('link[rel="canonical"]')?.getAttribute("href"))
      .toBe("https://www.toonstudio.cloud/studio/assets/characters/new");
    expect(document.querySelector('meta[property="og:url"]')?.getAttribute("content"))
      .toBe("https://www.toonstudio.cloud/studio/assets/characters/new");
  });

  it("restores the previous route metadata including og:image:type on unmount", () => {
    installHeadFixtures();
    const view = render(<MetaProbe path="market" title="창작 마켓 · 툰스튜디오" />);
    expect(document.querySelector('meta[property="og:image:type"]')?.getAttribute("content"))
      .toBe("image/png");
    view.unmount();

    expect(document.querySelector('link[rel="canonical"]')?.getAttribute("href"))
      .toBe("https://www.toonstudio.cloud/");
    expect(document.querySelector('meta[property="og:title"]')?.getAttribute("content"))
      .toBe("기본 제목");
    expect(document.querySelector('meta[property="og:type"]')?.getAttribute("content"))
      .toBe("website");
    expect(document.querySelector('meta[property="og:image:type"]')?.getAttribute("content"))
      .toBe("image/webp");
  });
});
