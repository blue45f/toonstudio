"""전체 production dist를 바꾸지 않고 제한된 비 Studio QA 사본을 만든다."""
from pathlib import Path
import json
import re
import tarfile


MAX_PREVIEW_BYTES = 250_000_000
ALLOWED_SUFFIXES = {".html", ".js", ".mjs", ".css", ".json", ".svg", ".ico", ".png", ".jpg", ".jpeg", ".webp", ".woff", ".woff2", ".webmanifest", ".txt"}
# 현재 Vite의 8자리 해시 출력 중 Studio 전용 CV·BIM·Babylon·물리·오프라인 분기 엔진만 제외한다.
# 오프라인 분기 worker는 creator/offline-branch에서만 생성하며 공개 페이지의 QA 사본에는 필요하지 않다.
# Babylon은 bundle 소유권 검사로 단일 BG3D specialist 뒤에 격리된 엔진이다.
# 비슷한 이름의 공개 페이지 코드와 전체 dist는 그대로 보존한다.
STUDIO_RUNTIME_CHUNK = re.compile(r"^(?:opencv|web-ifc-api|studio-bg3d-babylon-runtime|studio-bg3d-physics\.worker|studio-offline-branch\.worker)-[A-Za-z0-9_-]{8}\.js$")
# /create에서 열 수 있는 고급 PPT 두 탭만 비 Studio QA 사본의 범위에서 제외한다.
# 기존 PPT 부모·다른 탭·공개 코드는 유지하며, 전체 dist와 실제 브라우저 검사는 바꾸지 않는다.
# 두 hub는 StudioPptProDrawingPanel, 여덟 leaf는 각 hub의 선택 탭에서만 지연 로딩된다.
STUDIO_PPT_ADVANCED_CHUNK = re.compile(
    r"^(?:AutoQaCollabHubPanel|Csp3dUpgradeHubPanel|"
    r"AutoQaPixelScannerPanel|AutoQaLayoutSpecPanel|AutoQaContinuityPanel|CollabSignoffHubPanel|"
    r"PuppetWarpStudioPanel|Model3dSurfacePaintPanel|Model3dHandCustomizerPanel|CspWatermarkVelocityPanel)"
    r"-[A-Za-z0-9_-]{8}\.js$"
)

# PR #2915 빌드에서 확인한 원고 편집기 전용 지연 진입점이다. 공유 vendor나 공개 shaper는 제외하지 않는다.
# Spark는 BG3D 참고 도구, Phaser는 Studio 가상 공간 캔버스에서만 지연 로딩한다.
# SVG worker와 Inspector도 원고 편집기 안에서만 생성·지연 로딩한다. 아래 테스트가 해당 경계를 함께 확인한다.
STUDIO_EDITOR_ONLY_CHUNK = re.compile(
    r"^(?:studio-legacy-editor-adapter|StudioBackground3D|StudioBg3dAdvancedWorkbenchHub|"
    r"StudioAiSuperSuiteModal|spark\.module|phaser\.esm|studio-svg-export\.worker|StudioInspectorAside)"
    r"-[A-Za-z0-9_-]{8}\.js$"
)

# 기본 QA에는 없는 고급 PPT 선택 탭과 원고 편집기 진단 팩은 같은 빌드의
# 별도 사본으로 제공한다. 3D 에셋 가공 Worker와 전용 자식 청크도 함께 옮긴다.
# 두 사본을 같은 디렉터리에 풀면 해당 파일도 복원된다.
SUPPLEMENTAL_STUDIO_PACK = re.compile(
    r"^(?:studio-(?:supergap|capability)-(?:brush-surface|scene-rig|lettering-pacing|"
    r"preflight-storage|collab-director|foundational|clusters|builtin)-pack|"
    r"auto-qa-collab-panels-pack|"
    r"three-d-character-panels-pack|creator-hardware-lab-panels-pack|"
    r"brush-wasm-frontier-panels-pack|open-ecosystem-panels-pack|"
    r"specialist\.worker|specialist-(?:textures|ik|csg|navigation|assets|geometry)|"
    r"recast-navigation\.wasm-compat)"
    r"-[A-Za-z0-9_-]{8}\.js$"
)

