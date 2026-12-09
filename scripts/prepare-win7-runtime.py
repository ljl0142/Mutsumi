import shutil
import subprocess
import sys
import urllib.request
import zipfile
from pathlib import Path
from tempfile import TemporaryDirectory


ROOT = Path(__file__).resolve().parents[1]
CACHE = ROOT / ".win7-toolchain"
RUNTIME = ROOT / "local-runtime"
PYTHON_VERSION = "3.8.10"
REQUIREMENTS = (
    "pypdfium2==5.9.0",
    "ctranslate2==4.5.0",
    "sentencepiece==0.2.0",
    "numpy==1.24.4",
    "PyYAML==6.0.2",
    "setuptools==75.3.2",
)
MODELS = ("translate-en_zh-1_9", "translate-zh_en-1_9")


def download(url, filename):
    destination = CACHE / filename
    if not destination.is_file():
        temporary = destination.with_suffix(destination.suffix + ".partial")
        print(f"Downloading {filename}...", flush=True)
        with urllib.request.urlopen(url, timeout=60) as source, temporary.open("wb") as output:
            shutil.copyfileobj(source, output)
        temporary.replace(destination)
    return destination


def prepare_python():
    target = RUNTIME / "win7-python"
    marker = target / "runtime-version.txt"
    signature = "\n".join((PYTHON_VERSION, *REQUIREMENTS))
    if marker.is_file() and marker.read_text(encoding="utf-8") == signature:
        return

    filename = f"python-{PYTHON_VERSION}-embed-amd64.zip"
    archive = download(f"https://www.python.org/ftp/python/{PYTHON_VERSION}/{filename}", filename)
    wheels = CACHE / "wheels"
    subprocess.run([
        sys.executable, "-m", "pip", "download", "--disable-pip-version-check",
        "--platform", "win_amd64", "--implementation", "cp", "--abi", "cp38", "--python-version", "3.8",
        "--only-binary=:all:", "--dest", str(wheels), *REQUIREMENTS,
    ], check=True)

    with TemporaryDirectory(dir=CACHE) as temporary:
        staged = Path(temporary) / "python"
        with zipfile.ZipFile(archive) as package:
            package.extractall(staged)
        site_packages = staged / "Lib" / "site-packages"
        subprocess.run([
            sys.executable, "-m", "pip", "install", "--disable-pip-version-check",
            "--no-index", "--find-links", str(wheels),
            "--platform", "win_amd64", "--implementation", "cp", "--abi", "cp38", "--python-version", "3.8",
            "--only-binary=:all:", "--no-compile", "--target", str(site_packages), *REQUIREMENTS,
        ], check=True)
        (staged / "python38._pth").write_text("python38.zip\n.\nLib/site-packages\n../pdfium\n", encoding="utf-8")
        subprocess.run([str(staged / "python.exe"), "-c", "import pypdfium2, ctranslate2, sentencepiece"], check=True)
        shutil.copytree(staged, target, dirs_exist_ok=True)
        marker.write_text(signature, encoding="utf-8")


def prepare_models():
    packages = RUNTIME / "translator" / "argos-data" / "argos-translate" / "packages"
    packages.mkdir(parents=True, exist_ok=True)
    for model in MODELS:
        destination = packages / model
        if (destination / "model" / "model.bin").is_file() and (destination / "sentencepiece.model").is_file():
            continue
        filename = f"{model}.argosmodel"
        archive = download(f"https://argos-net.com/v1/{filename}", filename)
        with TemporaryDirectory(dir=CACHE) as temporary:
            with zipfile.ZipFile(archive) as package:
                package.extractall(temporary)
            model_dir = Path(temporary) / model
            if not (model_dir / "model" / "model.bin").is_file():
                raise RuntimeError(f"Invalid model archive: {filename}")
            shutil.copytree(model_dir, destination, dirs_exist_ok=True)


if __name__ == "__main__":
    CACHE.mkdir(exist_ok=True)
    prepare_python()
    prepare_models()
    print("Mumi Win7 runtime and both offline translation models are ready.")
