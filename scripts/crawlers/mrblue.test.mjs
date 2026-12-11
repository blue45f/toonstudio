import { describe, expect, it } from "vitest";

import { norm } from "./_shared.mjs";
import { mrblueTitle, parseDetailHtml } from "./mrblue.mjs";

describe("미스터블루 공개 작품 정보", () => {
  it("단행본과 회차판이 같은 작가라도 수집 키를 구분한다", () => {
    expect(norm(mrblueTitle("작품 [단행본]"))).not.toBe(norm(mrblueTitle("작품 [연재]")));
    expect(mrblueTitle("작품 [단행본] [특가세트]")).toBe("작품 [단행본]");
  });

  it("소개를 자르기 전에 이미지 데이터를 제거하고 그 뒤의 본문을 남긴다", () => {
    const img = `&lt;img src=&quot;data:image/jpeg;base64,${"a".repeat(1200)}&quot;&gt;`;
    const text = "이미지 태그 뒤에 이어지는 작품 소개를 그대로 보존합니다.";
    const meta = (value) => `<meta property="og:description" content="${value}">`;
    expect(parseDetailHtml(meta(img + text)).synopsis).toBe(text);
    expect(parseDetailHtml(meta(img)).synopsis).toBeUndefined();
    expect(parseDetailHtml(meta(text.repeat(20))).synopsis).toHaveLength(400);
  });
});
