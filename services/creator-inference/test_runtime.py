"""CPU tests cover contracts, authorization and durable job lifecycle, not model inference quality."""
import base64, hashlib, io, json, struct, time
from pathlib import Path
import pytest
from fastapi.testclient import TestClient
from PIL import Image
from app import Runtime, create_app
from contracts import validate_job, validate_glb, validate_upload, decode_chunk, CHUNK_SIZE
TOKEN='a-secure-test-token-with-at-least-32-characters'
HEADERS={'authorization':'Bearer '+TOKEN,'x-creator-owner':'artist-one'}
CAPS={'enabled':True,'engines':{mode:{'configured':True,'validation':'TEST DOUBLE ONLY'} for mode in ['image-to-video','image-to-3d','model-to-2d']}}
def png():
    f=io.BytesIO();Image.new('RGBA',(32,32),(20,50,80,255)).save(f,'PNG');return f.getvalue()
def upload(client,headers=HEADERS):
    data=png();r=client.post('/uploads',json={'mime':'image/png','bytes':len(data),'sha256':hashlib.sha256(data).hexdigest()},headers=headers);assert r.status_code==200,r.text;rid=r.json()['id']
    r=client.put(f'/uploads/{rid}/chunks/0',json={'data':base64.b64encode(data).decode()},headers=headers);assert r.status_code==200,r.text
    r=client.post(f'/uploads/{rid}/complete',headers=headers);assert r.status_code==200,r.text
    return rid
@pytest.fixture
def runtime(tmp_path):
    def runner(job,request):
        # Explicit test-only PNG. Production has no fake-success fallback or mock flag.
        (tmp_path/job/'test.png').write_bytes(png());return ['test.png']
    return Runtime(tmp_path,TOKEN,runner=runner,capability_reader=lambda:CAPS)
@pytest.fixture
def client(runtime):
    with TestClient(create_app(runtime)) as client:yield client

def body(asset):return {'mode':'image-to-video','assets':[asset],'prompt':'blink naturally'}
def submit(client,asset,key='idempotency-test-0001'):
    return client.post('/jobs',json=body(asset),headers=HEADERS|{'idempotency-key':key})
def wait_job(client,job):
    for _ in range(50):
        row=client.get('/jobs/'+job,headers=HEADERS).json()
        if row['state'] in {'succeeded','failed','cancelled','interrupted'}:return row
        time.sleep(.02)
    raise AssertionError('job did not terminate')

def test_auth_required(client):assert client.get('/jobs').status_code==401

def test_wrong_service_token(client):assert client.get('/capabilities',headers=HEADERS|{'authorization':'Bearer wrong'}).status_code==401

def test_upload_and_inference_lifecycle(client):
    asset=upload(client);r=submit(client,asset);assert r.status_code==202,r.text
    row=wait_job(client,r.json()['id']);assert row['state']=='succeeded';assert row['progress']==100
    artifact=row['artifacts'][0];data=client.get(f"/jobs/{row['id']}/artifacts/test.png/chunks/0",headers=HEADERS)
    assert data.status_code==200;assert hashlib.sha256(data.content).hexdigest()==artifact['sha256']
    assert client.get(f"/jobs/{row['id']}/artifacts/test.png/chunks/1",headers=HEADERS).status_code==404

def test_idempotency_same_request(client):
    asset=upload(client);a=submit(client,asset);b=submit(client,asset);assert a.json()['id']==b.json()['id']

def test_idempotency_different_request(client):
    asset=upload(client);submit(client,asset)
    assert client.post('/jobs',json=body(asset)|{'prompt':'different'},headers=HEADERS|{'idempotency-key':'idempotency-test-0001'}).status_code==409

