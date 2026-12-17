"""Replay one captured lesson without repeating Chrome or Kokoro. See worker/README.md."""
import argparse
import hashlib
import json
import time
from pathlib import Path

from render.states import build_states
from render.timeline import build_timeline
from render.video import FPS, draw_video
from render.voice import duration


def main() -> None:
    cli = argparse.ArgumentParser(description=__doc__)
    cli.add_argument("plan", type=Path)
    cli.add_argument("work", type=Path, help="Output of a KEEP_WORK=1 render of this plan")
    cli.add_argument("output", type=Path)
    cli.add_argument("--no-captions", action="store_true")
    args = cli.parse_args()
    plan = json.loads(args.plan.read_text(encoding="utf-8"))
    saved = json.loads((args.work / "timeline.json").read_text(encoding="utf-8"))
    tempo = saved["tempo"]
    states, entries, outro = build_states(plan["sections"], plan["title"])
    paths = [str(args.work / "shots" / f"state{i}.png") for i in range(len(states))]
    lengths, timings = [], []
    for i, section in enumerate(plan["sections"], 1):
        wav = args.work / f"voice{i}.wav"
        meta = json.loads(wav.with_suffix(".wav.json").read_text(encoding="utf-8"))
        if meta["text"] != section["narration"]:
            cli.error(f"Slide {i} narration differs from the recording")
        lengths.append(duration(str(wav)) / tempo)
        timings.append([dict(w, t=w["t"] / tempo, d=w["d"] / tempo) for w in meta["words"]])
    timeline = build_timeline(entries, lengths, timings)
    if timeline.voice_starts != saved["voiceStarts"] or timeline.total != saved["total"]:
        cli.error("The recorded timeline differs from this replay")
    start = time.perf_counter()
    parts = draw_video(paths, [e.states for e in entries], outro, timeline, str(args.output), not args.no_captions)
    elapsed = time.perf_counter() - start
    with args.output.open("rb") as f:
        digest = hashlib.file_digest(f, "sha256").hexdigest()
    print(f"{int(timeline.total * FPS)} frames, {parts} parts, {elapsed:.3f} s, SHA256 {digest}")


if __name__ == "__main__":
    main()
