from __future__ import annotations

import re
from typing import Optional


def is_placeholder_vkn(vkn: Optional[str]) -> bool:
    """Return True for dummy/generic Turkish VKN/TCKN numbers (e.g. 11111111111)."""
    if not vkn:
        return True
    digits = re.sub(r"\D", "", vkn)
    if len(digits) not in (10, 11):
        return True
    if len(set(digits)) == 1:
        return True
    if digits in {
        "1234567890",
        "12345678901",
        "0123456789",
        "01234567890",
        "9876543210",
        "98765432109",
    }:
        return True
    return False
