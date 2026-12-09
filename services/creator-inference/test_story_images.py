"""CPU fixtures assert contracts and persistence only; no model-quality claim."""
import copy, hashlib, json, time
import pytest
from PIL import Image
from fastapi.testclient import TestClient
from app import Runtime, create_app
from contracts import validate_job
from story_image_engine import run_story_image_items
from test_runtime import TOKEN, HEADERS, png, upload, wait_job

CAPS = {'enabled': True, 'engines': {'storyboard-images': {'configured': True, 'model': 'fixture'}}}
def item(identifier='asset-one', kind='asset', refs=None):
    return {'id': identifier, 'kind': kind, 'prompt': 'Clean line work and correct identity', 'references': refs or [], 'width': 256, 'height': 256}
def body(assets=None):
    return {'mode': 'storyboard-images', 'assets': assets or [], 'items': [item(), item('cut-one', 'cut', [{'source': 'generated', 'id': 'asset-one', 'role': 'character'}])], 'seed': 42, 'steps': 10, 'negativePrompt': ''}

def test_image_contract_preserves_all_roles_and_dependency_order():
    request = body(['1' * 32])
    request['items'][1]['references'] += [{'source': 'upload', 'id': '1' * 32, 'role': role} for role in ['location', 'prop', 'style', 'method']]
    validated = validate_job(request)
    assert validated['items'][1]['references'] == request['items'][1]['references']
    assert validate_job(body())['assets'] == []

@pytest.mark.parametrize('change', [
    lambda b: b['items'][0].update(kind=[]),
    lambda b: b['items'][0].update(id='../file'),
    lambda b: b['items'][0].update(width=1025),
    lambda b: b['items'][0].update(width=1536, height=1536),
    lambda b: b['items'][0].update(prompt='x' * 2001),
    lambda b: b['items'][0].update(references=[{'source': 'generated', 'id': 'asset-one', 'role': 'character'}]),
    lambda b: b['items'][0].update(references=[{'source': 'upload', 'id': '1' * 32, 'role': 'style'}]),
    lambda b: b['items'][0].update(references=[{'source': [], 'id': '1' * 32, 'role': 'style'}]),
    lambda b: b['items'][0].update(references=[{'source': 'upload', 'id': '1' * 32, 'role': []}]),
    lambda b: b['items'].append(item()),
    lambda b: b.update(items=[item(str(i), 'cut') for i in range(25)]),
    lambda b: b.update(items=[item(str(i)) for i in range(25)]),
    lambda b: b.update(items=[item('cut', 'cut'), item()]),
    lambda b: b.update(seed=2**31 - 1),
    lambda b: b.update(assets=['1' * 32] * 2),
    lambda b: b.update(url='http://arbitrary-worker-input'),
])
def test_invalid_image_request_fails_closed(change):
    request = body(); change(request)
    with pytest.raises(ValueError): validate_job(request)

def test_engine_passes_every_uploaded_and_generated_reference_and_writes_manifest(tmp_path):
    source = tmp_path / 'source.png'; source.write_bytes(png())
    request = body(['1' * 32]); request['inputs'] = [str(source)]
    request['items'][0]['references'] = [{'source': 'upload', 'id': '1' * 32, 'role': 'style'}]
    request['items'][1]['references'].append({'source': 'upload', 'id': '1' * 32, 'role': 'location'})
    calls = []
    def fixture_generate(target, paths, seed, index, total):
        calls.append((target['id'], list(paths), seed))
        assert all(__import__('pathlib').Path(path).is_file() for path in paths)
        return Image.new('RGB', (target['width'], target['height']), (index * 100, 10, 20))
    files = run_story_image_items(tmp_path, request, fixture_generate, lambda *args: None)
    assert files == ['asset-000.png', 'cut-001.png', 'storyboard-images.json']
    assert calls[0] == ('asset-one', [str(source)], 42)
    assert calls[1] == ('cut-one', [str(tmp_path / 'asset-000.png'), str(source)], 43)
    manifest = json.loads((tmp_path / 'storyboard-images.json').read_text())
    assert [entry['references'] for entry in manifest['items']] == [target['references'] for target in request['items']]
    for record in manifest['items']: assert hashlib.sha256((tmp_path / record['name']).read_bytes()).hexdigest() == record['sha256']

def test_engine_failure_never_writes_a_completed_manifest(tmp_path):
    def fail(*args): raise RuntimeError('no GPU/model')
    with pytest.raises(RuntimeError): run_story_image_items(tmp_path, body() | {'inputs': []}, fail, lambda *args: None)
    assert not (tmp_path / 'storyboard-images.json').exists()

