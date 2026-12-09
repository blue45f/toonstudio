"""로컬 SDXL·IP-Adapter 추론. 모델 다운로드나 성공 모양의 대체 이미지를 만들지 않는다."""
from __future__ import annotations
import hashlib, json
from pathlib import Path

MODEL = 'stabilityai/stable-diffusion-xl-base-1.0'
ADAPTER = 'h94/IP-Adapter/sdxl_models/ip-adapter-plus_sdxl_vit-h.safetensors'

def run_story_image_items(directory, request, generate, report):
    """소재 의존 순서대로 실행한다. generate 주입은 CPU 계약 시험에서만 사용한다."""
    from PIL import Image
    uploads = dict(zip(request['assets'], request['inputs'], strict=True))
    generated = {}; files = []; records = []; total = len(request['items'])
    for index, item in enumerate(request['items']):
        reference_paths = []
        for ref in item['references']:
            reference_paths.append(uploads[ref['id']] if ref['source'] == 'upload' else str(generated[ref['id']]))
        report(5 + 85 * index / total, f'generating-{item["kind"]}-{index + 1}')
        image = generate(item, reference_paths, request['seed'] + index, index, total)
        if not isinstance(image, Image.Image) or image.size != (item['width'], item['height']):
            raise ValueError('Model returned invalid image dimensions')
        name = f'{item["kind"]}-{index:03d}.png'
        image.convert('RGB').save(directory / name, format='PNG')
        digest = hashlib.sha256((directory / name).read_bytes()).hexdigest()
        generated[item['id']] = directory / name; files.append(name)
        records.append({'id': item['id'], 'kind': item['kind'], 'name': name, 'width': item['width'], 'height': item['height'],
                        'sha256': digest, 'seed': request['seed'] + index, 'prompt': item['prompt'], 'references': item['references']})
    manifest = {'version': 1, 'mode': 'storyboard-images', 'model': MODEL, 'adapter': ADAPTER, 'items': records,
                'disclosure': 'AI generated. Reference roles guide the prompt; identity, pose and style fidelity require review.'}
    (directory / 'storyboard-images.json').write_text(json.dumps(manifest, ensure_ascii=False, indent=2), encoding='utf8')
    return files + ['storyboard-images.json']

def storyboard_images(directory, request):
    import torch
    from PIL import Image
    from diffusers import AutoencoderKL, StableDiffusionXLPipeline
    from transformers import CLIPVisionModelWithProjection
    from engines import model_root, tensor_device, progress, callback
    if tensor_device() != 'cuda': raise RuntimeError('Storyboard image diffusion requires a CUDA worker')
    root = model_root(); progress(directory, 2, 'loading-sdxl-ip-adapter')
    encoder = CLIPVisionModelWithProjection.from_pretrained(str(root / 'ip-adapter/models/image_encoder'), torch_dtype=torch.float16, local_files_only=True, use_safetensors=True)
    vae = AutoencoderKL.from_pretrained(str(root / 'sdxl'), subfolder='vae', torch_dtype=torch.float32, local_files_only=True, use_safetensors=True)
    pipe = StableDiffusionXLPipeline.from_pretrained(str(root / 'sdxl'), vae=vae, image_encoder=encoder, torch_dtype=torch.float16, local_files_only=True, use_safetensors=True)
    pipe.load_ip_adapter(str(root / 'ip-adapter'), subfolder='sdxl_models', weight_name='ip-adapter-plus_sdxl_vit-h.safetensors', image_encoder_folder=None, local_files_only=True, use_safetensors=True)
    pipe.enable_model_cpu_offload(); pipe.enable_vae_tiling()
    def generate(item, paths, seed, index, total):
        images = []
        for path in paths:
            with Image.open(path) as reference: images.append(reference.convert('RGB'))
        # 참조 없는 소재는 scale 0으로 일반 text-to-image 추론을 사용한다.
        # 로드된 adapter의 필수 임베딩 입력은 이 경우에도 함께 전달해야 한다.
        pipe.set_ip_adapter_scale(0.65 if images else 0.0)
        conditioning = images or [Image.new('RGB', (224, 224), 'black')]
        roles = ', '.join(f'{position + 1}: {ref["role"]}' for position, ref in enumerate(item['references']))
        prompt = item['prompt'] + (f' Reference image roles in order: {roles}.' if roles else '')
        result = pipe(prompt=prompt, negative_prompt=request['negativePrompt'] or 'text, captions, speech bubbles, watermark, malformed hands, extra limbs',
                      ip_adapter_image=[conditioning], width=item['width'], height=item['height'], num_inference_steps=request['steps'], guidance_scale=6.0,
                      generator=torch.Generator(device='cpu').manual_seed(seed),
                      callback_on_step_end=callback(directory, 5 + 85 * index / total, 85 / total, request['steps'], f'generating-{item["id"]}'))
        if len(result.images) != 1: raise RuntimeError('Model did not produce exactly one image')
        return result.images[0]
    return run_story_image_items(directory, request, generate, lambda percent, stage: progress(directory, percent, stage))
