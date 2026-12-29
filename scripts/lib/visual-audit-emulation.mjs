/** 기본 전수 검사(1440/390, 한국어)는 유지하고 명시한 보충 조건만 확장한다. */
export function auditViewportOverrides(input) {
  if (!input) return null;
  const entries = input.split(",");
  if (entries.length > 6) throw new Error("AUDIT_VIEWPORT_WIDTHS에는 최대 6개까지 지정할 수 있습니다.");
  const viewports = new Map();
  for (const entry of entries) {
    const match = /^(\d+)(?:x(\d+))?$/u.exec(entry.trim());
    const width = Number(match?.[1]);
    const height = match?.[2] ? Number(match[2]) : (width < 768 ? 844 : 1000);
    if (!match || width < 280 || width > 3840 || height < 280 || height > 3840) {
      throw new Error("AUDIT_VIEWPORT_WIDTHS는 280~3840 사이 정수로 폭 또는 폭x높이를 지정하세요.");
    }
    const name = match[2] ? `size-${width}x${height}` : `width-${width}`;
    viewports.set(name, { width, height, hasTouch: width < 1024, isMobile: width < 768 });
  }
  return [...viewports];
}

export function auditLanguage(input = "ko") {
  if (!["ko", "en"].includes(input)) throw new Error("AUDIT_LANGUAGE는 ko 또는 en이어야 합니다.");
  return input;
}

export function auditMotion(input = "no-preference") {
  if (!["reduce", "no-preference"].includes(input)) throw new Error("AUDIT_REDUCED_MOTION 값이 올바르지 않습니다.");
  return input;
}
