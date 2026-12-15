# Phase 5: Build portable test suites

No Tarka Sabha account, database, or model is needed.

```sh
npm run eval:suite -- init refunds /tmp/refunds-empty.json
npm run eval:suite -- add /tmp/refunds-empty.json benchmarks/ai-release-review/expired-return.case.json /tmp/refunds-v1.json
npm run eval:suite -- check /tmp/refunds-v1.json
```

A case has a stable ID, input, a critical flag, and one or more assertions.
`equals`, `includes`, and `excludes` are literal, case-sensitive text checks.
Use synthetic data and never put secrets or customer data into a suite. The CLI never overwrites an existing file. The revision is a hash of validated case content; reordering cases does not change it, but modifying inputs, assertions, or criticality does. Exact text checks are useful for controlled outputs, not proof that a free-form answer is correct.

[Promptfoo already supports many more assertion types](https://www.promptfoo.dev/docs/configuration/expected-outputs/). This suite is deliberately small: it serves the release-review demo and portable local/CI checks, not as a replacement for general eval tools.
