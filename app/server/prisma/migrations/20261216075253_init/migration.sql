-- CreateTable
CREATE TABLE "Resume" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "userId" TEXT NOT NULL DEFAULT 'default',
    "originalFileName" TEXT NOT NULL,
    "mimeType" TEXT NOT NULL,
    "fileSize" INTEGER NOT NULL,
    "rawText" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'READY',
    "currentVersion" INTEGER NOT NULL DEFAULT 0,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL
);

-- CreateTable
CREATE TABLE "ResumeVersion" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "resumeId" TEXT NOT NULL,
    "version" INTEGER NOT NULL,
    "structuredJson" TEXT NOT NULL,
    "parserModel" TEXT,
    "promptVersion" TEXT NOT NULL DEFAULT 'resume-parser-v1',
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "ResumeVersion_resumeId_fkey" FOREIGN KEY ("resumeId") REFERENCES "Resume" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "JobPosting" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "source" TEXT NOT NULL,
    "sourceJobId" TEXT NOT NULL,
    "url" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "company" TEXT NOT NULL,
    "salary" TEXT,
    "city" TEXT,
    "district" TEXT,
    "experience" TEXT,
    "education" TEXT,
    "description" TEXT NOT NULL,
    "requirements" TEXT,
    "rawContent" TEXT,
    "contentHash" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL
);

-- CreateTable
CREATE TABLE "ScanSession" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "userId" TEXT NOT NULL DEFAULT 'default',
    "source" TEXT NOT NULL DEFAULT 'boss',
    "status" TEXT NOT NULL DEFAULT 'SCANNING',
    "stopReason" TEXT,
    "startedAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "finishedAt" DATETIME
);

-- CreateTable
CREATE TABLE "ScanItem" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "sessionId" TEXT NOT NULL,
    "jobPostingId" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'EVALUATED',
    "evaluationId" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "ScanItem_sessionId_fkey" FOREIGN KEY ("sessionId") REFERENCES "ScanSession" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "ScanItem_jobPostingId_fkey" FOREIGN KEY ("jobPostingId") REFERENCES "JobPosting" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "MatchEvaluation" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "sessionId" TEXT NOT NULL,
    "jobPostingId" TEXT NOT NULL,
    "resumeVersionId" TEXT NOT NULL,
    "preferenceVersionId" TEXT,
    "matchLevel" TEXT NOT NULL,
    "matchScore" REAL NOT NULL,
    "shouldNotify" BOOLEAN NOT NULL,
    "confidence" TEXT,
    "summary" TEXT NOT NULL,
    "advantagesJson" TEXT NOT NULL,
    "concernsJson" TEXT NOT NULL,
    "careerTransitionJson" TEXT,
    "recommendation" TEXT,
    "model" TEXT,
    "promptVersion" TEXT NOT NULL DEFAULT 'job-matcher-v1',
    "rawResponse" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "MatchEvaluation_sessionId_fkey" FOREIGN KEY ("sessionId") REFERENCES "ScanSession" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "MatchEvaluation_jobPostingId_fkey" FOREIGN KEY ("jobPostingId") REFERENCES "JobPosting" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "MatchEvaluation_resumeVersionId_fkey" FOREIGN KEY ("resumeVersionId") REFERENCES "ResumeVersion" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "MatchFeedback" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "evaluationId" TEXT NOT NULL,
    "satisfied" BOOLEAN NOT NULL,
    "reasonsJson" TEXT NOT NULL DEFAULT '[]',
    "note" TEXT,
    "preferenceStrength" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "MatchFeedback_evaluationId_fkey" FOREIGN KEY ("evaluationId") REFERENCES "MatchEvaluation" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "UserJobPreference" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "userId" TEXT NOT NULL DEFAULT 'default',
    "version" INTEGER NOT NULL,
    "preferencesJson" TEXT NOT NULL,
    "summary" TEXT,
    "sourceFeedbackCount" INTEGER NOT NULL DEFAULT 0,
    "model" TEXT,
    "promptVersion" TEXT NOT NULL DEFAULT 'preference-learner-v1',
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- CreateIndex
CREATE UNIQUE INDEX "ResumeVersion_resumeId_version_key" ON "ResumeVersion"("resumeId", "version");

-- CreateIndex
CREATE UNIQUE INDEX "JobPosting_source_sourceJobId_key" ON "JobPosting"("source", "sourceJobId");

-- CreateIndex
CREATE UNIQUE INDEX "ScanItem_sessionId_jobPostingId_key" ON "ScanItem"("sessionId", "jobPostingId");

-- CreateIndex
CREATE INDEX "MatchEvaluation_jobPostingId_idx" ON "MatchEvaluation"("jobPostingId");

-- CreateIndex
CREATE INDEX "MatchEvaluation_sessionId_idx" ON "MatchEvaluation"("sessionId");

-- CreateIndex
CREATE UNIQUE INDEX "MatchFeedback_evaluationId_key" ON "MatchFeedback"("evaluationId");

-- CreateIndex
CREATE UNIQUE INDEX "UserJobPreference_userId_version_key" ON "UserJobPreference"("userId", "version");