def test_queue_survives_disconnect_and_lookup_does_not_resubmit(tmp_path):
    # Persist before starting the worker: simulates a disconnected browser and a runtime restart.
    runtime = Runtime(tmp_path, TOKEN, capability_reader=lambda: CAPS)
    first = runtime.submit('artist-one', 'story-images-idem-one', body())
    runtime.close()
    runs = []
    def runner(job, request):
        runs.append(job); (tmp_path / job / 'test.png').write_bytes(png()); return ['test.png']
    resumed = Runtime(tmp_path, TOKEN, runner=runner, capability_reader=lambda: CAPS)
    with TestClient(create_app(resumed)) as client:
        done = wait_job(client, first['id']); assert done['state'] == 'succeeded'
        for _ in range(3): assert client.get('/jobs/by-key/story-images-idem-one', headers=HEADERS).json()['job']['id'] == first['id']
        assert client.get('/jobs/by-key/story-images-idem-one', headers=HEADERS | {'x-creator-owner': 'other'}).json() == {'job': None}
        assert client.get('/jobs/by-key/story-images-idem-none', headers=HEADERS).json() == {'job': None}
        assert runs == [first['id']]
        replay = client.post('/jobs', json=body(), headers=HEADERS | {'idempotency-key': 'story-images-idem-one'})
        assert replay.json()['id'] == first['id']; assert runs == [first['id']]

def test_reference_upload_ownership_and_cancel_before_worker(tmp_path):
    runtime = Runtime(tmp_path, TOKEN, capability_reader=lambda: CAPS)
    # No lifespan: queued job cannot start and ownership checks remain the real API path.
    client = TestClient(create_app(runtime)); resource = upload(client)
    request = body([resource]); request['items'][0]['references'] = [{'source': 'upload', 'id': resource, 'role': 'style'}]
    other = client.post('/jobs', json=request, headers=HEADERS | {'x-creator-owner': 'other', 'idempotency-key': 'story-images-other-one'})
    assert other.status_code == 404
    admitted = client.post('/jobs', json=request, headers=HEADERS | {'idempotency-key': 'story-images-owner-one'})
    assert admitted.status_code == 202
    job = admitted.json()['id']; assert client.post('/jobs/' + job + '/cancel', headers=HEADERS).json()['state'] == 'cancelled'
    runtime.close()


def test_admission_rejection_is_explicit_and_bound_to_the_same_request_key(tmp_path):
    runtime = Runtime(tmp_path, TOKEN, capability_reader=lambda: {'enabled': False, 'engines': {}})
    with TestClient(create_app(runtime)) as client:
        response = client.post('/jobs', json=body(), headers=HEADERS | {'idempotency-key': 'story-images-rejected-one'})
        assert response.status_code == 503
        assert response.json()['detail']['code'] == 'INFERENCE_NOT_ADMITTED'
        assert response.json()['detail']['idempotencyKey'] == 'story-images-rejected-one'
        assert client.get('/jobs', headers=HEADERS).json() == {'jobs': []}


@pytest.mark.parametrize('status', [400, 404])
def test_pre_admission_input_failure_does_not_leave_an_ambiguous_receipt(tmp_path, status):
    runtime = Runtime(tmp_path, TOKEN, capability_reader=lambda: CAPS)
    with TestClient(create_app(runtime)) as client:
        request = body()
        if status == 400: request['items'][0]['width'] = 1025
        else:
            request['assets'] = ['a' * 32]
            request['items'][0]['references'] = [{'source': 'upload', 'id': 'a' * 32, 'role': 'style'}]
        response = client.post('/jobs', json=request, headers=HEADERS | {'idempotency-key': 'story-invalid-input-one'})
        assert response.status_code == status
        assert response.json()['detail']['code'] == 'INFERENCE_NOT_ADMITTED'
        assert response.json()['detail']['idempotencyKey'] == 'story-invalid-input-one'
        assert client.get('/jobs/by-key/story-invalid-input-one', headers=HEADERS).json() == {'job': None}


def test_reference_free_job_still_requires_real_free_worker_storage(tmp_path, monkeypatch):
    from types import SimpleNamespace
    runtime = Runtime(tmp_path, TOKEN, capability_reader=lambda: CAPS)
    monkeypatch.setattr('app.shutil.disk_usage', lambda _path: SimpleNamespace(free=1024))
    with TestClient(create_app(runtime)) as client:
        response = client.post('/jobs', json=body(), headers=HEADERS | {'idempotency-key': 'story-low-storage-one'})
        assert response.status_code == 507
        assert response.json()['detail']['code'] == 'INFERENCE_NOT_ADMITTED'
        assert client.get('/jobs', headers=HEADERS).json() == {'jobs': []}


def test_gpu_smoke_request_uses_owned_and_prior_generated_references():
    import importlib.util
    from pathlib import Path
    spec = importlib.util.spec_from_file_location('creator_gpu_smoke', Path(__file__).with_name('gpu-smoke.py'))
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    request = validate_job(module.storyboard_request('a' * 32))
    assert request['mode'] == 'storyboard-images'
    assert [item['kind'] for item in request['items']] == ['asset', 'cut', 'cut']
    assert request['items'][1]['references'][0]['id'] == request['items'][0]['id']
    assert len(request['items'][2]['references']) == 2
