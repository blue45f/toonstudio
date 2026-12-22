export const TOOLCHAIN_SETUP_ID = "toolchain-setup";

/** 접힌 "직접 설정"을 연 다음 그 자리로 옮기고 첫 줄에 초점을 둔다. */
export function focusToolchainSetup(): void {
  requestAnimationFrame(() => {
    const fold = document.getElementById(TOOLCHAIN_SETUP_ID);
    fold?.scrollIntoView?.({ block: "nearest" });
    fold?.querySelector<HTMLElement>("summary")?.focus({ preventScroll: true });
  });
}