def test_owner_isolation(client):
    asset=upload(client);job=submit(client,asset).json()['id'];wait_job(client,job)
    other=HEADERS|{'x-creator-owner':'artist-two'}
    assert client.get('/jobs/'+job,headers=other).status_code==404
    assert client.get(f'/jobs/{job}/artifacts/test.png',headers=other).status_code==404
    assert client.post(f'/uploads/{asset}/complete',headers=other).status_code==404
    assert client.get('/jobs',headers=other).json()=={'jobs':[]}

def test_hash_mismatch_rejected(client):
    data=png();rid=client.post('/uploads',json={'mime':'image/png','bytes':len(data),'sha256':'0'*64},headers=HEADERS).json()['id']
    client.put(f'/uploads/{rid}/chunks/0',json={'data':base64.b64encode(data).decode()},headers=HEADERS)
    assert client.post(f'/uploads/{rid}/complete',headers=HEADERS).status_code==400

def test_chunk_replay_and_conflict(client):
    data=png();rid=client.post('/uploads',json={'mime':'image/png','bytes':len(data),'sha256':hashlib.sha256(data).hexdigest()},headers=HEADERS).json()['id']
    a={'data':base64.b64encode(data).decode()};url=f'/uploads/{rid}/chunks/0'
    assert client.put(url,json=a,headers=HEADERS).status_code==200
    assert client.put(url,json=a,headers=HEADERS).status_code==200
    assert client.put(url,json={'data':base64.b64encode(b'x'*len(data)).decode()},headers=HEADERS).status_code==409

def test_incomplete_upload_rejected(client):
    rid=client.post('/uploads',json={'mime':'image/png','bytes':10,'sha256':'0'*64},headers=HEADERS).json()['id']
    assert client.post(f'/uploads/{rid}/complete',headers=HEADERS).status_code==409
    assert submit(client,rid).status_code==400

def test_failed_worker_never_succeeds(tmp_path):
    def fail(*args):raise RuntimeError('no model')
    runtime=Runtime(tmp_path,TOKEN,runner=fail,capability_reader=lambda:CAPS)
    with TestClient(create_app(runtime)) as client:
        row=wait_job(client,submit(client,upload(client)).json()['id']);assert row['state']=='failed';assert row['artifacts']==[]

def test_cancel_running_job(tmp_path):
    holder={}
    def run(job,request):
        for _ in range(100):
            if holder['runtime'].cancelled(job):return []
            time.sleep(.02)
        raise RuntimeError('cancel was not observed')
    runtime=Runtime(tmp_path,TOKEN,runner=run,capability_reader=lambda:CAPS);holder['runtime']=runtime
    with TestClient(create_app(runtime)) as client:
        job=submit(client,upload(client)).json()['id'];client.post(f'/jobs/{job}/cancel',headers=HEADERS)
        row=wait_job(client,job);assert row['state']=='cancelled';assert row['artifacts']==[]

def test_restart_marks_inflight_interrupted(tmp_path):
    runtime=Runtime(tmp_path,TOKEN,capability_reader=lambda:CAPS)
    request=json.dumps(body('1'*32));now=time.time()
    runtime.db.execute('INSERT INTO jobs(id,owner,idem,fingerprint,request,state,created,updated) VALUES(?,?,?,?,?,?,?,?)',('2'*32,'artist-one','abcdefghijklmnop','x',request,'running',now,now));runtime.db.commit();runtime.close()
    recovered=Runtime(tmp_path,TOKEN,capability_reader=lambda:CAPS);row=recovered.row('jobs','2'*32,'artist-one');assert row['state']=='interrupted';recovered.close()

def test_unconfigured_engine_is_503(tmp_path):
    runtime=Runtime(tmp_path,TOKEN,capability_reader=lambda:{'enabled':False,'engines':{}})
    with TestClient(create_app(runtime)) as client:assert submit(client,upload(client)).status_code==503

def test_delete_owned_terminal_artifact(client):
    job=submit(client,upload(client)).json()['id'];wait_job(client,job)
    for _ in range(10):
        r=client.delete('/jobs/'+job,headers=HEADERS)
        if r.status_code==200:break
        time.sleep(.05)
    assert r.status_code==200;assert client.get('/jobs/'+job,headers=HEADERS).status_code==404

