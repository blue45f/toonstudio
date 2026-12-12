export const STUDIO_VRM_CUSTOM_POSE_MAX_LABEL_LENGTH = 80;

export function normalizeStudioVrmPoseName(input: string): string {
  return input.normalize("NFKC").trim().replace(/\s+/gu, " ");
}
