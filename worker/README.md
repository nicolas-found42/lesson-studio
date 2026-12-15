# Lesson Studio renderer

Follow the [local setup](../README.md) to launch both processes. For separate services, start `python -m render.worker` from this directory with the same absolute STUDIO_DATA_DIR and private RENDER_TOKEN as the web server. APP_URL points at the local web server. Use --once to claim one available job, optionally setting VIDEO_JOB_ID. The worker needs Python 3.11 or newer with modern SQLite, Chrome or Playwright Chromium, and a bold TrueType font. Set CAPTION_FONT to override font detection.


For normal pace, a measured overrun above 5% can speed up the narration by at most 8%. Word timings use the same factor. Explicit slower and faster choices keep their selected pace.

Pillow draws reveals, transitions and captions. NumPy synthesizes the music. FFmpeg encodes H.264 and mixes AAC audio. The database records a video only after the private MP4 is on disk. A successful job includes the output duration and the elapsed times for photography, narration, drawing and mixing. The job and published selection are separate so a new render keeps the previously approved video.

Run `python -m pytest -q` here. A standalone sample render needs a separately started web app with matching RENDER_TOKEN. Run `python -m render samples/sample-lesson.json --out out/sample` with APP_URL set. This calls the configured speech service.
