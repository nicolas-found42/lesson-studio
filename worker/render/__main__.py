"""Make a video from a lesson file on the command line:

    python -m render samples/sample-lesson.json --out out/sample

The app address and the shared secret come from --app-url / --token, or from APP_URL / RENDER_TOKEN, or from the app's own
web/.env.local (so on this PC you normally pass nothing). The secret is never printed.
"""
from __future__ import annotations

import argparse
import json
import os
import sys
from pathlib import Path

from .pipeline import make_video


def read_env_file() -> dict[str, str]:
    """RENDER_TOKEN and APP_URL from web/.env.local, if it is there. Nothing else is read."""
    path = Path(__file__).resolve().parents[2] / "web" / ".env.local"
    out: dict[str, str] = {}
    if path.exists():
        for line in path.read_text(encoding="utf-8").splitlines():
            key, _, value = line.partition("=")
            if key.strip() in ("RENDER_TOKEN", "APP_URL"):
                out[key.strip()] = value.strip()
    return out


def main() -> int:
    ap = argparse.ArgumentParser(prog="render", description="Turn a lesson plan (JSON) into a narrated MP4.")
    ap.add_argument("plan", help="path to the lesson JSON: {title, settings, sections}")
    ap.add_argument("--out", required=True, help="folder for the finished video and working files")
    ap.add_argument("--app-url", help="where the web app is running (default http://localhost:3000)")
    ap.add_argument("--token", help="the RENDER_TOKEN shared with the app")
    ap.add_argument("--voice", help="e.g. af_heart (default: the plan's setting)")
    ap.add_argument("--speed", choices=["slower", "normal", "faster"])
    ap.add_argument("--no-captions", action="store_true")
    a = ap.parse_args()

    env = read_env_file()
    app_url = a.app_url or os.environ.get("APP_URL") or env.get("APP_URL") or "http://localhost:3000"
    token = a.token or os.environ.get("RENDER_TOKEN") or env.get("RENDER_TOKEN")
    if not token:
        print("No RENDER_TOKEN found. Set it in web/.env.local or pass --token.", file=sys.stderr)
        return 2

    with open(a.plan, encoding="utf-8") as f:
        plan = json.load(f)

    last = {"stage": ""}

    def show(stage: str, fraction: float, message: str) -> None:
        if stage != last["stage"] or message.endswith("0 seconds") or "slide" in message or "Finished" in message:
            print(f"[{fraction * 100:5.1f}%] {message}", flush=True)
            last["stage"] = stage

    try:
        result = make_video(plan, a.out, app_url, token, voice=a.voice, speed=a.speed,
                            captions=False if a.no_captions else None, on_progress=show)
    except Exception as e:  # a clear message instead of a wall of traceback; the full detail is still on the line below
        print(f"\nFAILED: {e}", file=sys.stderr)
        return 1
    print(f"\nDone in {result['took']} s: {result['mp4']}")
    print(f"  {result['seconds']} s long, {result['bytes'] / 1e6:.1f} MB, voice {result['voice']}, captions {'on' if result['captions'] else 'off'}")
    print("  where the time went: " + ", ".join(f"{k} {v} s" for k, v in result["stages"].items()) + f" (drawing used {result['parts']} parts at once)")
    return 0


if __name__ == "__main__":
    sys.exit(main())
