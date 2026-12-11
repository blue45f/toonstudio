import { useState } from "react";
import { parseStudioProceduralSvgSource, type StudioProceduralSvgSource } from "@toonstudio/contracts/studio-procedural-svg";
import { parseStudioEditableFrameSource, type StudioEditableFrameSource } from "@toonstudio/contracts/studio-authoring-geometry";
import { StudioProceduralSvgSourceEditor } from "../lettering/StudioProceduralSvgSourceEditor";
import { StudioEditableFrameSourceEditor } from "../lettering/StudioEditableFrameSourceEditor";
import type { FrameEl, ImageEl } from "../studio-element-model";

export type StudioAuthoringSourceApply = (expected: ImageEl | FrameEl,
  source: StudioProceduralSvgSource | StudioEditableFrameSource) => Promise<boolean>;
interface Props {
  readonly element: ImageEl | FrameEl;
  readonly pageId: string;
  readonly disabled: boolean;
  readonly onApply?: StudioAuthoringSourceApply;
}
function SvgSource({ element, pageId, disabled, onApply, initial }: Props & { initial: StudioProceduralSvgSource }) {
  const [source, setSource] = useState(initial);
  return <StudioProceduralSvgSourceEditor source={source} onChange={setSource}
    targetKey={`${pageId}:${element.id}`} disabled={disabled || !onApply}
    onApply={(next) => onApply?.(element, next) ?? false} />;
}
function FrameSource({ element, pageId, disabled, onApply, initial }: Props & { initial: StudioEditableFrameSource }) {
  const [source, setSource] = useState(initial);
  return <StudioEditableFrameSourceEditor source={source} onChange={setSource}
    targetKey={`${pageId}:${element.id}`} disabled={disabled || !onApply}
    onApply={(next) => onApply?.(element, next) ?? false} />;
}

/** 미리보기는 문서 밖에 두고 적용할 때만 편집 명령이 하나의 이력을 만든다. */
export function StudioAuthoringSourceInspector(props: Props) {
  const { element } = props;
  if (element.type === "image") {
    const source = parseStudioProceduralSvgSource(element.proceduralSvg);
    return source ? <SvgSource {...props} key={JSON.stringify([props.pageId, element])} initial={source} /> : null;
  }
  const source = parseStudioEditableFrameSource(element.editableFrame);
  return source ? <FrameSource {...props} key={JSON.stringify([props.pageId, element])} initial={source} /> : null;
}
