ALTER TABLE "Evidence" ADD COLUMN "evalReportKey" TEXT;
CREATE UNIQUE INDEX "Evidence_decisionId_evalReportKey_key" ON "Evidence"("decisionId", "evalReportKey");
CREATE TABLE "EvalEvidenceReport" (
    "evidenceId" TEXT NOT NULL,
    "original" BYTEA NOT NULL,
    CONSTRAINT "EvalEvidenceReport_pkey" PRIMARY KEY ("evidenceId"),
    CONSTRAINT "EvalEvidenceReport_evidenceId_fkey" FOREIGN KEY ("evidenceId") REFERENCES "Evidence"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
ALTER TABLE "EvalEvidenceReport" ENABLE ROW LEVEL SECURITY;
REVOKE ALL PRIVILEGES ON TABLE "EvalEvidenceReport" FROM anon, authenticated;
