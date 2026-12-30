export function studioYjsOfflineBranchEnabled(
  value = import.meta.env.VITE_STUDIO_YJS_OFFLINE_BRANCH,
): boolean {
  return value === "1" || value === "true";
}
