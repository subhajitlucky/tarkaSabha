# Phase 6: Run a suite without Tarka Sabha or paid model access

```sh
npm run eval:run -- benchmarks/ai-release-review/refund-suite.json replay benchmarks/ai-release-review/replay-v1.json /tmp/refund-v1.json
npm run eval:run -- benchmarks/ai-release-review/refund-suite.json replay benchmarks/ai-release-review/replay-v2.json /tmp/refund-v2.json
npm run eval:compare -- /tmp/refund-v1.json /tmp/refund-v2.json
```

Replay grades supplied output; it does not call an AI model. The synthetic candidate makes one critical regression. Reports contain case IDs and outcomes, not prompts, expected answers, or model text. A missing response is a skip. A provider error is an error, not a failed assertion. A successful command means the report was written, not that the release passed. Outputs must use a new filename.

Runner reports now label the source as `replay` or `live`. Literal evaluator v2 treats blank or whitespace-only output as an error, even for an `excludes` check. Regenerate both reports when comparing v2 results; historical v1 reports remain readable but must not be compared against v2 reports.

## Optional local model

Use mode `local` with a user-started loopback server implementing the [Chat Completions API, for example llama.cpp](https://github.com/ggml-org/llama.cpp/blob/master/tools/server/README.md):

```json
{"target":{"id":"refund-assistant","revision":"local-model-and-prompt-build-1"},"port":8080,"model":"local-model"}
```

The CLI connects only to IPv4 loopback, with no credential, redirect, tools, or proxy support. It limits local mode to 20 cases, a 15-second request deadline, and a 90-second run budget. Start the server yourself and only use approved test prompts. Set the target revision to identify the actual model and prompt/settings you ran. A true local model may return useful prose that fails a strict literal assertion; use these checks only where the exact behavior matters. For a hosted model or richer metric, generate results in an existing eval tool and import normalized results instead.
