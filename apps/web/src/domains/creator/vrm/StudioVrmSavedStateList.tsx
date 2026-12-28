import { Trash2 } from "lucide-react";
import { Fragment, useLayoutEffect, useRef, useState } from "react";

import { STUDIO_FOCUS_RING } from "../studio-panel-ui";
import { useStudioVrmBilingual } from "./studio-vrm-i18n";
import { cx } from "./studio-vrm-poser-helpers";
import { useSceneStagingText } from "./studio-vrm-scene-staging-i18n";

import type { FullVrmState } from "./studio-vrm-poser-utils";
import type { StudioVrmPoserHost } from "./StudioVrmPoserHost";

type OpenRequest = {
  name: string;
  source: FullVrmState;
  modelId: string;
  vrm: StudioVrmPoserHost["vrm"];
};
type OpenStatus = { request: OpenRequest; result: "pending" | "changed" | "differentModel" | "failed" };

/** 호스트가 화면을 갱신하기 전에 같은 이름으로 다시 저장하거나 모델을 바꾼 경우도 확인한다. */
function matchesCurrentSource(h: StudioVrmPoserHost, request: OpenRequest) {
  return h.savedFullStatesRef.current[request.name] === request.source
    && h.activeModelIdRef.current === request.modelId && h.vrmRef.current === request.vrm;
}

export function StudioVrmSavedStateList({ h }: { h: StudioVrmPoserHost }) {
  const text = useSceneStagingText();
  const bt = useStudioVrmBilingual("StudioVrmSavedStateList");
  const { savedFullStates, activeModelId, vrm, open } = h;
  const [status, setStatus] = useState<OpenStatus | null>(null);
  const pending = useRef<OpenRequest | null>(null);
  const busy = status?.result === "pending";

  // 원고 저장을 기다리는 동안 다른 저장본이나 캐릭터로 바뀌면 이전 요청의 응답을 받지 않는다.
  useLayoutEffect(() => {
    const request = status?.request;
    if (!request || (open && request.modelId === activeModelId && request.vrm === vrm
      && request.source === savedFullStates[request.name])) return;
    pending.current = null;
    setStatus(null);
  }, [activeModelId, open, savedFullStates, status, vrm]);
  useLayoutEffect(() => () => { pending.current = null; }, []);

  async function load(name: string) {
    if (pending.current || busy || !Object.hasOwn(savedFullStates, name)) return;
    const source = savedFullStates[name];
    const request = { name, source, modelId: activeModelId, vrm };
    if (!matchesCurrentSource(h, request)) {
      setStatus({ request, result: "changed" });
      return;
    }
    // 고급 편집에서만 저장한 상태는 원고가 없어 다른 캐릭터에도 적용할 수 있다.
    if (source.characterDocumentV3 !== undefined && source.modelId && source.modelId !== activeModelId) {
      setStatus({ request, result: "differentModel" });
      return;
    }
    pending.current = request;
    setStatus({ request, result: "pending" });
    let restored: boolean;
    try {
      restored = await h.handleLoadFullLocal(name) === true;
    } catch {
      restored = false;
    }
    if (pending.current !== request) return;
    pending.current = null;
    setStatus(restored || !matchesCurrentSource(h, request) ? null : { request, result: "failed" });
  }

  const names = Object.keys(savedFullStates);
  if (!names.length) return null;
  const messages = {
    pending: bt("불러오는 중…", "Loading…"),
    changed: bt("캐릭터나 저장본이 바뀌었어요. 다시 선택해 주세요.", "The character or saved state changed. Select it again."),
    differentModel: bt("다른 캐릭터의 변형이에요. 기본 편집에서 원본 캐릭터를 먼저 열어 주세요.", "This look belongs to another character. Open the original character in basic editing first."),
    failed: bt("불러오기를 마치지 못했어요. 현재 원고와 저장 상태를 확인한 뒤 다시 시도해 주세요.", "Could not finish loading. Check the current document and save status, then try again."),
  };
  return (
    <div className="flex min-w-0 flex-wrap gap-1.5 pt-0.5 text-xs [word-break:keep-all] [overflow-wrap:anywhere]">
      {names.map((name) => {
        const selected = status?.request.name === name;
        return (
          <Fragment key={name}>
            <span className="inline-flex max-w-full items-stretch rounded-lg border border-line bg-card">
              <button
                type="button"
                disabled={!open || !vrm || h.status !== "ready" || (busy && !selected)}
                aria-disabled={busy && selected ? true : undefined}
                aria-busy={busy && selected ? true : undefined}
                onClick={() => void load(name)}
                className={cx("min-h-11 min-w-11 rounded-l-lg px-2 py-1 font-medium text-fg-2 hover:bg-raised hover:text-fg disabled:opacity-45 aria-busy:cursor-wait", STUDIO_FOCUS_RING)}
              >
                {name}
              </button>
              <button
                type="button"
                disabled={h.vrmCreativeReadOnly || busy}
                onClick={() => h.handleDeleteFullLocal(name)}
                aria-label={text("deleteState", { name })}
                className={cx("grid min-h-11 min-w-11 shrink-0 place-items-center rounded-r-lg border-l border-line text-fg-2 hover:text-bad disabled:opacity-45", STUDIO_FOCUS_RING)}
              >
                <Trash2 size={14} aria-hidden />
              </button>
            </span>
            {selected && status && (
              <p role={busy ? "status" : "alert"} className={cx("basis-full leading-relaxed", busy ? "text-fg-2" : "text-danger")}>
                {name} · {messages[status.result]}
              </p>
            )}
          </Fragment>
        );
      })}
    </div>
  );
}
