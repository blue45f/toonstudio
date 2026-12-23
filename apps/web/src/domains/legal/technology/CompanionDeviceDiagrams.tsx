import type { ReactElement } from "react";

import type { CompanionDeviceGuideId } from "./engineering-companion-devices-guide";

export function CompanionDeviceDiagram({ id }: { readonly id: CompanionDeviceGuideId }): ReactElement {
  return (
    <svg
      viewBox="0 0 180 68"
      className="h-14 w-36 shrink-0 rounded-xl border border-line/70 bg-panel p-1.5 text-fg sm:h-16 sm:w-44"
      aria-hidden="true"
    >
      {id === "pedal-gamepad-midi" ? (
        <>
          <rect x="8" y="8" width="164" height="52" rx="10" fill="var(--color-card)" stroke="var(--color-line-strong)" strokeWidth="1.5" />
          <circle cx="42" cy="34" r="16" fill="var(--color-accent-soft)" stroke="var(--color-accent)" strokeWidth="2" />
          <circle cx="42" cy="34" r="4" fill="var(--color-accent)" />
          <line x1="42" y1="34" x2="52" y2="24" stroke="var(--color-accent)" strokeWidth="2" strokeLinecap="round" />
          <rect x="76" y="16" width="22" height="14" rx="4" fill="var(--color-panel)" stroke="var(--color-line-strong)" />
          <rect x="104" y="16" width="22" height="14" rx="4" fill="var(--color-panel)" stroke="var(--color-line-strong)" />
          <rect x="132" y="16" width="24" height="14" rx="4" fill="var(--color-accent-soft)" stroke="var(--color-accent)" />
          <rect x="76" y="36" width="22" height="14" rx="4" fill="var(--color-panel)" stroke="var(--color-line-strong)" />
          <rect x="104" y="36" width="22" height="14" rx="4" fill="var(--color-panel)" stroke="var(--color-line-strong)" />
          <rect x="132" y="36" width="24" height="14" rx="4" fill="var(--color-panel)" stroke="var(--color-line-strong)" />
        </>
      ) : null}
      {id === "pen-tablet-stylus" ? (
        <>
          <rect x="12" y="10" width="116" height="48" rx="8" fill="var(--color-card)" stroke="var(--color-line-strong)" strokeWidth="1.5" />
          <path d="M26 42 Q58 18 96 36" fill="none" stroke="var(--color-accent)" strokeWidth="2.5" strokeLinecap="round" />
          <path d="M138 48 L164 14 L170 19 L144 53 L135 55 Z" fill="var(--color-accent-soft)" stroke="var(--color-accent)" strokeWidth="1.5" strokeLinejoin="round" />
        </>
      ) : null}
      {id === "webcam-vrm-tracking" ? (
        <>
          <rect x="10" y="16" width="54" height="36" rx="8" fill="var(--color-card)" stroke="var(--color-line-strong)" strokeWidth="1.5" />
          <circle cx="37" cy="34" r="10" fill="var(--color-accent-soft)" stroke="var(--color-accent)" strokeWidth="1.8" />
          <circle cx="37" cy="34" r="3.5" fill="var(--color-accent)" />
          <path d="M70 34h26" stroke="var(--color-good)" strokeWidth="2" strokeDasharray="3 3" strokeLinecap="round" />
          <rect x="102" y="10" width="66" height="48" rx="8" fill="var(--color-card)" stroke="var(--color-accent)" strokeWidth="1.5" />
          <circle cx="135" cy="26" r="8" fill="var(--color-panel)" stroke="var(--color-accent)" strokeWidth="1.5" />
          <path d="M120 48c3-9 27-9 30 0" fill="none" stroke="var(--color-accent)" strokeWidth="1.8" strokeLinecap="round" />
        </>
      ) : null}
      {id === "second-screen-windows" ? (
        <>
          <rect x="8" y="10" width="96" height="48" rx="6" fill="var(--color-card)" stroke="var(--color-accent)" strokeWidth="1.8" />
          <rect x="16" y="18" width="80" height="32" rx="3" fill="var(--color-accent-soft)" />
          <rect x="114" y="14" width="58" height="44" rx="6" fill="var(--color-card)" stroke="var(--color-line-strong)" strokeWidth="1.5" />
          <rect x="122" y="21" width="42" height="8" rx="2" fill="var(--color-panel)" stroke="var(--color-line)" />
          <rect x="122" y="33" width="42" height="8" rx="2" fill="var(--color-panel)" stroke="var(--color-line)" />
          <rect x="122" y="45" width="26" height="6" rx="2" fill="var(--color-good)" opacity="0.4" />
        </>
      ) : null}
    </svg>
  );
}
