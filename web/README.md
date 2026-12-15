# Lesson Studio web app

See the [quick start](../README.md) to run the web app and renderer together.

## Writing model selection

Start the web server in a shell that exports your provider keys. Open **Profile → Writing model**, choose a provider, select a model and click **Use selected model**. Each signed-in writer can set a preference. The next idea, outline or slide revision reads it immediately. **Use server default** restores the existing AI configuration.

The selector reads the installed Ollama catalog and the model lists for providers configured in the server environment. The primary credential names are `OLLAMA_CLOUD_API_KEY`, `GROQ_API_KEY`, `MISTRAL_API_KEY`, `META_MUSE_API_KEY`, `OPENCODE_GO_API_KEY` and `OPENROUTER_API_KEY`. For a deployment authorized by Z.AI, the dedicated **Z.AI Coding Plan** adapter reads `ZAI_CODING_PLAN_API_KEY` or `ZAI_API_KEY` from the server environment. Bind the subscriber’s profile UUID in `ZAI_CODING_PLAN_USER_ID`. The picker uses the published Personal Coding Plan catalog and displays base credits per 10,000 tokens. The adapter uses only the Coding Plan Chat Completions endpoint. See the [integration research](../docs/research/zai-coding-plan-integration.md) for eligibility and key billing. Direct Anthropic, OpenAI, Gemini and a configured OpenAI-compatible endpoint also have adapters. The browser receives model metadata and the saved IDs. Keys stay on the server. See the [catalog sources and pricing notes](../docs/research/writing-model-catalogs.md).
