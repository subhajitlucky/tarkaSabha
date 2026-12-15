# Phase 8: Link eval evidence to a GitHub run

This integration is opt-in. It creates a check summary and commit link without posting comments, requesting write permissions, or attaching anything to Tarka Sabha automatically.

After producing the baseline and candidate reports in a workflow, set the candidate target revision to the **actual full checked-out commit SHA when producing the report**. Do not relabel a report tested against a different revision. The built-in GitHub Actions environment provides the repository, SHA and run ID.

```sh
npm run --silent eval:github -- suite.json baseline.json candidate.json policy.json >> "$GITHUB_STEP_SUMMARY"
```

The command rejects a candidate that does not match the commit, writes a Markdown summary, and returns 0 for pass, 1 for blocked, or 2 for an invalid run. Use GitHub's artifact upload in a subsequent always-run step if you want the normalized report JSON available even when the gate blocks. The same candidate JSON can be imported into Tarka Sabha for a human decision. The CI summary is traceability, not signed provenance or a human approval. No workflow is enabled by this change.

The summary shows both report source labels and distinguishes `REPLAY PASS` and `UNVERIFIED SOURCE PASS` from a live-labelled `PASS`. Set `"requireLive": true` to disallow either non-live source in a release gate; commit binding alone does not show that a provider was called.

[GitHub job summaries](https://docs.github.com/en/actions/reference/workflows-and-actions/workflow-commands#adding-a-job-summary)
