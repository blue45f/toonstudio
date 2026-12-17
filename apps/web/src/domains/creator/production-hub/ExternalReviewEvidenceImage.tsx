import { useState } from "react";

import { useT } from "@/shared/lib/i18n";

export function EvidenceImage({ reference, index }: { reference: string; index: number }) {
  const t = useT();
  const [failed, setFailed] = useState(false);
  if (failed) {
    return (
      <span className="grid aspect-video w-full place-items-center p-3 text-center text-xs leading-4 text-fg-3">
        {t("extreview.evidence.failed", { n: index + 1 })}
      </span>
    );
  }
  return (
    <img
      src={reference}
      alt={t("extreview.evidence.alt", { n: index + 1 })}
      loading="lazy"
      onError={() => setFailed(true)}
      className="aspect-video w-full object-cover transition-opacity group-hover:opacity-95"
    />
  );
}
