import hashlib
import shutil
import subprocess
import sys
import urllib.request
import zipfile
from pathlib import Path
from tempfile import TemporaryDirectory


ROOT = Path(__file__).resolve().parents[1]
CACHE = ROOT / ".builder-cache" / "local-runtime"
RUNTIME = ROOT / "local-runtime"
PYTHON_VERSION = "3.11.9"
PYTHON_SHA256 = "009d6bf7e3b2ddca3d784fa09f90fe54336d5b60f0e0f305c37f400bf83cfd3b"
REQUIREMENTS = (
    "pypdfium2==5.9.0",
    "ctranslate2==4.7.2",
    "sentencepiece==0.2.1",
    "numpy==2.4.6",
    "PyYAML==6.0.3",
    "setuptools==65.5.0",
    "msvc-runtime==14.44.35112",
)
MODELS = ("translate-en_zh-1_9", "translate-zh_en-1_9")
WHEEL_OPTIONS = (
    "--platform", "win_amd64", "--implementation", "cp", "--abi", "cp311",
    "--python-version", "3.11", "--only-binary=:all:", "--no-deps",
)


def download(url, filename):
    destination = CACHE / filename
    if not destination.is_file():
        print(f"Downloading {filename}...", flush=True)
        with TemporaryDirectory(dir=CACHE) as temporary:
            staged = Path(temporary) / filename
            with urllib.request.urlopen(url, timeout=60) as source, staged.open("wb") as output:
                shutil.copyfileobj(source, output)
            staged.replace(destination)
    return destination


def install_wheels(site_packages):
    wheels = CACHE / "wheels"
    for requirement in REQUIREMENTS:
        name, version = requirement.split("==")
        if not any(wheels.glob(f"{name.lower().replace('-', '_')}-{version}-*.whl")):
            subprocess.run([
                sys.executable, "-m", "pip", "download", "--disable-pip-version-check",
                str(requirement), *WHEEL_OPTIONS, "--dest", str(wheels),
            ], check=True)

    subprocess.run([
        sys.executable, "-m", "pip", "install", "--disable-pip-version-check",
        "--no-index", "--find-links", str(wheels), *WHEEL_OPTIONS,
        "--no-compile", "--target", str(site_packages), *REQUIREMENTS,
    ], check=True)


def prepare_python():
    target = RUNTIME / "python"
    marker = "runtime-version.txt"
    signature = hashlib.sha256(Path(__file__).read_bytes()).hexdigest()
    if (target / marker).is_file() and (target / marker).read_text(encoding="utf-8") == signature:
        return

    filename = f"python-{PYTHON_VERSION}-embed-amd64.zip"
    archive = download(f"https://www.python.org/ftp/python/{PYTHON_VERSION}/{filename}", filename)
    if hashlib.sha256(archive.read_bytes()).hexdigest() != PYTHON_SHA256:
        raise RuntimeError(f"Python archive checksum failed: {archive}")

    with TemporaryDirectory(dir=CACHE) as temporary:
        staged = Path(temporary) / "python"
        with zipfile.ZipFile(archive) as package:
            package.extractall(staged)
        site_packages = staged / "Lib" / "site-packages"
        install_wheels(site_packages)
        dll_directory = site_packages / "Scripts"
        for dll in dll_directory.glob("*.dll"):
            shutil.copy2(dll, staged / dll.name)
        if not (staged / "msvcp140.dll").is_file():
            raise RuntimeError("The app-local Visual C++ runtime was not installed.")
        shutil.rmtree(dll_directory)
        for dll in site_packages.glob("*.dll"):
            dll.unlink()
        (staged / "python311._pth").write_text("python311.zip\n.\nLib/site-packages\n../pdfium\n", encoding="utf-8")
        subprocess.run([
            str(staged / "python.exe"), "-B", "-X", "utf8", "-c",
            "import pypdfium2, ctranslate2, sentencepiece; assert ctranslate2.get_supported_compute_types('cpu')",
        ], check=True)
        (staged / marker).write_text(signature, encoding="utf-8")
        if target.exists():
            if target.resolve() != target or not (target / marker).is_file():
                raise RuntimeError(f"Refusing to replace an unmanaged directory: {target}")
            shutil.rmtree(target)
        staged.replace(target)


def model_ready(model_dir):
    return all((model_dir / name).is_file() for name in ("metadata.json", "sentencepiece.model", "model/model.bin"))


def prepare_models():
    packages = RUNTIME / "translator" / "argos-data" / "argos-translate" / "packages"
    packages.mkdir(parents=True, exist_ok=True)
    for model in MODELS:
        destination = packages / model
        if model_ready(destination):
            continue
        filename = f"{model}.argosmodel"
        archive = download(f"https://argos-net.com/v1/{filename}", filename)
        with TemporaryDirectory(dir=CACHE) as temporary:
            with zipfile.ZipFile(archive) as package:
                package.extractall(temporary)
            model_dir = Path(temporary) / model
            if not model_ready(model_dir):
                raise RuntimeError(f"Invalid translation model archive: {filename}")
            shutil.copytree(model_dir, destination, dirs_exist_ok=True)


if __name__ == "__main__":
    CACHE.mkdir(parents=True, exist_ok=True)
    prepare_python()
    prepare_models()
    print("Shared PDFium and offline translation runtime is ready.")
