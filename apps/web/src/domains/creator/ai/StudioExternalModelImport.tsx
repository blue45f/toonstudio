import { FileBox, Upload, X } from "lucide-react";
import { useId, useRef, useState } from "react";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { chooseStageAssetProfile } from "../bg3d/studio-stage-asset-profile";
import { readStudioModelSizeHint, type StudioModelSizeHint } from "./studio-model-size-hint";
import { resolveStudio3dUploadLimitPolicy, type Studio3dDeviceProfile } from "../import-safety/studio-3d-upload-limit-policy";
import { StudioAi3dModelPlacement, type GeneratedModelRole } from "./StudioAi3dModelPlacement";
import { aiStatusText } from "./studio-ai-status-i18n";
import type { StudioGeneratedModelInput } from "./studio-generated-3d-product-bridge";

const LINK = "inline-flex min-h-11 min-w-0 items-center justify-center rounded-lg border border-line bg-panel px-2 text-center text-xs font-semibold text-fg hover:border-accent focus-visible:outline-2 focus-visible:outline-accent";

/** 개인 작업 공간에서 직접 내보낸 GLB는 서버에 올리지 않고 현재 컷의 3D 가져오기 검사를 거친다. */
export function StudioExternalModelImport({ onInsert, initialRole = "prop", disabled = false, deviceProfile }: {
  readonly disabled?: boolean;
  readonly deviceProfile?: Studio3dDeviceProfile;
  readonly initialRole?: GeneratedModelRole;
  readonly onInsert?: ((input: Extract<StudioGeneratedModelInput, { file: File }>) => void) | undefined;
}) {
  const t = useBilingual("StudioExternalModelImport");
  const [source, setSource] = useState<{ id: number; file: File; profile: Studio3dDeviceProfile; hint: StudioModelSizeHint | undefined }>();
  const file = source?.file;
  const [error, setError] = useState("");
  const [reading, setReading] = useState(false);
  const request = useRef(0);
  const picker = useRef<HTMLInputElement>(null);
  const fileDetail = useId();
  const chooseLabel = t("이 기기의 GLB 파일", "GLB on this device");

  const select = async (selected: File) => {
    const id = ++request.current;
    setSource(undefined);
    setError("");
    setReading(true);
    try {
      const profile = deviceProfile ?? chooseStageAssetProfile({});
      const limit = resolveStudio3dUploadLimitPolicy({ profile }).maxLocalModelBytes;
      if (selected.size > limit) {
        setError(t(`이 기기에서는 ${limit / 1048576}MB 이하의 GLB를 선택해 주세요.`,
          `Choose a GLB of up to ${limit / 1048576} MB on this device.`));
        return;
      }
      if (!/\.glb$/iu.test(selected.name) || selected.size < 20) throw new Error("invalid-glb");
      const header = new DataView(await selected.slice(0, 20).arrayBuffer());
      if (id !== request.current) return;
      if (header.getUint32(0, true) !== 0x46546c67 || header.getUint32(4, true) !== 2
        || header.getUint32(8, true) !== selected.size || header.getUint32(16, true) !== 0x4e4f534a) {
        throw new Error("invalid-glb");
      }
      const hint = await readStudioModelSizeHint(selected, header);
      if (id !== request.current) return;
      if (hint?.flat) {
        setError(t("두께가 없는 모델이에요. 모델에 두께를 주고 GLB로 다시 내보내 주세요.",
          "This model has a flat dimension. Give it some thickness and export the GLB again."));
        return;
      }
      setSource({ id, file: selected, profile, hint });
    } catch {
      if (id === request.current) setError(t("GLB 파일을 읽지 못했어요. 모델을 GLB로 다시 내보내 주세요.",
        "Cannot read this GLB. Export the model again in GLB format."));
    } finally {
      if (id === request.current) setReading(false);
    }
  };

  const size = file && (file.size >= 1_048_576
    ? (file.size / 1_048_576).toFixed(1) + " MiB" : Math.ceil(file.size / 1024) + " KiB");
  return <section className="grid min-w-0 gap-2 rounded-xl border border-line bg-card/60 p-3 [word-break:keep-all]">
    <h4 className="text-sm font-bold text-fg">{aiStatusText("studio.aiStatus.gen3d.externalTitle", "외부에서 만든 모델")}</h4>
    {!file && <p className="text-xs leading-relaxed text-fg-2">
      {aiStatusText("studio.aiStatus.gen3d.externalHelp", "각 서비스에서 만든 모델을 GLB로 내보낸 뒤 선택하세요. 생성과 크레딧 사용은 해당 사이트에서 진행해요.")}
    </p>}
    {onInsert && <>
      <div className="flex min-w-0 items-center gap-1">
        <label className="relative flex min-h-14 min-w-0 flex-1 cursor-pointer items-center gap-2 overflow-hidden rounded-xl border border-dashed border-line bg-panel p-2.5 text-xs font-semibold text-fg hover:border-accent focus-within:outline-2 focus-within:outline-accent">
          {file ? <FileBox aria-hidden size={18} className="shrink-0 text-accent" />
            : <Upload aria-hidden size={18} className="shrink-0 text-accent" />}
          <span id={fileDetail} className="grid min-w-0 gap-0.5">
            <span className="truncate" title={file?.name}>{file?.name ?? t("GLB 파일 선택", "Choose a GLB")}</span>
            <span className="font-normal text-fg-2">{file
              ? size + " · " + t("파일 변경", "Change file")
              : t("기기에서 열기 · 생성 크레딧 사용 안 함", "Open locally · No generation credits")}</span>
          </span>
          <input ref={picker} type="file" disabled={disabled} accept=".glb,model/gltf-binary" aria-label={chooseLabel}
            aria-describedby={fileDetail} aria-invalid={Boolean(error)}
            className="absolute inset-0 h-full w-full min-w-0 cursor-pointer opacity-0"
            onChange={event => {
              const selected = event.currentTarget.files?.[0];
              event.currentTarget.value = "";
              if (selected) void select(selected);
            }} />
        </label>
        {file && <button type="button" disabled={disabled} aria-label={t("선택한 GLB 빼기", "Remove selected GLB")}
          className="grid size-11 shrink-0 place-items-center rounded-lg border border-line bg-panel text-fg-2 hover:text-fg"
          onClick={() => {
            request.current += 1;
            setError("");
            setSource(undefined);
            picker.current?.focus();
          }}>
          <X size={16} aria-hidden />
        </button>}
      </div>
      {reading && <p role="status" className="text-xs text-fg-2">{t("파일을 확인하고 있어요.", "Checking the file.")}</p>}
      {source && <StudioAi3dModelPlacement key={source.id} disabled={disabled} initialRole={initialRole}
        localSource={source}
        label={t("이 컷의 무대에 놓기", "Place on this panel’s stage")}
        onPlace={(placement) => {
          try { onInsert({ file: source.file, placement }); }
          catch { setError(t("현재 컷에서 열 수 없어요. 원고를 확인해 주세요.", "Cannot open this model. Check the active panel.")); }
        }} />}
      {error && <p role="alert" className="text-xs leading-relaxed text-fg">{error}</p>}
    </>}
    <div className="grid min-w-0 grid-cols-2 gap-2">
      <a href="https://3d.varco.ai/" target="_blank" rel="noopener noreferrer" className={LINK}>
        {t("VARCO 3D 열기", "Open VARCO 3D")}
      </a>
      <a href="https://studio.tripo3d.ai/" target="_blank" rel="noopener noreferrer" className={LINK}>
        {t("Tripo Studio 열기", "Open Tripo Studio")}
      </a>
      <a href="https://www.meshy.ai/discover" target="_blank" rel="noopener noreferrer" className={LINK}>
        {aiStatusText("studio.aiStatus.gen3d.openMeshyAgent", "Meshy Agent 열기")}
      </a>
      <a href="/studio/engines" target="_blank" rel="noopener noreferrer" className={LINK}>
        {aiStatusText("studio.aiStatus.gen3d.openBlender", "Blender 연동")}
      </a>
      {!onInsert && <a href="/studio/bg3d" target="_blank" rel="noopener noreferrer" className={LINK + " col-span-2"}>
        {aiStatusText("studio.aiStatus.gen3d.importExternalGlb", "GLB 가져오기")}
      </a>}
    </div>
  </section>;
}
