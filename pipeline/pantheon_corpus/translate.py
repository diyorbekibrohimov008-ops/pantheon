from __future__ import annotations

import hashlib
import json
import os
import re
import sys
from pathlib import Path
from typing import Callable

import requests

from pantheon_corpus.chunk import Chunk

PRIMARY_MODEL = os.environ.get("PANTHEON_TRANSLATE_PRIMARY_MODEL", "translategemma:4b")
FALLBACK_MODEL = os.environ.get("PANTHEON_TRANSLATE_FALLBACK_MODEL", "gemma3:4b")
DIRECT_FALLBACK_LANGS = {"uz", "chg"}

LANG_NAMES: dict[str, str] = {
    "ar": "Arabic",
    "chg": "Chagatai Turkic",
    "de": "German",
    "es": "Spanish",
    "fa": "Persian",
    "fr": "French",
    "it": "Italian",
    "ja": "Japanese",
    "la": "Latin",
    "ru": "Russian",
    "tr": "Turkish",
    "uz": "Uzbek",
    "zh": "Classical Chinese",
}

_NON_LATIN_LANGS = {"ar", "fa", "ja", "ru", "zh"}
_LATIN_LETTER_RE = re.compile(r"[A-Za-z]")
_NON_LATIN_LETTER_RE = re.compile(
    r"[\u0400-\u04ff\u0600-\u06ff\u0750-\u077f\u3040-\u30ff\u3400-\u4dbf\u4e00-\u9fff]"
)
_REFUSAL_RE = re.compile(
    r"^(?:i(?:'m| am) sorry|as an ai|i cannot translate|here is the english translation:?|translation:?)\b",
    re.IGNORECASE,
)


def _strip_wrapper_chatter(text: str) -> str:
    cleaned = text.strip()
    cleaned = re.sub(
        r"^(?:Here is the (?:English )?translation:?|English translation:?|Translation:?)\s*\n*",
        "",
        cleaned,
        flags=re.IGNORECASE,
    ).strip()
    if len(cleaned) >= 2 and cleaned[0] == '"' and cleaned[-1] == '"' and cleaned.count('"') == 2:
        cleaned = cleaned[1:-1].strip()
    return cleaned


def is_translation_valid(orig: str, translated: str, lang: str) -> bool:
    """Validate that translated text is non-empty, genuinely English, and not a pass-through."""
    out = _strip_wrapper_chatter(translated)
    if not out or len(out) < 12:
        return False
    if _REFUSAL_RE.match(out):
        return False
    if out.lower() == orig.strip().lower():
        return False

    latin_count = len(_LATIN_LETTER_RE.findall(out))
    non_latin_count = len(_NON_LATIN_LETTER_RE.findall(out))
    total_letters = latin_count + non_latin_count
    if total_letters == 0 or latin_count < 8:
        return False
    if lang.lower() in _NON_LATIN_LANGS and non_latin_count / total_letters > 0.22:
        return False
    # Also catch Cyrillic Uzbek pass-through
    if lang.lower() == "uz" and non_latin_count / total_letters > 0.22:
        return False

    # Guard against severe length collapse or runaway repetition
    if len(orig) > 120 and len(out) < max(20, int(len(orig) * 0.15)):
        return False
    if len(out) > max(4000, len(orig) * 6):
        return False
    return True


def _build_primary_prompt(text: str, lang: str) -> str:
    lang_name = LANG_NAMES.get(lang.lower(), lang)
    return (
        f"Translate the following {lang_name} text to English. "
        f"Output only the English translation:\n\n{text}"
    )


def _build_fallback_prompt(text: str, lang: str, work_title: str) -> str:
    lang_name = LANG_NAMES.get(lang.lower(), lang)
    return (
        f"Translate this passage from '{work_title}' from {lang_name} into clear, faithful, "
        f"natural English. Preserve the author's tone and meaning accurately. "
        f"Output ONLY the English translation with no commentary or notes.\n\n{text}"
    )


