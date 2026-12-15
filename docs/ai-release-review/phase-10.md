# Phase 10: Run a regression recheck on a schedule you control

Nothing is scheduled automatically. The one-shot command uses the same suite and policy as the release gate, runs the saved candidate manifest again, and remembers blocked rules and case IDs in a local state file. It emits a new alert only when a blocker appears or returns. Recoveries are printed once; a previously failing case stays unresolved through errors, skips or missing results until it actually passes. Normal runs with unchanged results print nothing (use npm's silent flag).

```json
{
  "suite": "benchmarks/ai-release-review/refund-suite.json",
  "baseline": "/tmp/refund-v1.json",
  "policy": "benchmarks/ai-release-review/release-policy.json",
  "mode": "replay",
  "manifest": "benchmarks/ai-release-review/replay-v2.json",
  "state": "/tmp/tarka-refund-watch-state.json"
}
```

```sh
npm run --silent eval:recheck -- watch-config.json
```

For a real recheck, keep the baseline pinned, use `local` with an already-running loopback model server, and store state in a private persistent directory. Replay mode checks the watch logic without a model. Schedule that one command via cron or your own scheduler with the repository as its working directory. Treat exit **1** as newly blocked, **0** as no new blocker, and **2** as a check/configuration failure. An unchanged failing result can exit 0 because it has already alerted; use `eval:gate` for a release decision. No messages are sent to third parties. Only clear an abandoned lock after verifying there is no running check. A different baseline, policy, or source mode starts a new monitoring history; keep separate state paths for live and replay runs if you use both.
