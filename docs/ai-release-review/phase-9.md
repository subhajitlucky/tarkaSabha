# Phase 9: Download a portable release dossier

Record a new Ship or Hold verdict after this migration. In the decision's **Approvals** section, select **Download release dossier** on that verdict. Only workspace members who can see the decision can download it. The JSON includes the exact pair of original normalized reports, their SHA-256 digests, the review reason, and both the reviewed revision and the current revision at export. An older verdict can be downloaded without being mistaken for current approval.

```sh
npm run eval:dossier -- ./release-dossier.json
```

The offline verifier checks both attachments and recomputes their comparison. This catches inconsistencies, not a recipient's malicious rewrite of the entire unsigned dossier. It does not certify authorship or validate the quality of the original model eval. Review the reason before sharing: the download is private until you choose to share it. Existing release verdicts without structured review metadata stay in history and do not receive a downloadable dossier. No backfill or destructive migration is needed.