class OllamaTranslator:
    """Offline local Ollama translator with disk cache, Uzbek fallback, and VRAM cleanup."""

    def __init__(
        self,
        cache_dir: Path,
        base_url: str = "http://127.0.0.1:11434",
        primary_model: str = PRIMARY_MODEL,
        fallback_model: str = FALLBACK_MODEL,
        chat_fn: Callable[..., str] | None = None,
        unload_fn: Callable[[str], None] | None = None,
    ):
        self.cache_dir = Path(cache_dir)
        self.cache_dir.mkdir(parents=True, exist_ok=True)
        self.base_url = base_url.rstrip("/")
        self.primary_model = primary_model
        self.fallback_model = fallback_model
        self._chat_fn = chat_fn or self._default_chat
        self._unload_fn = unload_fn or self._default_unload
        self._used_models: set[str] = set()
        self._lang_override_model: dict[str, str] = {
            lg: self.fallback_model for lg in DIRECT_FALLBACK_LANGS
        }

    def _default_chat(self, model: str, prompt: str, *, disable_thinking: bool = False) -> str:
        payload: dict = {
            "model": model,
            "stream": False,
            "keep_alive": "10m",
            "options": {"temperature": 0.1, "num_predict": 1024},
            "messages": [{"role": "user", "content": prompt}],
        }
        if disable_thinking:
            payload["think"] = False
        resp = requests.post(
            f"{self.base_url}/api/chat",
            json=payload,
            timeout=180,
        )
        resp.raise_for_status()
        data = resp.json()
        return str((data.get("message") or {}).get("content") or "")

    def _default_unload(self, model: str) -> None:
        try:
            requests.post(
                f"{self.base_url}/api/generate",
                json={"model": model, "keep_alive": 0},
                timeout=15,
            )
        except Exception:
            pass

    def _cache_path(self, model: str, lang: str, orig_text: str) -> Path:
        key = hashlib.sha256(f"{model}|{lang}|{orig_text}".encode("utf-8")).hexdigest()
        return self.cache_dir / f"{key}.json"

    def _read_cache(self, model: str, lang: str, orig_text: str) -> str | None:
        p = self._cache_path(model, lang, orig_text)
        if not p.is_file():
            return None
        try:
            data = json.loads(p.read_text(encoding="utf-8"))
            en = str(data.get("en") or "")
            if is_translation_valid(orig_text, en, lang):
                return en
        except Exception:
            return None
        return None

    def _write_cache(self, model: str, lang: str, orig_text: str, en_text: str) -> None:
        p = self._cache_path(model, lang, orig_text)
        p.write_text(
            json.dumps({"model": model, "lang": lang, "en": en_text, "orig": orig_text}, ensure_ascii=False),
            encoding="utf-8",
        )

    def _translate_one(self, orig_text: str, lang: str, work_title: str) -> str | None:
        preferred = self._lang_override_model.get(lang, self.primary_model)
        cached = self._read_cache(preferred, lang, orig_text)
        if cached is not None:
            return cached

        # Try preferred model first (up to 2 attempts)
        use_fallback_prompt = preferred != self.primary_model
        for _attempt in range(2):
            self._used_models.add(preferred)
            prompt = (
                _build_fallback_prompt(orig_text, lang, work_title)
                if use_fallback_prompt
                else _build_primary_prompt(orig_text, lang)
            )
            try:
                raw = self._chat_fn(preferred, prompt, disable_thinking=use_fallback_prompt)
            except Exception:
                raw = ""
            cleaned = _strip_wrapper_chatter(raw)
            if is_translation_valid(orig_text, cleaned, lang):
                self._write_cache(preferred, lang, orig_text, cleaned)
                return cleaned

        # Automatic fallback to secondary local model if primary failed
        if preferred != self.fallback_model:
            cached_fb = self._read_cache(self.fallback_model, lang, orig_text)
            if cached_fb is not None:
                if lang == "uz":
                    self._lang_override_model[lang] = self.fallback_model
                return cached_fb

            self._used_models.add(self.fallback_model)
            try:
                raw_fb = self._chat_fn(
                    self.fallback_model,
                    _build_fallback_prompt(orig_text, lang, work_title),
                    disable_thinking=True,
                )
            except Exception:
                raw_fb = ""
            cleaned_fb = _strip_wrapper_chatter(raw_fb)
            if is_translation_valid(orig_text, cleaned_fb, lang):
                if lang == "uz":
                    print(
                        f"  [translate] Uzbek quality gate switched to fallback model {self.fallback_model}",
                        file=sys.stderr,
                        flush=True,
                    )
                    self._lang_override_model[lang] = self.fallback_model
                self._write_cache(self.fallback_model, lang, orig_text, cleaned_fb)
                return cleaned_fb

        return None

    def translate_chunks(
        self,
        chunks: list[Chunk],
        lang: str,
        work_title: str,
    ) -> list[Chunk]:
        """Translate a list of non-English chunks into English, keeping orig_text side-by-side."""
        out: list[Chunk] = []
        total = len(chunks)
        for idx, ch in enumerate(chunks, start=1):
            en = self._translate_one(ch.text, lang=lang, work_title=work_title)
            if en is None:
                print(
                    f"  [warn] translation skipped chunk {idx}/{total} of '{work_title}' ({lang})",
                    file=sys.stderr,
                    flush=True,
                )
                continue
            out.append(
                Chunk(
                    work_idx=ch.work_idx,
                    section=ch.section,
                    text=en,
                    orig_text=ch.text,
                )
            )
            if idx % 25 == 0 or idx == total:
                print(
                    f"    translated {idx}/{total} chunks ({work_title}, {lang})",
                    flush=True,
                )
        return out

    def unload_all(self) -> None:
        """Unload every Ollama model touched during translation so GPU VRAM returns to 0 MB."""
        for model in list(self._used_models):
            self._unload_fn(model)
        self._used_models.clear()
