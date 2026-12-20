import { test as base } from "@playwright/test";

import { openStudioDrawingContext } from "../../scripts/lib/studio-drawing-browser-context.mjs";

export const test = base.extend({
  context: async ({ context, browserName, playwright, baseURL, viewport, locale, serviceWorkers }, use) => {
    if (browserName !== "webkit") {
      await use(context);
      return;
    }
    // 임시 WebKit 컨텍스트는 OPFS 동기 핸들을 거부할 수 있다. 원고 저장 검사는 격리된 일반 프로필을 쓴다.
    const session = await openStudioDrawingContext(playwright.webkit, undefined, browserName, {
      baseURL, viewport, locale, serviceWorkers, acceptDownloads: true,
    });
    try {
      await use(session.context);
    } finally {
      await session.close();
    }
  },
});
