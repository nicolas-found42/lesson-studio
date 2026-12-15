# Faster video frame rendering

The [native extension](../../worker/fastframes/frames.c) accelerates Pillow-compatible bicubic resampling by skipping convolution on proven flat source regions. Keep RGB24, x264 settings, and segment boundaries fixed. Compare raw RGB and decoded video frame hashes and measure drawing separately from encoder backpressure. Measurements follow below.

## Current render

Lesson Studio screenshots are captured as 3840 × 2160 PNGs. The renderer lazily decodes them to RGB, calculates a fractional camera crop every frame, uses Pillow bicubic resampling, and resamples additional pictures for reveals and crossfades. It composites the caption pill after the white entrance and exit fades. The worker pipes each full 1920 × 1080 RGB frame to an x264 encoder at 30 fps, medium preset, CRF 21, two threads, and yuv420p. Parallel ranges are encoded independently and joined by stream copy. A full RGB24 frame is 6,220,800 bytes, or about 178 MiB per second of video. [Screenshot capture](../../worker/render/shots.py#L49) · [Frame path](../../worker/render/video.py) · [Encoder and join](../../worker/render/video.py) · [Render constants](../../worker/render/config.py#L8)

Pillow's `reducing_gap=2.0` only inserts an integer reduction if a crop-to-output dimension ratio reaches 4. Typical Lesson Studio sources yield factors of one with and without captions. The existing path is a native two-pass resample with per-axis coefficient generation and 8-bit rounding and clipping after each pass. Pre-shrinking a screenshot and applying the camera crop to that intermediate changes the samples and the rounding points. [Pillow resize source](https://github.com/python-pillow/Pillow/blob/13.0.0/src/PIL/Image.py#L2421-L2446) · [Pillow resample source](https://github.com/python-pillow/Pillow/blob/13.0.0/src/libImaging/Resample.c#L226-L328)

## Exact flat-region resampling

- Match Pillow 13.0.0's conversion of crop coordinates to float32 and subtraction in float32 before dividing by output size in double precision. Preserve the center formula, bounded sample coordinates, bicubic support widened for downscaling, coefficient normalization, and signed quantization at 22 bits. Each pass starts at half a fixed-point unit and clips the result to an 8-bit channel. Verify rounding against the installed Pillow build. [Pillow resize binding](https://github.com/python-pillow/Pillow/blob/13.0.0/src/_imaging.c#L2222-L2245) · [Pillow coefficient generation](https://github.com/python-pillow/Pillow/blob/13.0.0/src/libImaging/Resample.c#L226-L328) · [Pillow RGB convolution](https://github.com/python-pillow/Pillow/blob/13.0.0/src/libImaging/Resample.c#L387-L409)
- Skip a tile only where every source pixel in the full contributing footprint has the same RGB value, including samples that cross tile boundaries. For each axis, let `S` be the sum of its quantized coefficients. The condition `abs(S - 2**22) * 255 < 2**21` proves that a constant byte retains its value after Pillow's fixed-point rounding. Validate both axes, or evaluate the constant contribution with the same arithmetic. Verify seams with high-frequency patterns, neighboring flat colors, and clipping at each image edge. [Pillow resampling bounds and rounding](https://github.com/python-pillow/Pillow/blob/13.0.0/src/libImaging/Resample.c#L219-L328)
- Pillow 13 switches to vertical-first when the input height minus the output height is positive and exceeds twice the input width minus twice the output width. The standard 3840 × 2160 to 1920 × 1080 or 1696 × 954 path stays horizontal-first. Restrict the accelerated path to supported shapes and preserve Pillow for other inputs because changing pass order can change the rounded pixels. [Pillow pass-order decision](https://github.com/python-pillow/Pillow/blob/13.0.0/src/libImaging/Resample.c#L842-L872)

## Other options

| Option | Exactness and scope |
| --- | --- |
| Reuse the white caption canvas outside the fades, and select active slides and captions once | Keep the RGB canvas owned by the current render range, replace the slide area, and restore the entire caption band from the white reference or clear the last pill rectangle before reusing it. Keep the same masked paste and the same entrance and exit blend order. Preserve the last eligible slide, first active caption, and word timing, including tied timestamps. This removes full-frame allocation and redundant timeline scans. |
| Skip provable identity work | At the start of a reveal or crossfade, Pillow's blend can round the opacity to zero. A branch at exact zero can return the operand if its ownership permits subsequent mutation. Cache a camera image only for an exactly repeated source identity, output size, and crop, with bounded retention and clear ownership. Normal timelines keep moving through each crossfade, so this opportunity depends on actual repeats. |
| Schedule more drawing work with the same segment boundaries | Pillow releases the GIL during native RGB resampling. A bounded ordered queue can overlap drawing or packing with the encoder while delivering the same bytes at each frame index. Keep mutable picture and caption caches worker-local or preload immutable inputs. Each queued 1080p RGB payload costs about 5.93 MiB, before Pillow image buffers. Vary active render concurrency independently of the existing x264 part boundaries and measure actual encoder contention. |
| Vectorize convolution | SIMD can operate on RGB channels or adjacent output pixels while retaining both rounding points. Pillow-SIMD documents SSE4 and AVX2 builds. It needs separate dependency and parity checks on x86, and those targets exclude the ARM64 development host. |
| Move transforms to FFmpeg or another scaler | FFmpeg's `zoompan` uses integer crop coordinates and libswscale bicubic. Pillow samples a fractional box with its own kernel and fixed-point arithmetic. The filter is unsuitable for pixel-exact replacement. Encoder presets and hardware encoders change the lossy encode and are outside the exact-output path. |

[Frame compositing and clip order](../../worker/render/video.py) · [Camera timing](../../worker/render/timeline.py#L78) · [Pillow blend source](https://github.com/python-pillow/Pillow/blob/13.0.0/src/libImaging/Blend.c#L19-L66) · [Pillow GIL release](https://github.com/python-pillow/Pillow/blob/13.0.0/src/_imaging.c#L195-L206) · [Pillow-SIMD hardware support](https://github.com/uploadcare/pillow-simd#status) · [FFmpeg zoompan implementation](https://github.com/FFmpeg/FFmpeg/blob/master/libavfilter/vf_zoompan.c#L154-L216) · [FFmpeg libx264 options](https://ffmpeg.org/ffmpeg-codecs.html#libx264_002c-libx264rgb)

## Test protocol

- Freeze screenshots, timeline, font, Pillow build, FFmpeg build, x264 settings, and segment boundaries. Measure full render wall time separately from the time spent drawing frames, packing RGB bytes, and writing or waiting for FFmpeg. A write can block on FFmpeg, so its measured duration includes encoder backpressure.
- Compare raw RGB hashes for every frame on identical jobs. Include captions on and off, active words, fades, reveal boundaries, both motion directions, segment boundaries, text-heavy slides, photographs, and high-frequency detail. Also compare decoded video frame count, dimensions, timestamps and hashes with `ffmpeg -i INPUT -map 0:v:0 -f framehash -`. Keep the existing audio path for the end-to-end check. [FFmpeg framehash](https://ffmpeg.org/ffmpeg-formats.html#framehash)
- Existing segment tests intentionally tolerate codec differences when the number of segments changes. Keep identical boundaries when claiming exact decoded output. Compare perf runs on the intended worker using the same source inputs, with repeated runs and peak memory recorded. [Parallel video tests](../../worker/tests/test_video_parallel.py)

## Measured results

The test machine was an Apple M5 Pro using Python 3.12, Pillow 13.0.0 and the same bundled FFmpeg on both revisions. The input was a synthetic Draft Desk lesson with three slides, an embedded screenshot, six 4K states, 130 written tokens and Kokoro Heart narration. It produced 1,687 frames. The baseline was `921fc15`. The [replay tool](../../worker/benchmark_frames.py) timed the full draw, encode and join stage with six segments, excluding capture, speech and mixing. The [reproduction procedure](../../worker/README.md#reproduce-a-comparison) works with the bundled sample or another lesson. Different slide content will produce different timings.

| Stage | Pillow | Accelerated |
| --- | ---: | ---: |
| Captions on, run 1 | 17.795 s | 5.439 s |
| Captions on, run 2 | 16.254 s | 5.565 s |
| Captions on, run 3 | 16.257 s | 5.708 s |
| Median | 16.257 s | 5.565 s |
| Captions off, single run | 16.237 s | 5.888 s |

The order was baseline, accelerated, accelerated, baseline, baseline, accelerated. Median elapsed time fell by 65.8%, a 2.92× speedup. The highest resident set reported by macOS `/usr/bin/time -l` for the captioned runs increased from 558 to 576 MiB. That counter does not measure the sum of concurrent process peaks. A prior run while other tests were active gave medians of 21.339 and 7.908 seconds. The speedup depends on available CPU and flat area. For fewer than 20% flat tiles the worker keeps the Pillow path. A full-screen photograph should not be expected to see the same benefit.

The 24 × 24 source tiles include up to nine more pixels on each far edge in the uniformity test. Each tile is classified once per decoded picture. The current renderer keeps the camera path, output resolution, 30 fps, captions, x264 medium preset, CRF 21, yuv420p and segment boundaries. It also wakes immediately on completion instead of waiting out the last progress interval.

### Output checks

- SHA-256 matched on all 1,687 uncompressed RGB frames in a separate parity run. FFmpeg decoded-frame checksums and timestamps matched as well. The six final captioned picture-only files had SHA-256 `5f711d93283e2a6f72a923043481445a1e6e09f1086c22ede3672ab882aee5f6`. The two caption-free exports both had SHA-256 `67bee2946a08fadc387b5125d8487029cbf5d290898ce6fe24c2269eba0b3c3f`.
- A fresh `python -m render` job took 23.2 seconds before and 12.0 seconds after, including Chrome, Kokoro and audio mixing. The independently generated third recording differed by 10 ms, so those two files were different. Repeating with the same recordings produced a byte-identical 7,635,365-byte MP4, timeline and SRT. That cached run took 7.4 seconds.
- [Tests](../../worker/tests/test_fast_frames.py) compare exact bytes with Pillow across both directions, edges, random detail and two output sizes. The default fallback works without a compiler. Production Linux throughput and Windows builds have not been benchmarked.

## Source manifest

| Source | Scope |
| --- | --- |
| [Lesson Studio revision 921fc15](https://github.com/nicolas-found42/lesson-studio/blob/921fc15/worker/render/video.py) | Video, timeline, capture, constants, and existing worker tests. The baseline allowed Pillow 10 or newer. The new worker pins the tested Pillow 13.0.0. [Worker dependencies](../../worker/requirements.txt) |
| [Pillow 13.0.0](https://github.com/python-pillow/Pillow/tree/13.0.0) | Installed reference version for resize, fixed-point resampling, blend, and GIL release. |
| [Pillow-SIMD upstream](https://github.com/uploadcare/pillow-simd) | Supported acceleration targets. |
| [FFmpeg upstream](https://github.com/FFmpeg/FFmpeg/blob/master/libavfilter/vf_zoompan.c) and [official formats reference](https://ffmpeg.org/ffmpeg-formats.html) | Filter crop and scaler, rawvideo input, and decoded frame comparison. |
