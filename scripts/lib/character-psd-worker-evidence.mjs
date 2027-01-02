// Match the actual module Worker emitted by createCharacterPsdModuleWorker, not
// an old Shaper filename or any unrelated worker that happens to export PSD.
const DEV_WORKER_PATH = "/src/domains/creator/character-platform/sculpt-workspace/studio-character-sculpt-psd.worker.ts";
const BUNDLE_WORKER_PATH = /^\/assets\/studio-character-sculpt-psd\.worker-[A-Za-z0-9_-]+\.js$/u;

export function isCharacterPsdAssemblyWorkerUrl(url) {
  try {
    const { protocol, pathname } = new URL(url);
    return (protocol === "http:" || protocol === "https:")
      && (pathname === DEV_WORKER_PATH || BUNDLE_WORKER_PATH.test(pathname));
  } catch {
    return false;
  }
}

export function requireSingleCharacterPsdAssemblyWorker(urls) {
  if (urls.filter(isCharacterPsdAssemblyWorkerUrl).length !== 1) {
    throw new Error("PSD export did not execute exactly one dedicated assembly Worker");
  }
}
