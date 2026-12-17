import { BENCHMARK_STATUS_META, type BenchmarkDeviceCard } from "./competitor-benchmark-data";

import { cn } from "@/shared/lib/utils";

export type BenchmarkSpectrumDomain = "draw" | "3d" | "character" | "market" | "collab";

const DEVICE_DOMAINS: Readonly<Record<string, BenchmarkSpectrumDomain>> = {
  digitizer: "draw",
  "dial-pad": "character",
  watch: "market",
  "smart-tv": "collab",
  "ar-glasses": "3d",
  "vr-headset": "3d",
};

export function BenchmarkDeviceSpriteCard({
  device,
  locale,
}: {
  readonly device: BenchmarkDeviceCard;
  readonly locale: "ko" | "en";
}) {
  const meta = BENCHMARK_STATUS_META[device.maturity];
  const domain = DEVICE_DOMAINS[device.id] ?? "3d";
  return (
    <article
      data-testid={`benchmark-device-card-${device.id}`}
      data-spectrum-domain={domain}
      className="atelier-chromatic-card flex items-start gap-3.5 rounded-2xl p-4"
    >
      <span
        aria-hidden="true"
        data-spectrum-domain={domain}
        className="atelier-emblem-stage size-14 shrink-0 p-1.5"
      >
        <img
          src={device.spritePath}
          alt=""
          width={192}
          height={192}
          loading="lazy"
          decoding="async"
          className="size-full object-contain"
        />
      </span>
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center justify-between gap-1.5">
          <h3 className="text-sm font-bold text-fg [word-break:keep-all]">
            {locale === "ko" ? device.name.ko : device.name.en}
          </h3>
          <span className={cn("ts-status-pill shrink-0 whitespace-nowrap", meta.toneClass)}>
            {locale === "ko" ? meta.label.ko : meta.label.en}
          </span>
        </div>
        <p className="mt-1 font-mono text-xs text-cool">{device.webApi}</p>
        <p className="mt-1.5 text-xs leading-5 text-fg-2 [word-break:keep-all]">
          {locale === "ko" ? device.role.ko : device.role.en}
        </p>
      </div>
    </article>
  );
}