# 모션 웹툰 온디바이스 음성 인식(Studio 전용)의 Whisper 토크나이저 자산만
# 기본 QA 상한 초과 시 보조 사본으로 옮긴다. 두 사본을 함께 풀면 전체 파일이 복원된다.
SUPPLEMENTAL_STUDIO_ASR_ASSET = re.compile(
    r"^whisper-base-tokenizer(?:-config)?-[A-Za-z0-9_-]{8}\.json$"
)

# 기본 사본이 여전히 상한을 넘는 경우에만, 실제 빌드에서 확인한 Studio 전용
# 지연 진입점과 체크포인트 비교 Worker를 보조 사본에 둔다(#4748). 공개 페이지,
# 공용 엔진, VRM 포저 및 가상 공간은 이 단계에서 유지한다.
# 파일 이름과 Vite 해시 길이를 정확히 제한하며 두 사본을 함께 풀면 복원된다.
SUPPLEMENTAL_STUDIO_LAZY_CHUNK = re.compile(
    r"^(?:StoryBeatStoryAtelierWorkbench|StudioCutProductionDialog|StudioHybridDccDialog|"
    r"studio-bg3d-precision-tools|revision-compare\.worker)-[A-Za-z0-9_-]{8}\.js$"
)

# 위 검증된 첫 지연 청크 단계로도 상한을 맞추지 못한 때만 추가 세 종류(#4763).
# 포저·스컬프트·가상 공간은 가능한 한 기본 사본에 남기며 공유 엔진 및 공개 이름은 건드리지 않는다.
SUPPLEMENTAL_STUDIO_EXTRA_LAZY_CHUNK = re.compile(
    r"^(?:useStudioVrmPoserController|StudioCharacterSculpt|StudioVirtualSpacePage)"
    r"-[A-Za-z0-9_-]{8}\.js$"
)


# /create의 분위기 선택에서 표시하는 기본 그림과 대체 그림이다.
CREATE_MOOD_SPRITES = (
    "beginner-1-story.webp", "tool-bubble-sfx.webp",
    "beginner-2-pose.webp", "tool-vrm.webp",
    "beginner-3-brush.webp", "tool-watercolor.webp",
    "beginner-4-publish.webp", "emblem-studio.webp",
)


LOCALE_JSON = re.compile(r"[a-z]{2,3}(?:-[a-z0-9]+)*\.json")


def is_redundant_flat_locale(flat: Path, selected: set[Path]) -> bool:
    # 앱 로더는 합본을 먼저 묻고 없으면(404) <namespace>/<locale>.json으로 넘어간다. 관리자 로더는 나눈 파일만 묻는다.
    # 합본에만 있는 값이나 충돌은 보존한다.
    if not LOCALE_JSON.fullmatch(flat.name):
        return False
    parts = [path for path in flat.parent.glob(f"*/{flat.name}") if path in selected]
    if not parts:
        return False
    try:
        combined = json.loads(flat.read_text(encoding="utf-8"))
        if not isinstance(combined, dict) or not all(isinstance(value, str) for value in combined.values()):
            return False
        merged = {}
        for part in parts:
            entries = json.loads(part.read_text(encoding="utf-8"))
            if not isinstance(entries, dict):
                return False
            if any(key not in combined or combined[key] != value for key, value in entries.items()):
                return False
            merged.update(entries)
        return merged == combined
    except (ValueError, OSError):
        return False


