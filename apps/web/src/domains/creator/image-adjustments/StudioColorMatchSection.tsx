import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from "react";
import {
  getAuthSessionRevision,
  listeners as authListeners,
} from "@/domains/auth/public/session/auth-session-state";
import { buttonClass } from "@/shared/components/ui/button-utils";
import { useT } from "@/shared/lib/i18n";
import { StudioColorMatchPanel } from "../StudioColorMatchPanel";
import {
  encodeStudioColorMatchImage,
  loadStudioColorMatchImage,
  StudioColorMatchImageError,
} from "./studio-color-match-image";
import type { StudioAdvancedColorRgbaImage } from "../filter/advanced-color-filter-kernels";
import type { StudioEditorMutationTicket } from "../workspace/editor-scope";
import type { El, ImageEl } from "../studio-element-model";

export interface StudioColorMatchAuthority {
  readonly scopeKey: string;
  readonly capture: () => StudioEditorMutationTicket;
  readonly canApply: (ticket: StudioEditorMutationTicket) => boolean;
}

export interface StudioColorMatchSectionProps {
  readonly selected: ImageEl & Pick<El, "locked">;
  readonly readableImageSrc: string | null;
  readonly disabledReason: string | null;
  readonly authority: StudioColorMatchAuthority | null;
  readonly onPatch: (patch: Partial<El>) => void;
}

function subscribeAuth(listener: () => void): () => void {
  authListeners.add(listener);
  return () => { authListeners.delete(listener); };
}

export function StudioColorMatchSection(props: StudioColorMatchSectionProps) {
  const authRevision = useSyncExternalStore(subscribeAuth, getAuthSessionRevision, () => 0);
  const t = useT();
  const { selected, authority, readableImageSrc, disabledReason } = props;
  if (disabledReason || !authority || !readableImageSrc || selected.locked) {
    return <p role="status" className="text-xs leading-relaxed text-fg [word-break:keep-all]">
      {disabledReason || t("studio.imageAdjustments.colorMatch.unavailable")}
    </p>;
  }
  const sourceKey = JSON.stringify([authRevision, authority.scopeKey, selected.id, selected.src, readableImageSrc]);
  return <StudioColorMatchSession key={sourceKey} {...props} authority={authority}
    readableImageSrc={readableImageSrc} authRevision={authRevision} />;
}

