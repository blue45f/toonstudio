import { describe, expect, it } from "vitest";

import { pinnedPublicFetch } from "./pinned-fetch";

describe("DNS 고정 fetch", () => {
  it("사설 주소 리터럴을 거절한다", async () => {
    await expect(pinnedPublicFetch("https://127.0.0.1/")).rejects.toThrow();
    await expect(pinnedPublicFetch("https://10.0.0.5/")).rejects.toThrow();
    await expect(pinnedPublicFetch("https://[::1]/")).rejects.toThrow();
  });

  it("http와 자격 증명 포함 URL을 거절한다", async () => {
    await expect(pinnedPublicFetch("http://example.com/")).rejects.toThrow(
      "destination-not-public-https",
    );
    const credentialUrl = new URL("https://example.com/");
    credentialUrl.username = "user";
    credentialUrl.password = "pass";
    await expect(pinnedPublicFetch(credentialUrl.toString())).rejects.toThrow(
      "destination-not-public-https",
    );
  });
});
