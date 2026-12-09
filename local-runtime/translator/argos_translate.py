import json
import os
import re
import sys
from pathlib import Path
from typing import List


if hasattr(sys.stdin, "reconfigure"):
    sys.stdin.reconfigure(encoding="utf-8")
if hasattr(sys.stdout, "reconfigure"):
    sys.stdout.reconfigure(encoding="utf-8")
if hasattr(sys.stderr, "reconfigure"):
    sys.stderr.reconfigure(encoding="utf-8")


def fail(message: str) -> None:
    print(message, file=sys.stderr)
    sys.exit(1)


def main() -> None:
    try:
        import ctranslate2
        import sentencepiece
    except Exception as error:
        fail(f"Local translation runtime is not available: {error}")

    package_dir = Path(os.environ.get(
        "ARGOS_PACKAGES_DIR",
        Path(__file__).with_name("argos-data") / "argos-translate" / "packages",
    ))
    packages = {}
    for metadata_file in sorted(package_dir.glob("*/metadata.json")):
        metadata = json.loads(metadata_file.read_text(encoding="utf-8"))
        pair = (metadata["from_code"], metadata["to_code"])
        packages[pair] = (metadata_file.parent, metadata.get("target_prefix", ""))
    translator_cache = {}

    def split_text(text: str) -> List[str]:
        pieces = []
        for paragraph in re.split(r"(\n+)", text):
            if not paragraph:
                continue
            if paragraph.isspace():
                pieces.append(paragraph)
                continue
            pieces.extend(
                part
                for part in re.split(r"(?<=[.!?。！？])\s+", paragraph)
                if part
            )
        return pieces

    def translate_request(request):
        text = str(request.get("text") or "")
        source_language = str(request.get("sourceLanguage") or "en")
        target_language = str(request.get("targetLanguage") or "zh")
        if not text.strip():
            raise RuntimeError("No text to translate.")
        if source_language == target_language:
            return text

        cache_key = (source_language, target_language)
        cached = translator_cache.get(cache_key)
        if cached is None:
            if cache_key not in packages:
                raise RuntimeError(f"Missing Argos language package: {source_language} -> {target_language}.")
            model_dir, prefix = packages[cache_key]
            tokenizer = sentencepiece.SentencePieceProcessor(model_file=str(model_dir / "sentencepiece.model"))
            translator = ctranslate2.Translator(
                str(model_dir / "model"),
                device="cpu",
                inter_threads=1,
                intra_threads=0,
                compute_type="auto",
            )
            cached = (tokenizer, prefix, translator)
            translator_cache[cache_key] = cached

        tokenizer, prefix, translator = cached
        pieces = split_text(text)
        translated_pieces = []
        batch = []
        batch_indexes = []

        for index, piece in enumerate(pieces):
            if piece.isspace():
                translated_pieces.append(piece)
                continue
            translated_pieces.append("")
            batch.append(tokenizer.encode(piece.strip(), out_type=str))
            batch_indexes.append(index)

        if batch:
            target_prefix = None
            if prefix:
                target_prefix = [[prefix]] * len(batch)

            translated_batches = translator.translate_batch(
                batch,
                target_prefix=target_prefix,
                replace_unknowns=True,
                max_batch_size=32,
                batch_type="tokens",
                beam_size=4,
            )

            for index, translated_batch in zip(batch_indexes, translated_batches):
                value = tokenizer.decode_pieces(translated_batch.hypotheses[0]).replace("▁", " ").replace("_", " ")
                if prefix and value.startswith(prefix):
                    value = value[len(prefix) :]
                translated_pieces[index] = value.strip()

        separator = "" if target_language.startswith("zh") else " "
        return separator.join(translated_pieces).strip()

    for line in sys.stdin:
        try:
            request = json.loads(line)
            result = translate_request(request)
            print(json.dumps({"ok": True, "result": result}, ensure_ascii=False), flush=True)
        except Exception as error:
            print(json.dumps({"ok": False, "error": str(error)}, ensure_ascii=False), flush=True)


if __name__ == "__main__":
    main()
