# Phase 3: Compare two eval reports

Attach both synthetic fixtures from `benchmarks/ai-release-review/` to a decision. Open **Compare attached eval reports**, choose v1 as the baseline and v2 as the candidate, then compare.

Expect one regression (`expired-return`, pass → fail), one coverage change (`damaged-item`, skip → error), and two unchanged cases. Comparison matches stable case IDs rather than array positions. Target identity, suite identity and revision, and evaluator identity and version must match. The target revisions can differ.

The comparison is read-only. It neither verifies the uploads nor stores a verdict. Missing results, errors, and skips are coverage changes when the outcome differs, not evidence of improvement or regression. The reusable comparison function lives in `src/lib/eval-comparison.ts`.

The same comparison also runs without Tarka Sabha or PostgreSQL:

```sh
npm run eval:compare -- benchmarks/ai-release-review/baseline.json benchmarks/ai-release-review/candidate.json
```

Code 0 means the inputs were comparable, not that the candidate passed. Invalid or incomparable reports return 1; incorrect usage or unreadable files return 2.
