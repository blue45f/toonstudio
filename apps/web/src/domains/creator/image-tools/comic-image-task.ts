import type { UserAiImageSourceListener } from "@/shared/ai/user-ai-transport";
import type { StudioAiResolvedImageReference } from "../ai/studio-ai-reference-images";
import type { StudioAiImageSize } from "../ai/studio-ai-client";
import { studioPersonalImageRoutes } from "../ai/studio-ai-personal-image-route";
import { studioImageAiProviderContext } from "../ai/studio-ai-provenance-recorder";
import type { StudioPublishAiProvenance } from "../studio-publish-preflight";
import { checkedComicImage } from "./comic-image-io";
import { comicTools } from "./comic-tool-catalog";

export const angles = ["Eye level","Close-up","Wide shot","Low angle","High angle","Bird's eye","Worm's eye","Three-quarter","Profile","Back view","Over the shoulder","Dutch angle"];
export const expressions = ["Joy","Sorrow","Anger","Surprise","Fear","Disgust","Confusion","Blush","Grin","Suspicion","Awe","Relief","Determination","Fatigue","Curiosity","Neutral"];
export const dresses = ["Casual","School uniform","Suit","Traditional","Sportswear","Raincoat","Workwear","Evening dress","Winter coat","Travel outfit","Fantasy armor","Pajamas","Custom"];
export const patterns = ["Round","Square","Line","Crosshatch","Noise"];
export const sizes:StudioAiImageSize[] = ["1024x1024","1024x1792","1792x1024"];
export const roles = ["character","style","prop","location"] as const;
export interface ComicOptions {
  toolId:string; prompt:string; source:string; guide?:string | undefined; references:readonly StudioAiResolvedImageReference[];
  size:StudioAiImageSize; style:string; option:string; density:number; sourceLanguage:string; targetLanguage:string;
  rotation:number; tilt:number; zoom:number;
}
export function choices(id:string) {
  if (id==="camera-angle") return angles;
  if (id==="character-expression") return expressions;
  if (id==="character-outfit") return dresses;
  if (id==="screentone") return patterns;
  return [];
}

export function imageRequest(input:ComicOptions) {
  const tool = comicTools.find(t=>t.id===input.toolId);
  if (!tool || !["generate","edit","page","pose","tone"].includes(tool.engine)) throw Error("이미지 작업을 다시 선택하세요.");
  if (!sizes.includes(input.size) || input.references.length>4 || input.prompt.length>6000 || input.style.length>160)
    throw Error("이미지 크기·참조 수·입력 길이를 확인하세요.");
  const editable = ["edit","pose","tone"].includes(tool.engine);
  if (editable && !input.source) throw Error("편집할 원본을 먼저 선택하세요.");
  const guided = tool.engine==="page" || tool.engine==="pose";
  if (guided && !input.guide) throw Error("구도 또는 포즈를 먼저 그려 주세요.");
  const validOptions = choices(tool.id);
  if (validOptions.length && !validOptions.includes(input.option)) throw Error("세부 옵션을 선택해 주세요.");
  const parts = [tool.instruction, input.prompt.trim(), input.style.trim(), validOptions.length ? input.option : ""];
  if (tool.id==="camera-angle") {
    const {rotation,tilt,zoom}=input;
    if (![rotation,tilt,zoom].every(Number.isFinite) || Math.abs(rotation)>180 || Math.abs(tilt)>90 || zoom<0.5 || zoom>4) throw Error("카메라 범위를 확인하세요.");
    parts.push("Orbit "+rotation+"°, tilt "+tilt+"°, zoom "+zoom+"x.");
  }
  if (tool.engine==="tone") {
    if (!Number.isInteger(input.density) || input.density<0 || input.density>100) throw Error("톤 농도를 확인하세요.");
    parts.push("Density "+input.density+"%.");
  }
  if (tool.id==="comic-translator") {
    if (![input.sourceLanguage,input.targetLanguage].every(v=>v.trim() && v.length<=40)) throw Error("번역 언어를 확인하세요.");
    parts.push("From "+input.sourceLanguage+" to "+input.targetLanguage);
  }
  const references:StudioAiResolvedImageReference[]=[];
  if (editable) references.push({referenceId:"original",role:tool.group==="character"?"character":"method",dataUrl:input.source,label:"Original image",guidance:"Edit this source, preserving undesignated details."});
  if (guided && input.guide) references.push({referenceId:"structure",role:"method",dataUrl:input.guide,label:"Layout guide",guidance:"Match geometry, never reproduce guide marks."});
  for(const [i,ref] of input.references.entries()){
    if (!roles.some(role=>role===ref.role)) throw Error("참조 역할을 확인하세요.");
    references.push({dataUrl:ref.dataUrl,role:ref.role,referenceId:"sample-"+i});
  }
  return {references,prompt:parts.filter(Boolean).join("\n"),action:tool.id==="comic-translator"?"translated" as const:editable?"edited" as const:"generated" as const};
}

export async function runComicImage(input:ComicOptions, signal:AbortSignal) {
  const request=imageRequest(input);
  const selected=studioPersonalImageRoutes()[0];
  if (!selected) throw Error("AI 설정에서 사용할 수 있는 이미지 연결을 선택하세요.");
  const {baseUrl,apiKey,imageModel,textModel,imageEditPath,imageGenerationPath,chatCompletionsPath,routeId}=selected;
  const settings={baseUrl,apiKey,imageModel,textModel,imageEditPath,imageGenerationPath,chatCompletionsPath,routeId};
  const verify=()=>{
    signal.throwIfAborted();
    const current=studioPersonalImageRoutes()[0];
    if (!current || current.routeId!==routeId || current.apiKey!==apiKey || current.imageModel!==imageModel || current.baseUrl!==baseUrl
      || current.imageEditPath!==imageEditPath || current.imageGenerationPath!==imageGenerationPath) throw Error("AI 연결이 변경되었습니다. 설정을 다시 확인하세요.");
  };
  for(const ref of request.references) await checkedComicImage(ref.dataUrl,signal);
  const client=await import("../ai/studio-ai-client");
  verify();
  let context=studioImageAiProviderContext(settings);
  const onImageSource:UserAiImageSourceListener=source=>{context=studioImageAiProviderContext(source);};
  const result=request.references.length
    ? await client.generateImageWithRoleReferences(settings,request.references,request.prompt,{signal,onImageSource})
    : await client.generateBackgroundImage(settings,request.prompt,{size:input.size,signal,onImageSource});
  verify();
  if (!result.ok) throw Error(result.error);
  const image=await checkedComicImage(result.data.dataUrl,signal);
  verify();
  const provenance:StudioPublishAiProvenance={action:request.action,provider:context.provider,transport:"byok",createdAt:new Date().toISOString(),model:context.model};
  return {...image,provenance};
}
