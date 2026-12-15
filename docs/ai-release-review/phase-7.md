# Phase 7: Check a release policy locally or in CI

Generate the baseline and candidate reports from the same suite using the commands in Phase 6. Then run:

```sh
npm run eval:gate -- benchmarks/ai-release-review/refund-suite.json /tmp/refund-v1.json /tmp/refund-v2.json benchmarks/ai-release-review/release-policy.json
```

The example **fails**: the candidate approves an expired return that should be escalated. Comparing the baseline to itself passes with this fixture. The gate expects the same target, suite revision, and evaluator version. Unknown cases make reports incompatible. Missing, skipped, and errored cases block coverage checks rather than improving the score. Critical candidate cases always need to pass regardless of the configured pass threshold or regression allowance.

Exit codes: **0** all rules passed, **1** evaluated and blocked, **2** invalid inputs or unsuitable report pair. CI can use the exit code directly. This command neither deploys nor approves a release. It only blocks a pipeline if a maintainer explicitly wires it into that pipeline. A green check is not a substitute for reviewing the suite's design or the provenance of the reports.
