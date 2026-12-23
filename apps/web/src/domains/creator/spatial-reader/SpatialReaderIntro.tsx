import { Box, Compass, FileJson, Glasses, House, ImagePlus, ShieldCheck, Sparkles, type LucideIcon } from "lucide-react";
import { useState, type DragEvent } from "react";

import { ShowcaseStepStrip, type ShowcaseStep } from "../publishing/ShowcaseStates";

import { PageExtra } from "@/shared/components/scene/PageExtras";
import { SceneHead } from "@/shared/components/scene/SceneHead";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { cn } from "@/shared/lib/utils";

/**
 * 파일 고르기 카드 — 눌러서 고르거나 끌어다 놓는다. 입력은 시각적으로 숨기되 키보드로 초점이 가고,
 * 카드 전체에 초점 링을 보여 준다.
 */
function FilePickCard({
  icon: Icon,
  title,
  description,
  accept,
  multiple = false,
  disabled,
  acceptsFile,
  onFiles,
}: {
  icon: LucideIcon;
  title: string;
  description: string;
  accept: string;
  multiple?: boolean;
  disabled: boolean;
  acceptsFile: (file: File) => boolean;
  onFiles: (files: File[]) => void;
}) {
  const [dragging, setDragging] = useState(false);

  const onDragOver = (event: DragEvent<HTMLDivElement>) => {
    if (disabled) return;
    event.preventDefault();
    setDragging(true);
  };
  const onDrop = (event: DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    setDragging(false);
    if (disabled) return;
    const files = Array.from(event.dataTransfer.files).filter(acceptsFile);
    if (files.length) onFiles(multiple ? files : files.slice(0, 1));
  };

  return (
    <div
      onDragOver={onDragOver}
      onDragLeave={() => setDragging(false)}
      onDrop={onDrop}
      className={cn(
        "rounded-2xl border border-dashed transition-colors focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-accent",
        dragging ? "border-accent bg-accent-soft" : "border-line-strong bg-panel/50 hover:border-accent",
        disabled && "opacity-60",
      )}
    >
      <label className={cn("flex min-h-24 flex-col items-center justify-center gap-2 p-4 text-center", disabled ? "cursor-not-allowed" : "cursor-pointer")}>
        <Icon size={26} aria-hidden="true" className="text-accent" />
        <span className="text-sm font-semibold text-fg [word-break:keep-all]">{title}</span>
        <span className="sr-only">{description}</span>
        <input
          type="file"
          className="sr-only"
          accept={accept}
          multiple={multiple}
          disabled={disabled}
          onChange={(event) => {
            const files = Array.from(event.target.files ?? []);
            event.target.value = "";
            if (files.length) onFiles(files);
          }}
        />
      </label>
    </div>
  );
}

