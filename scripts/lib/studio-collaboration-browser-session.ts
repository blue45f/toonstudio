import { chromium, firefox, webkit, type BrowserContext } from "playwright";

import { openStudioDrawingContext } from "./studio-drawing-browser-context.mjs";

type CollaborationBrowser = "chromium" | "firefox" | "webkit";

export async function openStudioCollaborationBrowser(engine: CollaborationBrowser) {
  const launcher = { chromium, firefox, webkit }[engine];
  // WebKit needs a disposable on-disk profile to open manuscript OPFS.
  const browser = engine === "webkit" ? null : await launcher.launch({
    headless: true,
    args: engine === "chromium" ? ["--no-sandbox", "--disable-dev-shm-usage"] : [],
  });
  try {
    const session = await openStudioDrawingContext(launcher, browser, engine, {
      viewport: { width: 1440, height: 1100 },
      locale: "ko-KR",
      reducedMotion: "reduce",
    });
    const context: BrowserContext = session.context;
    return {
      context,
      version: (browser ?? context.browser())?.version() ?? engine,
      mode: session.mode,
      async close() {
        try { await session.close(); }
        finally { await browser?.close(); }
      },
    };
  } catch (error) {
    await browser?.close().catch(() => undefined);
    throw error;
  }
}