def select_preview_files(root: Path) -> set[Path]:
    files = {path for path in root.iterdir() if path.is_file() and path.suffix in ALLOWED_SUFFIXES}
    # 공개 페이지도 index.html의 스크립트 태그로 이 파일을 요청한다.
    bootstrap = root / "offline-draw" / "bootstrap.js"
    if bootstrap.is_file():
        files.add(bootstrap)
    assets = root / "assets"
    if assets.is_dir():
        files.update(path for path in assets.iterdir()
                     if path.is_file() and path.suffix in ALLOWED_SUFFIXES
                     and not STUDIO_RUNTIME_CHUNK.fullmatch(path.name)
                     and not STUDIO_PPT_ADVANCED_CHUNK.fullmatch(path.name)
                     and not STUDIO_EDITOR_ONLY_CHUNK.fullmatch(path.name))
        sprite_dir = assets / "studio" / "vibrant-sprites"
        for name in CREATE_MOOD_SPRITES:
            sprite = sprite_dir / name
            if sprite.is_file():
                files.add(sprite)
    for directory in ("brand", "fonts", "icons", "i18n", "locales"):
        path = root / directory
        if path.is_dir():
            files.update(item for item in path.rglob("*")
                         if item.is_file() and item.suffix in ALLOWED_SUFFIXES and item.stat().st_size < 8_000_000
                         and not (directory == "i18n" and item.relative_to(path).parts[0] == "studio"))
    for directory in ("data", "catalog"):
        path = root / directory
        if path.is_dir():
            files.update(item for item in path.rglob("*.json") if item.stat().st_size < 8_000_000)
    for owner in ("app", "admin"):
        for flat in (root / "i18n" / owner).glob("*.json"):
            if flat in files and is_redundant_flat_locale(flat, files):
                files.remove(flat)
    return files


def preview_size(files: set[Path]) -> int:
    return sum(path.stat().st_size for path in files)


def write_archive(root: Path, output: Path, files: set[Path]) -> None:
    with tarfile.open(output, "w:gz") as archive:
        for path in sorted(files):
            archive.add(path, arcname=str(Path("dist") / path.relative_to(root)), recursive=False)


def is_supplemental_locale(relative: Path) -> bool:
    # 초과 시에만 앱의 추가 번역을 분리한다. 기본 한국어·영어, 관리자 및 데이터는 유지한다.
    return (len(relative.parts) in (3, 4) and relative.parts[:2] == ("i18n", "app")
            and LOCALE_JSON.fullmatch(relative.name) is not None
            and relative.stem.split("-", 1)[0] not in {"ko", "en"})


def is_supplemental_scene(path: Path, selected: set[Path]) -> bool:
    # 같은 장면의 작은 그림이 기본 사본에 남을 때만 큰 그림을 옮긴다. 휴대폰 폭은 기본 사본만으로도 빠짐없이 보인다.
    return (path.parent.parts[-3:] == ("brand", "ink-tide", "scenes") and path.suffix == ".webp"
            and not path.stem.endswith("-small") and path.with_name(f"{path.stem}-small.webp") in selected)


def is_supplemental_catalog(relative: Path) -> bool:
    # 전체 작품 코퍼스만 옮긴다. 첫 경량 샤드(00), 홈, 태그는 기본 사본에서
    # 기존 오프라인 폴백에 쓰인다. manifest를 함께 옮겨 불완전한 전체 목록으로 오인하지 않는다.
    if len(relative.parts) != 3 or relative.parts[0] != "data":
        return False
    if relative.parts[1] == "catalog":
        return relative.name == "manifest.json" or (relative.name != "00.json" and re.fullmatch(r"[0-9a-f]{2}\.json", relative.name) is not None)
    return relative.parts[1] == "detail" and re.fullmatch(r"[0-9a-f]{2}\.json", relative.name) is not None


