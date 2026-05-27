import re
from typing import Tuple

PATTERNS = [
    (re.compile(r"\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Z|a-z]{2,}\b"), "[EMAIL]"),
    (re.compile(r"\b(?:\+?1[-.\s]?)?\(?\d{3}\)?[-.\s]?\d{3}[-.\s]?\d{4}\b"), "[PHONE]"),
    (re.compile(r"\b\d{3}[-\s]?\d{2}[-\s]?\d{4}\b"), "[SSN]"),
    (re.compile(r"\b(?:4[0-9]{12}(?:[0-9]{3})?|5[1-5][0-9]{14}|3[47][0-9]{13}|3(?:0[0-5]|[68][0-9])[0-9]{11}|6(?:011|5[0-9]{2})[0-9]{12})\b"), "[CARD]"),
    (re.compile(r"\b[A-Z]{2}\d{6}[A-Z]?\b"), "[PASSPORT]"),
    (re.compile(r"\b(?:password|passwd|secret|token|api[_-]?key)\s*[:=]\s*\S+", re.IGNORECASE), "[REDACTED_SECRET]"),
]


def redact(text: str) -> Tuple[str, bool]:
    """Returns (redacted_text, was_modified)."""
    result = text
    modified = False
    for pattern, replacement in PATTERNS:
        new = pattern.sub(replacement, result)
        if new != result:
            modified = True
            result = new
    return result, modified


def preview(text: str, max_len: int = 300) -> str:
    """Short preview with PII redacted."""
    redacted, _ = redact(text)
    return redacted[:max_len] + ("…" if len(redacted) > max_len else "")