@pytest.mark.parametrize('change',[{'mode':'text-to-anything'},{'assets':['../../etc/passwd']},{'seed':True},{'seed':-1},{'steps':1000},{'frames':50},{'strength':0},{'yaw':float('nan')},{'url':'http://localhost/'},{'prompt':123},{'assets':[]},{'captions':['a','b']}])
def test_invalid_job_contract(change):
    with pytest.raises(ValueError):validate_job(body('1'*32)|change)

@pytest.mark.parametrize('value',[{'mime':'image/svg+xml','bytes':10,'sha256':'0'*64},{'mime':'image/png','bytes':True,'sha256':'0'*64},{'mime':'image/png','bytes':999999999,'sha256':'0'*64},{'mime':'image/png','bytes':1,'sha256':'bad'}])
def test_invalid_upload_contract(value):
    with pytest.raises(ValueError):validate_upload(value)

def make_glb(document):
    raw=json.dumps(document).encode();raw+=b' '*((-len(raw))%4);return struct.pack('<4sIIII',b'glTF',2,20+len(raw),len(raw),0x4e4f534a)+raw
@pytest.mark.parametrize('uri',['https://private/file','file:///etc/passwd','../../etc/passwd','data:text/html;base64,AA=='])
def test_glb_external_reference_rejected(tmp_path,uri):
    path=tmp_path/'bad.glb';path.write_bytes(make_glb({'asset':{'version':'2.0'},'meshes':[{}],'buffers':[{'uri':uri}]}))
    with pytest.raises(ValueError):validate_glb(path)

def test_glb_header_length_rejected(tmp_path):
    path=tmp_path/'bad.glb';path.write_bytes(make_glb({'asset':{'version':'2.0'},'meshes':[{}]})+b'extra')
    with pytest.raises(ValueError):validate_glb(path)

def test_authenticated_request_size_limit(client):
    assert client.put('/uploads/'+'1'*32+'/chunks/0',content=b'x'*(1536*1024+1),headers=HEADERS|{'content-type':'application/json'}).status_code==413


def delete_terminal(client, job):
    wait_job(client, job)
    for _ in range(50):
        response = client.delete('/jobs/' + job, headers=HEADERS)
        if response.status_code == 200:
            return
        assert response.status_code == 409, response.text
        time.sleep(.02)
    raise AssertionError('Worker did not release the terminal job')


def test_deleted_result_cannot_replay_generation(client):
    asset = upload(client)
    job = submit(client, asset).json()['id']
    delete_terminal(client, job)
    assert submit(client, asset).status_code == 410
    assert client.get('/jobs', headers=HEADERS).json() == {'jobs': []}
    assert client.get('/jobs/' + job, headers=HEADERS).status_code == 404


def test_deleted_key_still_rejects_other_payload(client):
    asset = upload(client)
    delete_terminal(client, submit(client, asset).json()['id'])
    response = client.post('/jobs', json=body(asset) | {'prompt': 'different'},
                           headers=HEADERS | {'idempotency-key': 'idempotency-test-0001'})
    assert response.status_code == 409


def test_deleting_result_does_not_reset_daily_quota(client, monkeypatch):
    monkeypatch.setenv('CREATOR_DAILY_JOB_LIMIT', '1')
    asset = upload(client)
    delete_terminal(client, submit(client, asset).json()['id'])
    assert submit(client, asset, key='idempotency-another-request').status_code == 429


def test_deleted_receipt_erases_private_payload_and_files(client, runtime):
    asset = upload(client)
    job = submit(client, asset).json()['id']
    delete_terminal(client, job)
    with runtime.lock:
        receipt = runtime.db.execute('SELECT * FROM jobs WHERE id=?', (job,)).fetchone()
    assert receipt['state'] == 'deleted'
    assert json.loads(receipt['request']) == {'mode': 'image-to-video', 'assets': []}
    assert receipt['artifacts'] == '[]'
    assert receipt['error'] is None
    assert not (runtime.root / job).exists()


