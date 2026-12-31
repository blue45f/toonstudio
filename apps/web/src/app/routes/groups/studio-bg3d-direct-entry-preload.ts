interface StudioDirectEntryLocation {
  readonly pathname: string;
  readonly search: string;
  readonly hash: string;
}

/** Speculatively fetch the editor adapter only for the exact unscoped cold BG3D URL.
 * This does not mount an editor, hydrate a document, or grant any permission.
 * The route component remains the owner of the recoverable lazy import. */
export function startStudioBg3dDirectEntryPreload(
  location: StudioDirectEntryLocation | undefined,
  loadAdapter: () => Promise<unknown>,
): void {
  if (location?.pathname !== "/studio/bg3d" || location.search !== "" || location.hash !== "") return;
  void loadAdapter().catch(() => undefined);
}
