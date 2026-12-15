# Phase 2: Attach an eval report to a decision

On a decision where you can edit evidence, open **Attach an eval report** and select a v1 JSON file. The decision shows the target, suite, reported pass/fail/skip/error counts, and a SHA-256 digest. Results start as **open, low-confidence evidence**: the upload proves which bytes were attached, not whether an evaluation actually ran. Workspace members can download the original bytes from the evidence entry.

Uploading the same validated report to the same decision is a no-op even if its JSON was reformatted. The first attachment's original bytes and digest stay intact. A genuinely new attachment participates in the existing review fingerprint, so prior review sign-offs remain in history but no longer count for the changed decision. The raw file lives separately from decision summaries and is not included in report/dossier exports by this feature.

The additive PostgreSQL migration must be applied before deploying code that reads the new field. The existing Supabase role setup is assumed. Do not put prompts, outputs, secrets, or customer data in the report. This phase does not compare reports, run models, or authorize a release.
