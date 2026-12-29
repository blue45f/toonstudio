import { Check } from "lucide-react";
import { useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import { Box3, DirectionalLight, HemisphereLight, NeutralToneMapping, OrthographicCamera, Scene, Vector3 } from "three";

import { studioFloorPropId } from "../../contracts/studio-floor-prop";
import { STUDIO_FOCUS_RING } from "../../studio-panel-ui";
import { acquireStudioVrmPropAsset } from "../../vrm/studio-vrm-prop-asset-runtime";
import { handPropLabel } from "../../vrm/studio-vrm-prop-hands";
import { studioFurnitureSaveNotice } from "../../vrm/studio-vrm-scene-objects";
import { isStudioVrmPropSelectable } from "../../vrm/studio-vrm-prop-quality-policy";
import { propDefById, type PropInstance } from "../../vrm/studio-vrm-props";
import {
  acquireCharacterShaperOffscreenRenderer, allowCharacterShaperOffscreenRetry, encodeCharacterShaperCanvas,
  enqueueCharacterShaperOffscreenJob,
} from "./character-sculpt-offscreen-renderer";

import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { cn } from "@/shared/lib/utils";

// 접힌 목록을 열 때는 윤곽만 표시한다. 원본 파일은 선택한 가구에만 요청한다.
const icons = [
  ["blender_school_desk", "M4 13l4-5h24l4 5v3H4zM4 13h32M7 16v13h3V16m20 0v13h3V16M10 22h20m-12-3h4"],
  ["blender_vending_machine", "M9 3h22v26H9zM12 6h16v11H12zM12 12h16m-12-3v1m4-1v1m4-1v1m-8 4v1m4-1v1m4-1v1m2 5h2M14 23h12v3H14z"],
  ["blender_neon_bench", "M5 6h30v10H5zM5 11h30M7 16l-4 5v3h34v-3l-4-5M3 21h34M7 24v4h3v-4m20 0v4h3v-4"],
  ["blender_magic_chest", "M5 27V13q0-7 7-7h16q7 0 7 7v14zM5 16h12m6 0h12M17 14h6v6h-6zM11 27V14q0-8 6-8m12 21V14q0-8-6-8"],
] as const;
const furniture = icons.flatMap(([id, path]) => {
  const entryId = studioFloorPropId(id);
  const source = propDefById(id)?.geometrySource;
  return entryId && source?.kind === "gltf" && isStudioVrmPropSelectable(id)
    ? [{ id, entryId, source, path }] : [];
});
type Furniture = typeof furniture[number];
const size = { width: 384, height: 216 };

/** 내려받는 동안 얼굴·헤어 대기열을 점유하지 않는다. 그리기와 인코딩만 같은 캔버스에서 직렬로 처리한다. */
async function thumbnail(item: Furniture, signal: AbortSignal) {
  const lease = await acquireStudioVrmPropAsset(item.id, item.source, { signal });
  try {
    const url = await enqueueCharacterShaperOffscreenJob(() => {
      const renderer = acquireCharacterShaperOffscreenRenderer(size);
      if (!renderer) return null;
      const scene = new Scene();
      const key = new DirectionalLight(0xffffff, 2.2);
      key.position.set(-3, 5, 4);
      scene.add(lease.object, key, new HemisphereLight(0xffffff, 0xc4c9d4, 1.7));
      const bounds = new Box3().setFromObject(lease.object);
      const extent = bounds.getSize(new Vector3()).length();
      if (!Number.isFinite(extent) || extent <= 0) return null;
      const center = bounds.getCenter(new Vector3());
      const camera = new OrthographicCamera(-1, 1, 1, -1, extent * 0.01, extent * 6);
      camera.position.copy(center).addScaledVector(new Vector3(0.45, 0.36, 1), extent * 2);
      camera.lookAt(center);
      camera.updateMatrixWorld();
      const span = bounds.applyMatrix4(camera.matrixWorldInverse).getSize(new Vector3());
      const aspect = size.width / size.height;
      const half = Math.max(span.y, span.x / aspect) * 0.55;
      camera.top = half;
      camera.bottom = -half;
      camera.left = -half * aspect;
      camera.right = half * aspect;
      camera.updateProjectionMatrix();
      renderer.toneMapping = NeutralToneMapping;
      renderer.render(scene, camera);
      return renderer.getContext().isContextLost() ? null : encodeCharacterShaperCanvas(renderer.domElement);
    }, { signal });
    return typeof url === "string" ? url : null;
  } finally {
    lease.release();
  }
}

function FurniturePreview({ item, label }: { readonly item: Furniture; readonly label: string }) {
  const bt = useBilingual("CharacterFurniturePlacement");
  const [attempt, setAttempt] = useState(0);
  const [image, setImage] = useState<string | null>();
  useEffect(() => {
    const controller = new AbortController();
    let blob: string | undefined;
    void thumbnail(item, controller.signal).then(url => {
      if (url?.startsWith("blob:")) {
        if (controller.signal.aborted) URL.revokeObjectURL(url);
        else blob = url;
      }
      if (!controller.signal.aborted) setImage(url);
    }, () => {
      if (!controller.signal.aborted) setImage(null);
    });
    return () => {
      controller.abort();
      if (blob) URL.revokeObjectURL(blob);
    };
  }, [item, attempt]);
  return (
    <div className={cn("grid w-full min-w-0 grid-cols-1 place-items-center rounded-xl border border-line bg-raised text-center text-fg-2",
      image !== null ? "aspect-video max-h-32" : "col-span-full")}>
      {image === undefined ? <p role="status">{bt("미리보기 준비 중…", "Loading preview…")}</p>
        : image ? <img src={image} alt={bt("{name} 원본 미리보기", "{name} preview").replace("{name}", label)}
          width={size.width} height={size.height} className="block h-auto max-h-32 min-w-0 w-full object-contain" onError={() => setImage(null)} />
        : <div className="grid justify-items-center gap-1 p-1">
          <p role="status">{bt("미리보기 없이도 배치할 수 있어요.", "You can place this without a preview.")}</p>
          <button type="button" className={cn("min-h-11 min-w-11 rounded-lg border border-line bg-card px-2 font-semibold", STUDIO_FOCUS_RING)}
            onClick={() => {
              allowCharacterShaperOffscreenRetry();
              setImage(undefined);
              setAttempt(value => value + 1);
            }}>{bt("미리보기 다시 시도", "Retry preview")}</button>
        </div>}
    </div>
  );
}

export default function CharacterFurniturePlacement({ items, onPlace }: {
  readonly items: readonly PropInstance[];
  readonly onPlace: (entryId: string) => void;
}) {
  const bt = useBilingual("CharacterFurniturePlacement");
  const description = useId();
  const [selected, setSelected] = useState<Furniture | null>(null);
  const confirm = useRef<HTMLButtonElement>(null);
  const attached = new Set(items.map(item => studioFloorPropId(item.propId)).filter(Boolean));
  if (selected && attached.has(selected.entryId)) setSelected(null);
  const label = selected ? handPropLabel(selected.id, bt) : "";
  useLayoutEffect(() => {
    // 모바일 시트 아래에 생긴 확인 버튼을 노출하되 초점은 고른 가구에 둔다.
    if (selected) confirm.current?.scrollIntoView?.({ block: "nearest", inline: "nearest" });
  }, [selected]);
  return (
    <div className="grid min-w-0 grid-cols-1 gap-2 py-1">
      <div role="group" aria-label={bt("장면에 놓을 가구", "Furniture for the scene")} className="grid min-w-0 grid-cols-2 gap-1.5">
        {furniture.map(option => {
          const active = option === selected;
          const disabled = attached.has(option.entryId);
          return (
            <button key={option.id} type="button" aria-pressed={active} disabled={disabled}
              onClick={() => setSelected(active ? null : option)}
              className={cn("relative grid min-h-11 min-w-11 justify-items-center gap-1 rounded-xl border px-1.5 py-2 font-semibold disabled:opacity-50",
                active ? "border-accent bg-accent-soft" : "border-line bg-card enabled:hover:bg-raised", STUDIO_FOCUS_RING)}>
              <svg aria-hidden viewBox="0 0 40 32" width="40" height="32" fill="none" stroke="currentColor"
                strokeWidth="1.5" strokeLinejoin="round" strokeLinecap="round" className="text-accent">
                <path d={option.path} />
              </svg>
              {active && <Check size={15} aria-hidden className="absolute right-1 top-1 text-accent" />}
              {handPropLabel(option.id, bt)}
              {disabled && <span>{bt("이미 장착됨", "Already equipped")}</span>}
            </button>
          );
        })}
      </div>
      {selected ? <div className="grid min-w-0 grid-cols-1 gap-2 max-md:grid-cols-[minmax(0,4fr)_minmax(0,7fr)] max-md:items-center max-md:gap-y-1">
        <FurniturePreview key={selected.id} item={selected} label={label} />
        <p id={description} className="min-w-0 leading-relaxed text-fg-2 max-md:leading-4">
          <strong className="text-fg">{label}</strong>
          {" · "}{studioFurnitureSaveNotice(bt)}
        </p>
        <button type="button" ref={confirm} aria-describedby={description}
          className={cn("col-span-full min-h-11 min-w-11 rounded-xl bg-accent px-2 py-1 font-bold text-on-accent hover:bg-accent-hover", STUDIO_FOCUS_RING)}
          onClick={() => {
            if (attached.has(selected.entryId)) return;
            setSelected(null);
            onPlace(selected.entryId);
          }}>
          {bt("저장하고 장면에 놓기", "Save and place in scene")}
        </button>
      </div> : <p className="leading-relaxed text-fg-2">{attached.size
        ? bt("이미 장착한 가구는 고급 편집 > 소품에서 먼저 해제하세요.", "Remove equipped furniture in Advanced editing > Props first.")
        : bt("인물 옆에 놓을 가구를 하나 고르세요.", "Choose one item to place beside the character.")}</p>}
    </div>
  );
}
