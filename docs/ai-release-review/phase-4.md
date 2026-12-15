# Phase 4: Record a release verdict

In **Compare attached eval reports**, choose a baseline and candidate. After reviewing the differences, give a short reason and select **Record ship** or **Record hold**. The app records this under the existing approval history. The record includes both target revisions, the exact report digests, and the reason. The review revision covers the decision and evidence. A changed decision or evidence requires a fresh comparison and sign-off; prior reviews stay in history.

Ship means a person approved the reviewed revision. Hold means a person rejected it for now. Neither button deploys code, blocks a pipeline, verifies the source results, or overwrites the manually set decision state. For the synthetic example, record Hold because the candidate failed the previously passing expired-return case.
