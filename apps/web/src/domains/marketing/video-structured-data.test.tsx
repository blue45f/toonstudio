// @vitest-environment jsdom
import { render } from "@testing-library/react";
import { SITE_URL } from "@toonstudio/contracts/business";
import { MemoryRouter } from "react-router-dom";
import { expect, it, vi } from "vitest";

import { BrandFilmPage } from "./BrandFilmPage";
import { CREATOR_FILM } from "./creator-home-content";
import { PRODUCT_TOUR } from "./product-tour-content";
import { ProductTourPage } from "./ProductTourPage";

vi.mock("./CreatorBrandFilm", () => ({ CreatorBrandFilm: () => null }));
vi.mock("./ProductTourPlayer", () => ({ ProductTourPlayer: () => null }));

it.each([
  { path: "/brand-film", Page: BrandFilmPage, video: CREATOR_FILM, date: "2026-09-06T13:06:23+09:00" },
  { path: "/product-tour", Page: ProductTourPage, video: PRODUCT_TOUR, date: "2026-10-21T20:17:11+09:00" },
])("$path의 동영상 JSON-LD에 해당 영상의 공개 일시와 필수 속성을 포함한다", ({ path, Page, video, date }) => {
  render(
    <MemoryRouter initialEntries={[path]}>
      <Page />
    </MemoryRouter>,
  );

  const scripts = document.head.querySelectorAll('script[type="application/ld+json"]');
  const videos = Array.from(scripts, (script) => JSON.parse(script.textContent ?? "null"))
    .filter((item) => item?.["@type"] === "VideoObject");
  expect(videos).toHaveLength(1);
  expect(videos[0]).toMatchObject({
    name: expect.stringMatching(/\S/u),
    thumbnailUrl: `${SITE_URL}${video.poster}`,
    contentUrl: `${SITE_URL}${video.src}`,
    uploadDate: date,
  });
});