def package_preview(root: Path, output: Path, *, supplement: Path | None = None) -> dict:
    files = select_preview_files(root)
    if supplement is not None and output.resolve() == supplement.resolve():
        raise ValueError("Preview and supplement must use distinct output paths")
    optional = {
        path for path in files
        if supplement is not None and path.parent == root / "assets"
        and SUPPLEMENTAL_STUDIO_PACK.fullmatch(path.name)
    }
    supplemental_locales: set[Path] = set()
    if supplement is not None and preview_size(files - optional) > MAX_PREVIEW_BYTES:
        supplemental_locales = {path for path in files if is_supplemental_locale(path.relative_to(root))}
        optional.update(supplemental_locales)
    supplemental_scenes: set[Path] = set()
    if supplement is not None and preview_size(files - optional) > MAX_PREVIEW_BYTES:
        supplemental_scenes = {path for path in files if is_supplemental_scene(path, files)}
        optional.update(supplemental_scenes)
    supplemental_catalog: set[Path] = set()
    if supplement is not None and preview_size(files - optional) > MAX_PREVIEW_BYTES:
        supplemental_catalog = {path for path in files if is_supplemental_catalog(path.relative_to(root))}
        optional.update(supplemental_catalog)
    supplemental_asr_assets: set[Path] = set()
    if supplement is not None and preview_size(files - optional) > MAX_PREVIEW_BYTES:
        supplemental_asr_assets = {
            path for path in files
            if path.parent == root / "assets" and SUPPLEMENTAL_STUDIO_ASR_ASSET.fullmatch(path.name)
        }
        optional.update(supplemental_asr_assets)
    supplemental_studio_lazy: set[Path] = set()
    if supplement is not None and preview_size(files - optional) > MAX_PREVIEW_BYTES:
        supplemental_studio_lazy = {
            path for path in files
            if path.parent == root / "assets" and SUPPLEMENTAL_STUDIO_LAZY_CHUNK.fullmatch(path.name)
        }
        optional.update(supplemental_studio_lazy)
    supplemental_studio_extra_lazy: set[Path] = set()
    if supplement is not None and preview_size(files - optional) > MAX_PREVIEW_BYTES:
        supplemental_studio_extra_lazy = {
            path for path in files
            if path.parent == root / "assets" and SUPPLEMENTAL_STUDIO_EXTRA_LAZY_CHUNK.fullmatch(path.name)
        }
        optional.update(supplemental_studio_extra_lazy)
    primary = files - optional
    total = preview_size(primary)
    supplemental_total = preview_size(optional)
    result = {"files": len(primary), "uncompressedBytes": total,
              "scope": "offline non-Studio QA subset; full dist is used for CI browser tests"}
    if supplement is not None:
        result["supplementalFiles"] = len(optional)
        result["supplementalUncompressedBytes"] = supplemental_total
        result["supplementalLocaleFiles"] = len(supplemental_locales)
        result["supplementalSceneFiles"] = len(supplemental_scenes)
        result["supplementalCatalogFiles"] = len(supplemental_catalog)
        result["supplementalStudioLazyFiles"] = len(supplemental_studio_lazy)
        result["supplementalStudioExtraLazyFiles"] = len(supplemental_studio_extra_lazy)
        if supplemental_scenes:
            result["restore"] = "Extract both archives into the same directory for all preview languages and wide scene pictures."
        elif supplemental_locales:
            result["restore"] = "Extract both archives into the same directory for all preview languages."
        if supplemental_catalog:
            result["restore"] = result.get("restore", "Extract both archives into the same directory.") + " The full offline catalog and detail corpus also require both archives; the primary archive retains the home, tags and first-shard fallback."
        if supplemental_studio_lazy:
            result["restore"] = result.get("restore", "Extract both archives into the same directory.") + " The deferred Studio workbenches and revision comparison worker also require both archives."
        if supplemental_studio_extra_lazy:
            result["restore"] = result.get("restore", "Extract both archives into the same directory.") + " The VRM poser, character sculpt and virtual-space workbench also require both archives."
    print(json.dumps(result))
    if max(total, supplemental_total) > MAX_PREVIEW_BYTES:
        raise SystemExit("QA preview exceeds 250 MB; inspect selection rather than upload an unbounded asset library")
    write_archive(root, output, primary)
    if supplement is not None:
        write_archive(root, supplement, optional)
    return result


if __name__ == "__main__":
    package_preview(
        Path(__file__).resolve().parents[1] / "dist",
        Path("/tmp/non-studio-web-preview.tar.gz"),
        supplement=Path("/tmp/non-studio-web-preview-studio-supplement.tar.gz"),
    )
