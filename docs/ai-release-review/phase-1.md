# Phase 1: Validate eval evidence before it enters a decision

```sh
npm run eval:validate -- benchmarks/ai-release-review/baseline.json
npm run eval:validate -- benchmarks/ai-release-review/candidate.json
```

The two fixtures are synthetic reports, not actual model runs. Exit code 0 means the shape is valid, **not** that the AI passed or is ready to ship. Code 1 means invalid evidence; 2 means unreadable input or incorrect CLI usage. The validator uses no external service or credentials, and does not change a decision or store anything.

## The v1 handoff

One JSON document describes one completed run against one target revision. See the fixtures for complete examples.

| Field | Meaning |
| --- | --- |
| schemaVersion | The number 1. No implicit fallback across contract versions. |
| runId / completedAt | Producer's run identifier and UTC timestamp. |
| suite.id / suite.revision | Stable suite identity and immutable revision. Change the revision if the test inputs, expected behavior, or evaluation rules change. |
| target.id / target.revision | System being evaluated and the exact configuration/revision under test, including the model and prompt settings as appropriate. |
| evaluator.name / evaluator.version | Tool and version producing the outcomes. |
| source (optional) | `live` for an actual provider call, `replay` for supplied outputs. Omitted means unknown. The producer declares this; it is not independently verified. |
| cases | 1–5000 stable case IDs and an outcome: pass, fail, skip, or error. IDs must be unique in a run. An absent case was not reported; it is not an implicit pass or skip. |

For meaningful comparisons, keep case IDs stable across comparable runs and compare like-for-like suite revisions and evaluator versions. Identifiers are case-sensitive, up to 128 characters, and consist of an initial ASCII letter or digit followed by ASCII letters/digits or `._:/@+-`. Timestamps use UTC with optional three-digit milliseconds. Reports are limited to 1 MiB. Unknown fields are rejected; raw prompts, responses, and personal data do not belong here (do not embed them in IDs either).

## Existing formats, not a new test runner

[Promptfoo](https://www.promptfoo.dev/docs/configuration/outputs/) already exports JSON, JSONL, and JUnit with result rows. [DeepEval](https://deepeval.com/docs/evaluation-flags-and-configs) already saves JSON test results. Keep those as producer formats. The small handoff above carries only what a release review needs: identities, outcomes, and version context. Native producer exports aren't accepted directly yet. An adapter should explicitly choose one target per report and map stable case IDs; array indices alone are not trustworthy after cases are reordered.

Duplicate JSON object keys are rejected, even when the keys use different escape spellings. This validates structure, not who ran a test, whether its outcome is true, or whether the cases cover the product's risks. Original producer artifacts and import provenance are Phase 2 concerns, subject to the workspace's data policy. Never upload secrets or raw user data by default.
