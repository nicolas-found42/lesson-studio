"""Pictures on slides (screenshots a person added).

They live in the Studio database and the app shows them at /api/slide-image/<user>/<lesson>/<file>, which needs the
person's login. Chrome in the video maker isn't logged in as anyone, so before the slides are photographed each of these
addresses is replaced with the picture's own data. A picture that can't be loaded stops the video with a clear message:
a slide with a broken-image icon in it would be worse than no video.
"""
from __future__ import annotations

import base64
import copy
import re
from collections.abc import Callable

PREFIX = "/api/slide-image/"
_PATH = re.compile(r"^[0-9a-f-]{36}/[0-9a-f-]{36}/[A-Za-z0-9_-]{4,40}\.(webp|png|jpg)$")
_TYPES = {"webp": "image/webp", "png": "image/png", "jpg": "image/jpeg"}

Fetch = Callable[[str], bytes | None]


class ImageError(ValueError):  # a ValueError, so the worker shows its message to the person as written
    pass


def inline_images(plan: dict, fetch: Fetch, *, folder: str) -> dict:
    """A copy of the plan with every stored picture's address replaced by a data address. `fetch(path)` returns the bytes or None."""
    out = copy.deepcopy(plan)
    cache: dict[str, str] = {}
    for n, section in enumerate(out.get("sections") or [], start=1):
        for extra in section.get("extras") or []:
            src = extra.get("src")
            if extra.get("type") != "image" or not isinstance(src, str) or not src.startswith(PREFIX):
                continue
            path = src[len(PREFIX):]
            if not _PATH.fullmatch(path) or not path.startswith(folder):
                raise ImageError(f"A picture on slide {n} has an address that isn't valid.")
            if path not in cache:
                data = fetch(path)
                if not data:
                    raise ImageError(f"A picture on slide {n} couldn't be loaded. Add it again, or remove it, then make the video.")
                cache[path] = f"data:{_TYPES[path.rsplit('.', 1)[1]]};base64,{base64.b64encode(data).decode('ascii')}"
            extra["src"] = cache[path]
    return out
