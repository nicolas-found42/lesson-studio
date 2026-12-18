# Lesson Studio

Turn a skill, plugin or brief into an editable lesson, then make a narrated MP4. The Next.js app and Python renderer run on the same computer. Both use SQLite directly.

## Quick start

Use Node 24, Python 3.11–3.13 with SQLite 3.38+ and Chrome. From the repository root on macOS or Linux run the following.

```sh
python3 -m venv "$HOME/.lesson-studio/venv"
"$HOME/.lesson-studio/venv/bin/python" -m pip install -r worker/requirements.txt ./worker/fastframes
(cd worker && "$HOME/.lesson-studio/venv/bin/python" -m render.model)
cd web
npm ci
npm run build
npm run studio
```

The optional [frame accelerator](worker/README.md#frame-rendering) builds with a C compiler. Without it, the renderer uses Pillow.

On Windows, create the virtual environment under %USERPROFILE%\.lesson-studio\venv and use Scripts\python.exe. If Chrome is unavailable, run the environment's Python with `-m playwright install chromium`. Set STUDIO_PYTHON to select another virtual environment.

Open [Lesson Studio](http://127.0.0.1:3100/signup) and create an account. The launcher starts both processes on the same machine and creates a fresh shared render token on each launch. Stop both with Ctrl+C. Use `npm run dev:local` for live editing. PORT changes the loopback port.

### Local voices

[Kokoro](docs/research/keyless-narration.md) runs on the CPU. Setup downloads and verifies about 142 MB of model files once. Speech then works offline without a key or per-minute charge. In **Slides**, record or upload a voiceover for any slide. That recording takes precedence over the slide and default voices. Captions follow the script, so update the recording if you change the words. Recordings stay in SQLite with the lesson. Preview any of the eight voices on the Video step without spending a render request. Earlier videos keep their recorded voices. Older drafts default to Heart on the next render.

### Live providers

Set the following in web/.env.local and supply OPENROUTER_API_KEY in the environment. Restart after changes. With no writing provider selected, sample text is used.

```dotenv
AI_PROVIDER=openrouter
AI_MODEL=deepseek/deepseek-v4.1-flash
IMAGE_PROVIDER=openrouter
IMAGE_MODEL=anthropic/claude-haiku-5.5
```

This setup sends text and references to DeepSeek and screenshots to Claude. OpenRouter routes the writing and image requests. See [model selection](web/README.md#writing-model-selection) for per-author overrides.

## Storage and hosting

STUDIO_DATA_DIR defaults to ~/.lesson-studio/data. The studio.sqlite database holds accounts, hashed passwords, session digests, lessons, history, images, templates and the render queue. MP4s live in videos/ and cached speech in work/. Keep the whole directory private and outside the checkout. New accounts have three video requests per UTC day. Failed attempts do not count.

For a team, use a [persistent host](deploy/README.md), HTTPS and REQUIRE_APPROVAL=true. Existing accounts and lessons from an earlier backend are not transferred automatically.

## Video jobs and rendering

The [Python worker](worker/README.md) captures slides in Chrome, animates them with Pillow and adds word-timed narration and generated music. FFmpeg produces a 1920×1080 H.264/AAC file at 30 fps. Video approval is private to your account.

### The lesson workflow

A good lesson depends on decisions about what to teach, what to show, and what to say. Lesson Studio gives you a chance to review each of those decisions before a video is made.

| Step | What you do |
| --- | --- |
| **Idea** | Describe the topic and choose a direction. You can add pasted source material, Markdown or text files, and supported skill or plugin ZIPs as references. |
| **Outline & script** | Set the target length and speaking pace. You can add screenshots before writing the outline and confirm any descriptions the app suggests. Review the script and its source-check notes before building slides. |
| **Slides** | Edit the text, layout, and voiceover. Add pictures or capture a shared tab in a supported browser. Use a [template](#slide-templates) for the visual style, or open **Export** to save a PDF. |
| **Video** | Preview and choose a voice and decide whether captions appear on screen. Request a render once the slides are approved. |
| **Review** | Watch and compare the renders for this lesson. Videos stay in the library until you delete them. Choose one to approve. |
| **Published** | Open or download the approved video. Published is the lesson's approval state. The video stays private in the account until you share the downloaded file. |

The lesson's progress shows which steps it has reached. You can revisit reached steps, and the approved idea stays fixed. Changing slides or narration after rendering can mark earlier videos as out of date. They remain available in **Review**.

### Slide templates

For a series of lessons with a consistent look, create a template under **Templates** and apply it in **Slides**. A template sets the colors, fonts, wordmark or logo, and footer. Importing a PowerPoint file extracts its theme into Lesson Studio's slide designs. The video worker draws slides with the same slide component the editor uses.

### Writing models

You can try the authoring flow with the built-in mock provider, which produces sample text without an external writing service. For live writing, the server has a default provider. A saved choice under **Profile → Writing model** takes precedence when that user next asks for ideas, an outline, or a slide revision. The model receives the text needed for that action, including reference text when used in the prompt.

The server default provider handles the separate check against lesson sources. The [video worker](#video-jobs-and-rendering) generates narration audio when it renders.

### Server default writing provider

These are server-side settings for [writing models](#writing-models). See the [writing model setup](web/README.md#writing-model-selection) for credentials read by the per-user catalog.

#### `AI_PROVIDER`

Selects the default writer. Accepts `mock`, `anthropic`, `groq`, `gemini`, `openrouter`, `ollama`, or `openai-compatible`. Defaults to `mock`. See [Writing models](#writing-models).

| Setting | Accepted value and default |
| --- | --- |
| `AI_MODEL` | Model ID for the OpenAI-compatible defaults. Groq defaults to `openai/gpt-oss-120b`. Set a model ID for the other compatible defaults. |
| `AI_BASE_URL` | OpenAI-compatible API base URL. Preset providers supply one. Set it for `openai-compatible`. |
| `OPENROUTER_API_KEY` | Used by the OpenRouter catalog and its default endpoint. The example uses `deepseek/deepseek-v4.1-flash`. |
| `IMAGE_PROVIDER` | Set to `openrouter` with IMAGE_MODEL or `anthropic` for separate screenshot analysis. Otherwise uses the default provider. |
| `AI_API_KEY` | Server default API key for an OpenAI-compatible provider. Optional for local Ollama. |
| `ANTHROPIC_API_KEY` | Server credential required by the Anthropic adapter. |
| `ANTHROPIC_BASE_URL` | Optional base URL override for the Anthropic SDK. Omit it to use the SDK default. |
| `ANTHROPIC_MODEL` | Model ID for the Anthropic adapter. Defaults to `claude-haiku-5-5`. |
| `ANTHROPIC_EFFORT` | `low`, `medium`, or `high`. Defaults to `medium`. |

The defaults live in the [provider selector](web/lib/ai/provider.ts) and [Anthropic adapter](web/lib/ai/anthropic.ts).

## Checks

Run `npm run lint`, `npx next typegen`, `npx tsc --noEmit`, `npm test` and `npm run build` in web/. Run `python -m pytest -q` in worker/ using its virtual environment.

### Editing and reviewing a draft video

Open **Review → Edit or make another video** to change the current narration. Select a slide or seek in the matching render, change the words or speaker, and save. Older videos without chapter times use estimated slide times. The default voice applies to slides without an override. You can reset all overrides together, change the pace or turn off background music. **Make the video** creates a separate render and counts toward the normal daily limit.

To get feedback, open **Share draft** on one unapproved video. Enter an existing active Studio account on this installation. That account can play and save the video and leave timed comments under **Home → Shared with you for review**. Studio sends no email. The reviewer cannot see lesson files or other versions. Ending review, deleting the render or approving it deletes the review thread and stops further access. Copies already saved by the reviewer remain outside Studio. Use trusted accounts on a shared installation. A loopback-only server is accessible only on its host.

### Skill Swap files and handoff

**New → Add a skill or file** accepts a local Skill Swap skill-detail JSON response containing the skill and its versions. Studio reads the current approved, unwithdrawn version’s name, description and instructions. Only a single untrimmed Skill Swap reference carries its release identifiers into the handoff. These identifiers come from the selected file. Studio does not authenticate the export or check for later revocations.

Download the how-to guide from **Slides → Export**. After approving a render of the current script, **Published → Download lesson package** saves a ZIP with the guide, MP4 and a JSON manifest containing the video SHA-256 and available source identifiers. This is a local transfer file. No Skill Swap account is connected and no remote publication occurs.