def _declared_requirements(manifest):
    from packaging.requirements import Requirement

    return [
        Requirement(line.strip())
        for line in Path(__file__).with_name(manifest).read_text().splitlines()
        if line.strip() and not line.lstrip().startswith(('#', '-'))
    ]


@pytest.mark.parametrize(('manifest', 'package', 'patched', 'vulnerable'), [
    ('requirements-models.txt', 'diffusers', '0.43.0', '0.37.0'),
    ('requirements-models.txt', 'safetensors', '0.8.0', '0.7.0'),
    ('requirements-models.txt', 'transformers', '5.27.1', '5.22.1'),
    ('requirements-models.txt', 'accelerate', '1.16.0', '1.14.0'),
    ('requirements-test.txt', 'pytest', '9.2.0', '9.0.2'),
    ('requirements-core.txt', 'fastapi', '0.168.4', '0.128.2'),
    ('requirements-core.txt', 'starlette', '1.10.0', '1.3.0'),
])
def test_dependency_security_floor(manifest, package, patched, vulnerable):
    """Keep patched constraints without installing GPU packages or downloading models."""
    matches = [requirement for requirement in _declared_requirements(manifest) if requirement.name == package]
    assert len(matches) == 1, f'{manifest} must declare {package} exactly once'
    assert patched in matches[0].specifier
    assert vulnerable not in matches[0].specifier


@pytest.mark.parametrize(('manifest', 'package', 'below_current_floor'), [
    ('requirements-models.txt', 'transformers', '5.22.2'),
    ('requirements-models.txt', 'transformers', '5.26.0'),
    ('requirements-models.txt', 'accelerate', '1.15.0'),
    ('requirements-core.txt', 'fastapi', '0.161.0'),
    ('requirements-core.txt', 'starlette', '1.3.1'),
    # Pillow 13.1.0(GHSA-rr9w-vmjp-9cg9 수정) 출시 전이라 현재 하한 13.0.0 아래를 제외한다.
    ('requirements-core.txt', 'pillow', '12.3.0'),
])
def test_dependency_current_floor_excludes_previous_allowed_examples(manifest, package, below_current_floor):
    """이전 허용 예시도 현재 선언한 최소 버전보다 낮으면 제외한다."""
    matches = [requirement for requirement in _declared_requirements(manifest) if requirement.name == package]
    assert len(matches) == 1, f'{manifest} must declare {package} exactly once'
    assert below_current_floor not in matches[0].specifier


def test_wan_prompt_cleaning_dependency_is_declared():
    """diffusers 의 Wan I2V 는 프롬프트 정리에 ftfy 를 직접 부르지만 필수 의존성으로 끌어오지 않는다(test·dev extra 뿐)."""
    matches = [requirement for requirement in _declared_requirements('requirements-models.txt') if requirement.name == 'ftfy']
    assert len(matches) == 1, 'requirements-models.txt must declare ftfy exactly once'
    assert '6.3.1' in matches[0].specifier


