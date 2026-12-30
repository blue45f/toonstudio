import { Eye, EyeOff, RotateCcw } from "lucide-react";
import { useEffect, useId, useRef, useState } from "react";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";

import type { Studio3dDeviceProfile } from "../import-safety/studio-3d-upload-limit-policy";

export type StudioModelPreviewSource = File | { readonly load: (signal: AbortSignal) => Promise<File> };

interface Props {
  readonly file: StudioModelPreviewSource;
  readonly profile: Studio3dDeviceProfile;
  readonly yawOffsetDegrees: number;
  readonly disabled: boolean;
}

const button = "inline-flex min-h-11 min-w-11 items-center justify-center gap-1.5 rounded-lg border border-line bg-panel px-2 text-xs font-semibold text-fg hover:border-accent focus-visible:outline-2 focus-visible:outline-accent";

/** 배치를 시작하면 미리보기를 닫아 취소 후에도 파일을 자동으로 다시 읽지 않는다. */
export function StudioModelOrientationPreview({ file, profile, yawOffsetDegrees, disabled }: Props) {
  return disabled ? null : <PreviewToggle file={file} profile={profile} yawOffsetDegrees={yawOffsetDegrees} />;
}

function PreviewToggle({ file, profile, yawOffsetDegrees }: Omit<Props, "disabled">) {
  const t = useBilingual("StudioModelOrientationPreview");
  const id = useId();
  const toggle = useRef<HTMLButtonElement>(null);
  const [opened, setOpened] = useState<StudioModelPreviewSource | null>(null);
  const [attempt, setAttempt] = useState(0);
  const expanded = opened === file;
  const Icon = expanded ? EyeOff : Eye;
  return <div className="grid min-w-0 gap-1.5 [word-break:keep-all]">
    <button type="button" ref={toggle} className={button} aria-expanded={expanded} aria-controls={id}
      onClick={() => setOpened(expanded ? null : file)}>
      <Icon size={16} aria-hidden />
      {expanded ? t("미리보기 닫기", "Close preview") : t("모델 미리보기", "Preview model")}
    </button>
    <div hidden={!expanded} id={id} className="min-w-0">
      {expanded && <ModelViews key={attempt} file={file} profile={profile} yawOffsetDegrees={yawOffsetDegrees}
        onRetry={() => {
          toggle.current?.focus({ preventScroll: true });
          setAttempt(value => value + 1);
        }} />}
    </div>
  </div>;
}

function ModelViews({ file, profile, yawOffsetDegrees, onRetry }: Omit<Props, "disabled"> & { readonly onRetry: () => void }) {
  const t = useBilingual("StudioModelOrientationPreview");
  const [views, setViews] = useState<readonly string[] | "loading" | "failed">("loading");
  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    const urls: string[] = [];
    const release = () => {
      for (const url of urls.splice(0)) URL.revokeObjectURL(url);
    };
    void (async () => {
      try {
        const { renderModelOrientations } = await import("./studio-model-orientation-renderer");
        if (signal.aborted) return;
        const resolved = "load" in file ? await file.load(signal) : file;
        if (signal.aborted) return;
        const snapshots = await renderModelOrientations(resolved, signal, profile);
        if (signal.aborted) return;
        for (const snapshot of snapshots) urls.push(URL.createObjectURL(snapshot));
        setViews([...urls]);
      } catch {
        release();
        if (!signal.aborted) setViews("failed");
      }
    })();
    return () => { controller.abort(); release(); };
  }, [file, profile]);

  if (views === "loading") return <p role="status"
    className="grid aspect-video max-h-48 w-full place-items-center rounded-xl border border-line bg-panel p-2 text-center text-xs text-fg-2">
    {t("이 기기에서 모델을 확인하고 있어요.", "Checking the model on this device.")}
  </p>;
  const angle = yawOffsetDegrees % 360;
  const imageIndex = ((angle + 360) % 360) / 90;
  const src = views === "failed" ? undefined : views[imageIndex];
  if (!src) return <div className="grid min-w-0 gap-1.5">
    <p role="status" className="text-xs leading-relaxed text-fg">
      {t("미리보기를 열 수 없어요. 크기와 방향을 정해 바로 배치를 시도할 수 있어요.",
        "Preview unavailable. You can still set the size and direction and try placing the model.")}
    </p>
    <button type="button" className={button} onClick={onRetry}>
      <RotateCcw size={15} aria-hidden />{t("미리보기 다시 시도", "Retry preview")}
    </button>
  </div>;
  return <img key={src} src={src} alt={t("모델 배치 방향", "Model orientation") + " " + angle + "°"}
    onError={() => setViews("failed")} width={512} height={288}
    className="block aspect-video h-auto max-h-48 w-full min-w-0 rounded-xl border border-line bg-radial from-raised to-line object-contain" />;
}
