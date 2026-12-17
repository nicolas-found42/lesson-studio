# A keyless narration engine for Lesson Studio

December 14, 2026. English lesson narration and synchronized word highlighting.

## Recommendation

Lesson Studio now runs **Kokoro-82M v1.0 with `kokoro-onnx==0.6.1` and the duration-enabled English INT8 graph**. Synthesis uses the worker CPU. It needs no account, API key or per-request fee. The [provisioner](../../worker/render/model.py) checks SHA-256 digests. The graph measured 114,119,327 bytes on disk and the voices 28,214,398 bytes. The package requires Python below 3.14, so use Python 3.11–3.13 for the worker. [Kokoro model card](https://huggingface.co/hexgrad/Kokoro-82M) · [Published package](https://pypi.org/project/kokoro-onnx/0.6.1/) · [Duration-enabled model release](https://github.com/thewh1teagle/kokoro-onnx/releases/tag/model-files-v1.1)

The default is Heart at speed 0.9, about 159 words per minute on the test lesson. The [voice picker](../../web/lib/voices.ts) includes four male and four female voices across American and British English. Use the Play buttons to compare samples of the same line. [Official samples](https://huggingface.co/hexgrad/Kokoro-82M/blob/main/SAMPLES.md) · [Official voice list](https://huggingface.co/hexgrad/Kokoro-82M/blob/main/VOICES.md)

## Timings and deployment

The previous renderer requested Edge audio and word boundaries per slide via a third-party client. It stored the boundaries with the audio and reused the same voice for every slide. Caption phrases, word highlighting and slide reveals consume `{t, d, w}` records with slide-relative start, duration and display text. The pipeline scales the word timings together with the audio when it speeds up narration. Microsoft's documentation describes Edge Read Aloud as a browser feature, and the client tracker records synthesis handshake failures. [Previous narration adapter](https://github.com/adejokeolaosebikan/lesson-studio/blob/dd5e7cc54b8ef9bec2af8fd8b42319ebb6330c46/worker/render/voice.py) · [Previous render pipeline](https://github.com/adejokeolaosebikan/lesson-studio/blob/dd5e7cc54b8ef9bec2af8fd8b42319ebb6330c46/worker/render/pipeline.py) · [Previous timeline](https://github.com/adejokeolaosebikan/lesson-studio/blob/dd5e7cc54b8ef9bec2af8fd8b42319ebb6330c46/worker/render/timeline.py) · [Microsoft Edge documentation](https://support.microsoft.com/en-gb/edge/use-immersive-reader-in-microsoft-edge?ad=gb&rs=en-us&ui=en-us) · [Edge client failure report](https://github.com/rany2/edge-tts/issues/490)

| Candidate | What the worker receives | Tradeoff |
| --- | --- | --- |
| **`kokoro-onnx` 0.6.1** | `create_timed()` returns samples, sample rate, and predicted **phoneme** timings when the graph exposes a `duration` output. Old exports can return audio with an empty timing list. | Pin the package and exact assets. The maintainer lists the duration-enabled INT8 graph at 114 MB and the full-precision graph at 326 MB before the voice bundle. Validate that word grouping handles normalized text, punctuation and pauses. [API source](https://github.com/thewh1teagle/kokoro-onnx/blob/main/src/kokoro_onnx/__init__.py) · [Model exports](https://github.com/thewh1teagle/kokoro-onnx/releases/tag/model-files-v1.1) |
| **Upstream `kokoro` 0.9.4** | The English pipeline already associates predicted phoneme durations with Misaki tokens and attaches `start_ts` and `end_ts` to each timed token. Results can span several audio segments, each with its own time origin. | Prefer this route if ONNX word grouping fails, then validate the token-to-display mapping and accumulate segment offsets using PCM sample counts. This package depends on Torch and Transformers, requires Python 3.10–3.12, and its default English Misaki pipeline needs the spaCy `en_core_web_sm` package staged for offline startup. [Package](https://pypi.org/project/kokoro/0.9.4/) · [Pipeline](https://github.com/hexgrad/kokoro/blob/main/kokoro/pipeline.py) · [Misaki English initialization](https://github.com/hexgrad/misaki/blob/main/misaki/en.py) |
| **Piper** | Supported voice models can expose phoneme/sample alignment. | Useful as a local CPU comparator. It needs a word mapping layer and per-voice license review. [Engine](https://github.com/OHF-Voice/piper1-gpl) · [Alignments](https://github.com/OHF-Voice/piper1-gpl/blob/main/docs/ALIGNMENTS.md) · [Voice terms](https://github.com/OHF-Voice/piper1-gpl/blob/main/docs/VOICES.md) |
| **Chatterbox Turbo** | Its generation API exposes audio. | An English listening comparator if a local aligner is acceptable. The weights are MIT and upstream describes the code as archived. [Model card](https://huggingface.co/ResembleAI/chatterbox-turbo) · [Upstream repository](https://github.com/resemble-ai/chatterbox) |

The Kokoro weights are Apache-2.0, which permits commercial use and sets terms for redistribution. The `kokoro-onnx` wrapper is MIT. Its 0.6.1 wheel depends on ONNX Runtime, NumPy, `espeakng-loader` and GPL-licensed `phonemizer`. The runtime uses GPL-licensed eSpeak NG for pronunciation. Record the exact model and stock voice provenance and review the packaged dependencies and notices if distributing the worker or image. [Kokoro model license and training attributions](https://huggingface.co/hexgrad/Kokoro-82M#creative-commons-attribution) · [Apache-2.0 terms](https://www.apache.org/licenses/LICENSE-2.0) · [Wrapper license](https://github.com/thewh1teagle/kokoro-onnx/blob/main/LICENSE) · [Wrapper dependencies](https://github.com/thewh1teagle/kokoro-onnx/blob/main/pyproject.toml) · [Phonemizer license](https://github.com/bootphon/phonemizer#licence) · [eSpeak NG license](https://github.com/espeak-ng/espeak-ng/blob/master/COPYING)

## Local measurements

On December 14, the Mac production build rendered the same three-slide Draft Desk lesson with a fresh narration cache. The model files were already installed. The [worker](../../worker/render/pipeline.py) measured each stage and Chrome automation timed the interval from clicking Make the video to the SQLite job finishing.

| Voice | Narration | Click to saved | Video duration |
| --- | ---: | ---: | ---: |
| Microsoft Jenny at `dd5e7cc` | 1.6 s | 18.9 s | 59.5 s |
| Kokoro Heart | 3.8 s | 20.4 s | 56.2 s |

These are single runs with different launch contexts. Kokoro trades additional CPU time for local operation and no external speech dependency. The separately installed writing and vision providers still process their own inputs.

- With outgoing socket connections blocked in a separate narration run, all three scripts synthesized. [The adapter](../../worker/render/voice.py) converts phoneme durations into display-word intervals. On slide two, 44 written tokens produced 41 space-separated pronunciations. Grouping pronunciations by source token restored all 44 timings.
- All 130 whitespace-delimited script tokens appeared in the 29 non-overlapping SRT cues regenerated from the cached recordings. Cross-correlation of the decoded AAC and the source speech at the start and end of each slide found no added audio offset at those six samples. Frames at 3, 26 and 51 seconds showed the correct caption groups. This checks the mix and caption pipeline. Individual phoneme boundaries remain model predictions.
- Whisper base.en transcribed the six recordings one slide at a time. After folding case, normalizing “1” to “one” and splitting hyphenated words, each voice had the same one homophone substitution (“right” for “write”) in 132 tokens. This sample supports comparable intelligibility. Naturalness is a listening judgment. Full Linux render time and memory remain unmeasured.
- [Regression tests](../../worker/tests/test_voice.py) cover corrupt assets, cache invalidation, missing timings, punctuation, amounts, contractions, acronyms, repeated words and long inputs crossing synthesis batches.

## Source manifest

- Hexgrad model card, voice list, samples and English timing pipeline. The published Python `kokoro` 0.9.4 wheel was inspected in memory for the timing implementation.
- ONNX maintainer's source, model release and license. The published `kokoro-onnx` 0.6.1 wheel was inspected in memory for timing behavior and declared dependencies.
- Lesson Studio commit `dd5e7cc`, Microsoft Edge documentation, the Edge client's synthesis issue, and upstream Piper and Chatterbox documentation.