export function SpatialReaderIntro({
  busy,
  onOpenImages,
  onOpenBook,
  onOpenSample,
}: {
  busy: boolean;
  onOpenImages: (files: File[]) => void;
  onOpenBook: (file: File) => void;
  onOpenSample: () => void;
}) {
  const bt = useBilingual("StudioSpatialReader");
  const steps: readonly ShowcaseStep[] = [
    {
      icon: ImagePlus,
      title: bt("작품 열기", "Open a work"),
      description: bt("컷 이미지나 저장한 공간 웹툰 파일을 고르거나, 샘플로 바로 시작해요.", "Pick panel images or a saved spatial webtoon file, or start with the sample."),
    },
    {
      icon: Box,
      title: bt("일반·공간 보기로 감상", "Read in flat or spatial view"),
      description: bt("일반 보기로 읽다가 ‘공간 보기’를 켜면 컷이 3D 공간에 나란히 놓여요.", "Read flat, then turn on spatial view to line panels up in 3D."),
    },
    {
      icon: Glasses,
      title: bt("VR·AR로 넓히기(지원 기기)", "Go VR/AR (supported devices)"),
      description: bt("지원 기기에서는 VR로 들어가거나 AR로 방 안에 작품을 놓아요. 미지원 기기도 모든 컷을 읽을 수 있어요.", "On supported devices, enter VR or place the work in your room with AR. Every panel stays readable elsewhere."),
    },
  ];

  const imageRule = bt("PNG·JPEG·WebP, 컷당 8MB 이하, 1~32컷. 파일 이름 순서대로 열어요.", "PNG, JPEG or WebP up to 8MB each, 1–32 panels, opened in file-name order.");
  const fileRule = bt("이 화면에서 내보낸 작품 파일을 열면 자막·깊이 레이어와 감상 위치까지 이어져요.", "Open a file exported here to restore captions, depth layers and your reading position.");

  return (
    <section aria-labelledby="spatial-reader-title" className="flex flex-col gap-4">
      <SceneHead
        scene="popup"
        size="strip"
        title={bt("웹툰의 공간 안으로", "Step inside the webtoon")}
        titleId="spatial-reader-title"
        action={{ label: bt("샘플 작품으로 체험하기", "Try the sample work"), icon: Compass, onSelect: onOpenSample, disabled: busy }}
        moreLabel={bt("더보기", "More")}
        more={[
          { id: "generate", label: bt("생성형 스튜디오", "Generative studio"), icon: Sparkles, to: "/studio/generate" },
          { id: "studio", label: bt("스튜디오 홈", "Studio home"), icon: House, to: "/studio" },
        ]}
      />

      <div className="grid grid-cols-2 gap-3">
        <FilePickCard
          icon={ImagePlus}
          title={bt("컷 이미지 여러 장", "Several panel images")}
          description={imageRule}
          accept="image/png,image/jpeg,image/webp"
          multiple
          disabled={busy}
          acceptsFile={(file) => /^image\/(?:png|jpeg|webp)$/u.test(file.type)}
          onFiles={onOpenImages}
        />
        <FilePickCard
          icon={FileJson}
          title={bt("공간 웹툰 파일(JSON)", "Spatial webtoon file (JSON)")}
          description={fileRule}
          accept=".json,application/json"
          disabled={busy}
          acceptsFile={(file) => file.name.toLowerCase().endsWith(".json") || file.type === "application/json"}
          onFiles={(files) => {
            const [first] = files;
            if (first) onOpenBook(first);
          }}
        />
      </div>

      <PageExtra>
        <ShowcaseStepStrip label={bt("공간 리더 사용 순서", "How the spatial reader works")} steps={steps} />
        <ul className="m-0 grid list-none gap-1.5 p-0 text-xs leading-relaxed text-fg-2">
          <li>{bt("컷, 대사, 깊이 레이어를 그대로 보존하는 감상 모드예요. 일반 화면, VR, AR에서 같은 작품을 읽어요.", "A reading mode that preserves panels, dialogue and depth layers. Read the same work on a flat screen, in VR or in AR.")}</li>
          <li>{imageRule}</li>
          <li>{fileRule}</li>
          <li>{bt("내장된 예시 컷 3장으로 일반·공간 보기를 바로 체험해요. 예시 작품은 실제 게시물이 아니에요.", "Try flat and spatial views with three built-in sample panels. The sample is not a real publication.")}</li>
        </ul>
      <p className="flex items-start gap-2 rounded-2xl border border-line bg-card/60 px-4 py-3 text-xs leading-relaxed text-fg-2">
        <ShieldCheck size={15} aria-hidden className="mt-0.5 shrink-0 text-good" />
        <span>
          <strong className="font-semibold text-fg">{bt("권한 요청은 AR/VR 실행 버튼을 누를 때만 해요.", "Permissions are requested only when you press an AR/VR button.")}</strong>{" "}
          {bt(
            "이미지·작품 파일은 이 브라우저에서만 읽고 서버에 올리지 않아요. 감상 위치만 이 기기에 저장돼요.",
            "Images and work files are read in this browser only and never uploaded. Only your reading position is saved on this device.",
          )}
        </span>
      </p>
      </PageExtra>
    </section>
  );
}
