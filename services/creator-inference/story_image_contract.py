"""컷·참조 수를 제한하고 생성 소재를 먼저 배치하는 콘티 이미지 계약."""
from contracts import identifier, integer, text

ROLES = {'character', 'location', 'prop', 'style', 'method'}

def validate_story_images(value):
    if set(value) - {'mode', 'assets', 'items', 'seed', 'steps', 'negativePrompt'}:
        raise ValueError('Unknown storyboard image option')
    assets = value.get('assets')
    if not isinstance(assets, list) or len(assets) > 32:
        raise ValueError('Use at most 32 uploaded references per batch')
    assets = [identifier(asset) for asset in assets]
    if len(set(assets)) != len(assets): raise ValueError('Duplicate asset')
    items = value.get('items')
    if not isinstance(items, list) or not 1 <= len(items) <= 48:
        raise ValueError('Use 1 to 48 storyboard items per batch')
    seen = {}; output = []; counts = {'asset': 0, 'cut': 0}
    for item in items:
        if not isinstance(item, dict) or set(item) != {'id', 'kind', 'prompt', 'references', 'width', 'height'}:
            raise ValueError('Invalid storyboard item')
        item_id = text(item['id'], 64, 'item id')
        import re
        if not re.fullmatch(r'[a-z0-9][a-z0-9_-]{0,63}', item_id) or item_id in seen:
            raise ValueError('Invalid or duplicate storyboard item id')
        kind = item['kind']
        if not isinstance(kind, str) or kind not in counts: raise ValueError('Invalid storyboard item kind')
        counts[kind] += 1
        if counts[kind] > 24 or kind == 'asset' and counts['cut']:
            raise ValueError('Generate at most 24 assets first, then at most 24 cuts')
        prompt = text(item['prompt'], 2000, 'storyboard prompt')
        if not prompt: raise ValueError('A storyboard prompt is required')
        width = integer(item['width'], 256, 1536, 'image width')
        height = integer(item['height'], 256, 1536, 'image height')
        if width % 64 or height % 64 or width * height > 1_572_864:
            raise ValueError('Use dimensions divisible by 64 and at most 1.5 megapixels')
        refs = item['references']
        if not isinstance(refs, list) or len(refs) > 8:
            raise ValueError('Use at most 8 references per image; no reference is silently discarded')
        normalized = []; unique = set()
        for ref in refs:
            if not isinstance(ref, dict) or set(ref) != {'source', 'id', 'role'} or not isinstance(ref['role'], str) or ref['role'] not in ROLES:
                raise ValueError('Invalid image reference')
            source = ref['source']; ref_id = ref['id']
            if not isinstance(ref_id, str) or not isinstance(source, str) or source not in {'upload', 'generated'}:
                raise ValueError('Invalid image reference source')
            if source == 'upload' and ref_id not in assets or source == 'generated' and seen.get(ref_id) != 'asset':
                raise ValueError('Reference must be an owned upload or an earlier generated asset')
            identity = (source, ref_id, ref['role'])
            if identity in unique: raise ValueError('Duplicate image reference')
            unique.add(identity); normalized.append(dict(ref))
        output.append({'id': item_id, 'kind': kind, 'prompt': prompt, 'width': width, 'height': height, 'references': normalized})
        seen[item_id] = kind
    return {'mode': 'storyboard-images', 'assets': assets, 'items': output,
            'seed': integer(value.get('seed', 42), 0, 2**31 - 1 - len(items), 'seed'),
            'steps': integer(value.get('steps', 30), 10, 50, 'steps'),
            'negativePrompt': text(value.get('negativePrompt', ''), 2000, 'negative prompt')}
