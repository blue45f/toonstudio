/** 기존 readiness를 덮지 않고 새 캐릭터 body portal의 실제 실패 안내만 별도 기록한다. */
export function inspectExperienceCharacterRecovery(requestedPath) {
  const pathname = new URL(requestedPath, location.origin).pathname;
  const characterRoute = ["/character-lab", "/research/character-3d", "/studio/character", "/studio/character-lab"].includes(pathname)
    || /^\/studio\/(?:remix|work)\/[^/]+\/character\/?$/u.test(pathname);
  if (!characterRoute) return { applicable: false };
  const dialog = document.querySelector("[data-studio-character-graphics-recovery='true'] [role='alertdialog']");
  const visible = Boolean(dialog?.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true }));
  if (!visible) return { applicable: true, visible: false, disposition: "no-visible-recovery-observed", functionalVerification: "not-performed" };
  const textByIds = (name) => (dialog.getAttribute(name) || "").split(/\s+/u).filter(Boolean).map((id) => document.getElementById(id)?.textContent?.trim() || "").join(" ");
  const controls = [...dialog.querySelectorAll("button,a[href]")].map((element) => ({ label: element.textContent?.trim(), disabled: element.disabled === true || element.getAttribute("aria-disabled") === "true", visible: element.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true }) }));
  return { applicable: true, visible: true, disposition: "graphics-fallback", title: textByIds("aria-labelledby"), reason: textByIds("aria-describedby"), text: dialog.textContent?.replace(/\s+/gu, " ").trim(), controls, modal: dialog.getAttribute("aria-modal"), functionalVerification: "recovery-ui-observed-not-3d-render-success; retry-and-return-actions-are-separate-journeys" };
}