def test_local_dino_tokenizer_works_with_transformers_5(tmp_path, monkeypatch):
    """transformers 5.x 의 ViTModel 에는 encoder 속성이 없다. torch·transformers 가 있을 때만 돈다(CPU CI 프로파일에서는 건너뜀)."""
    import sys
    import types

    torch = pytest.importorskip('torch')
    transformers = pytest.importorskip('transformers')

    class DINOSingleImageTokenizer(torch.nn.Module):
        """업스트림 TripoSR 토크나이저의 최소 대역: cfg 를 받고 configure() 를 부른다."""

        def __init__(self, cfg):
            super().__init__()
            self.cfg = cfg
            self.configure()

    stub = types.ModuleType('tsr.models.tokenizers.image')
    stub.DINOSingleImageTokenizer = DINOSingleImageTokenizer
    for name in ('tsr', 'tsr.models', 'tsr.models.tokenizers'):
        monkeypatch.setitem(sys.modules, name, types.ModuleType(name))
    monkeypatch.setitem(sys.modules, 'tsr.models.tokenizers.image', stub)
    monkeypatch.syspath_prepend(str(Path(__file__).parent))

    transformers.ViTConfig(hidden_size=32, intermediate_size=64, num_hidden_layers=2,
                           num_attention_heads=2, image_size=32, patch_size=16).save_pretrained(tmp_path / 'dino')
    monkeypatch.setenv('CREATOR_MODEL_ROOT', str(tmp_path))
    sys.modules.pop('local_dino', None)
    try:
        import local_dino

        tokenizer = local_dino.LocalDINOImageTokenizer(types.SimpleNamespace(enable_gradient_checkpointing=True))
        assert tokenizer.model.is_gradient_checkpointing
        # TripoSR 는 구성 크기보다 큰 입력을 interpolate_pos_encoding=True 로 넣는다.
        out = tokenizer.model(pixel_values=torch.randn(1, 3, 64, 64), interpolate_pos_encoding=True)
        assert out.last_hidden_state.shape == (1, 17, 32)
        assert out.pooler_output.shape == (1, 32)
    finally:
        sys.modules.pop('local_dino', None)


def test_normalize_image_rejects_signed_32bit_tiff(tmp_path, client, runtime):
    """GHSA-rr9w-vmjp-9cg9 진입 벡터(mode-I TIFF)를 디코더 단계에서 차단하고 임시 파일을 남기지 않는다."""
    from contracts import normalize_image

    tiff_buffer = io.BytesIO()
    crafted = Image.new('I', (1, 1))
    crafted.putpixel((0, 0), -2147483648)
    crafted.save(tiff_buffer, format='TIFF')
    tiff_bytes = tiff_buffer.getvalue()

    tiff_path = tmp_path / 'crafted.tiff'
    output_path = tmp_path / 'normalized.png'
    tiff_path.write_bytes(tiff_bytes)
    with pytest.raises(ValueError, match='PNG, JPEG, and WebP'):
        normalize_image(tiff_path, output_path)
    assert not output_path.exists()

    init = client.post(
        '/uploads',
        json={'mime': 'image/png', 'bytes': len(tiff_bytes), 'sha256': hashlib.sha256(tiff_bytes).hexdigest()},
        headers=HEADERS,
    )
    assert init.status_code == 200, init.text
    resource = init.json()['id']
    chunk = client.put(
        f'/uploads/{resource}/chunks/0',
        json={'data': base64.b64encode(tiff_bytes).decode()},
        headers=HEADERS,
    )
    assert chunk.status_code == 200, chunk.text
    completed = client.post(f'/uploads/{resource}/complete', headers=HEADERS)
    assert completed.status_code == 400
    assert not (runtime.root / resource / 'input.tmp').exists()
    assert not (runtime.root / resource / 'input.png').exists()


def test_inference_service_never_uses_pillow_imagemath():
    """추론 서비스 Python 소스에서 Pillow ImageMath/_imagingmath를 사용하지 않음을 고정한다."""
    import ast

    service_root = Path(__file__).parent
    for source_path in sorted(service_root.glob('*.py')):
        tree = ast.parse(source_path.read_text(encoding='utf8'), filename=str(source_path))
        for node in ast.walk(tree):
            if isinstance(node, ast.Import):
                for alias in node.names:
                    assert 'ImageMath' not in alias.name and '_imagingmath' not in alias.name, str(source_path)
            elif isinstance(node, ast.ImportFrom):
                module = node.module or ''
                assert 'ImageMath' not in module and '_imagingmath' not in module, str(source_path)
                for alias in node.names:
                    assert alias.name not in {'ImageMath', '_imagingmath'}, str(source_path)