function StudioColorMatchSession({
  authority, readableImageSrc, authRevision, onPatch,
}: StudioColorMatchSectionProps & {
  readonly authority: StudioColorMatchAuthority;
  readonly readableImageSrc: string;
  readonly authRevision: number;
}) {
  const t = useT();
  const [attempt, setAttempt] = useState(0);
  const [loaded, setLoaded] = useState<{
    image: StudioAdvancedColorRgbaImage;
    ticket: StudioEditorMutationTicket;
  } | null>(null);
  const [phase, setPhase] = useState<"loading" | "ready" | "encoding" | "error" | "cancelled">("loading");
  const [errorKey, setErrorKey] = useState("studio.imageAdjustments.colorMatch.failed");
  const alive = useRef(false);
  const latest = useRef({ authority, onPatch });
  const operation = useRef<AbortController | null>(null);

  useLayoutEffect(() => { latest.current = { authority, onPatch }; }, [authority, onPatch]);
  useLayoutEffect(() => {
    alive.current = true;
    return () => { alive.current = false; operation.current?.abort(); };
  }, []);

  function isCurrent(ticket: StudioEditorMutationTicket, controller: AbortController): boolean {
    return alive.current && !controller.signal.aborted && getAuthSessionRevision() === authRevision
      && latest.current.authority.scopeKey === authority.scopeKey
      && latest.current.authority.canApply(ticket);
  }

  useEffect(() => {
    const controller = new AbortController();
    const ticket = latest.current.authority.capture();
    operation.current = controller;
    setLoaded(null);
    setPhase("loading");
    const current = () => alive.current && !controller.signal.aborted
      && getAuthSessionRevision() === authRevision && latest.current.authority.canApply(ticket);
    if (!current()) {
      setErrorKey("studio.imageAdjustments.colorMatch.changed");
      setPhase("error");
      operation.current = null;
      return () => controller.abort();
    }
    void loadStudioColorMatchImage(readableImageSrc, controller.signal).then((image) => {
      if (!alive.current || controller.signal.aborted) return;
      if (!current()) {
        setErrorKey("studio.imageAdjustments.colorMatch.changed");
        setPhase("error");
        return;
      }
      setLoaded({ image, ticket });
      setPhase("ready");
    }).catch((error: unknown) => {
      if (!alive.current || controller.signal.aborted) return;
      setErrorKey(error instanceof StudioColorMatchImageError && error.code === "size"
        ? "studio.imageAdjustments.colorMatch.size" : "studio.imageAdjustments.colorMatch.readFailed");
      setPhase("error");
    }).finally(() => { if (operation.current === controller) operation.current = null; });
    return () => controller.abort();
  }, [attempt, readableImageSrc, authRevision]);

  async function apply(image: StudioAdvancedColorRgbaImage): Promise<void> {
    if (!loaded || operation.current) return;
    const controller = new AbortController();
    if (!isCurrent(loaded.ticket, controller)) {
      setLoaded(null);
      setErrorKey("studio.imageAdjustments.colorMatch.changed");
      setPhase("error");
      return;
    }
    if (image.width !== loaded.image.width || image.height !== loaded.image.height) {
      setErrorKey("studio.imageAdjustments.colorMatch.failed");
      setPhase("error");
      return;
    }
    operation.current = controller;
    setPhase("encoding");
    try {
      const dataUrl = await encodeStudioColorMatchImage(image, controller.signal);
      if (!alive.current || controller.signal.aborted) return;
      if (!isCurrent(loaded.ticket, controller)) {
        setLoaded(null);
        setErrorKey("studio.imageAdjustments.colorMatch.changed");
        setPhase("error");
        return;
      }
      latest.current.onPatch({ src: dataUrl });
      // 실제 호스트는 원본 변경으로 세션을 교체한다. 같은 입력 콜백도 중복 커밋하지 않는다.
      setLoaded(null);
      setPhase("ready");
    } catch (error) {
      if (!alive.current || controller.signal.aborted) return;
      setErrorKey(error instanceof StudioColorMatchImageError && error.code === "size"
        ? "studio.imageAdjustments.colorMatch.size" : "studio.imageAdjustments.colorMatch.failed");
      setPhase("error");
    } finally {
      if (operation.current === controller) operation.current = null;
    }
  }

  const busy = phase === "loading" || phase === "encoding";
  return <div data-testid="studio-color-match-section" className="min-w-0 space-y-2 [word-break:keep-all]">
    <p className="text-xs leading-relaxed text-fg-2">{t("studio.imageAdjustments.colorMatch.localHint")}</p>
    {busy ? <p role="status" className="text-xs text-fg">{t(phase === "loading"
      ? "studio.imageAdjustments.colorMatch.loading" : "studio.imageAdjustments.colorMatch.encoding")}</p> : null}
    {phase === "error" ? <p role="alert" className="text-xs leading-relaxed text-fg">{t(errorKey)}</p> : null}
    {phase === "cancelled" ? <p role="status" className="text-xs text-fg">{t("studio.imageAdjustments.colorMatch.cancelled")}</p> : null}
    {loaded ? <fieldset disabled={phase !== "ready"} className="min-w-0 border-0 p-0">
      <StudioColorMatchPanel sourceImage={loaded.image} onApply={(image) => { void apply(image); }} />
    </fieldset> : null}
    {busy ? <button type="button" className={buttonClass({ variant: "outline", size: "sm", className: "min-h-11 min-w-11 whitespace-normal" })}
      onClick={() => { operation.current?.abort(); operation.current = null; setLoaded(null); setPhase("cancelled"); }}>
      {t("studio.imageAdjustments.colorMatch.cancel")}
    </button> : phase === "error" || phase === "cancelled" || !loaded ? <button type="button"
      className={buttonClass({ variant: "outline", size: "sm", className: "min-h-11 min-w-11 whitespace-normal" })}
      onClick={() => setAttempt((value) => value + 1)}>{t("studio.imageAdjustments.colorMatch.retry")}</button> : null}
  </div>;
}
