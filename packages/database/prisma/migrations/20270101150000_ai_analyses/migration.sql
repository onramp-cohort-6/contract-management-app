BEGIN;

CREATE TYPE "ai_analysis_kind" AS ENUM ('summary');
CREATE TYPE "ai_analysis_status" AS ENUM ('pending', 'processing', 'completed', 'failed', 'cancelled');

CREATE TABLE "ai_analyses" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "contract_document_id" UUID NOT NULL,
    "kind" "ai_analysis_kind" NOT NULL,
    "status" "ai_analysis_status" NOT NULL DEFAULT 'pending',
    "requested_by" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "available_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "started_at" TIMESTAMPTZ(6),
    "finished_at" TIMESTAMPTZ(6),
    "attempt" INTEGER NOT NULL DEFAULT 0,
    "max_attempts" INTEGER NOT NULL DEFAULT 2,
    "run_deadline_at" TIMESTAMPTZ(6),
    "attempt_deadline_at" TIMESTAMPTZ(6),
    "execution_token" UUID,
    "lease_expires_at" TIMESTAMPTZ(6),
    "provider" VARCHAR(32),
    "model" VARCHAR(150),
    "model_digest" CHAR(64),
    "prompt_version" VARCHAR(50),
    "result" JSONB,
    "error_code" VARCHAR(32),

    CONSTRAINT "ai_analyses_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "ai_analyses_attempt_check" CHECK (
        "max_attempts" > 0 AND "attempt" BETWEEN 0 AND "max_attempts"
        AND ("attempt" = 0) = ("started_at" IS NULL)
        AND ("started_at" IS NULL) = ("run_deadline_at" IS NULL)
        AND "started_at" >= "created_at"
        AND "run_deadline_at" > "started_at"
    ),
    CONSTRAINT "ai_analyses_lease_check" CHECK (
        ("status" = 'processing') = ("execution_token" IS NOT NULL)
        AND ("status" = 'processing') = ("lease_expires_at" IS NOT NULL)
        AND ("status" = 'processing') = ("attempt_deadline_at" IS NOT NULL)
        AND ("status" <> 'processing' OR "attempt" > 0)
        AND "lease_expires_at" <= "attempt_deadline_at"
        AND "attempt_deadline_at" <= "run_deadline_at"
    ),
    CONSTRAINT "ai_analyses_terminal_check" CHECK (
        ("status" IN ('completed', 'failed', 'cancelled')) = ("finished_at" IS NOT NULL)
        AND "finished_at" >= COALESCE("started_at", "created_at")
        AND ("status" IN ('failed', 'cancelled')) = ("error_code" IS NOT NULL)
        AND ("status" <> 'cancelled' OR "error_code" IN ('access_revoked', 'source_changed'))
        AND ("status" <> 'failed' OR "error_code" IN (
            'provider_timeout', 'provider_unavailable', 'invalid_output', 'context_limit',
            'execution_expired', 'deadline_exceeded'
        ))
    ),
    CONSTRAINT "ai_analyses_result_check" CHECK (
        ("status" = 'completed') = ("result" IS NOT NULL)
        AND ("status" = 'completed') = ("provider" IS NOT NULL)
        AND ("status" = 'completed') = ("model" IS NOT NULL)
        AND ("status" = 'completed') = ("prompt_version" IS NOT NULL)
        AND ("status" = 'completed' OR "model_digest" IS NULL)
        AND ("status" <> 'completed' OR ("attempt" > 0 AND jsonb_typeof("result") = 'object'))
        AND "model_digest" ~ '^[0-9a-fA-F]{64}$'
    )
);

CREATE TABLE "ai_analysis_requests" (
    "tenant_id" UUID NOT NULL,
    "requested_by" UUID NOT NULL,
    "request_id" UUID NOT NULL,
    "analysis_id" UUID NOT NULL,
    "request_digest" CHAR(64) NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ai_analysis_requests_pkey" PRIMARY KEY ("tenant_id", "requested_by", "request_id"),
    CONSTRAINT "ai_analysis_requests_digest_check" CHECK ("request_digest" ~ '^[0-9a-f]{64}$')
);

CREATE UNIQUE INDEX "ai_analyses_tenant_id_id_key" ON "ai_analyses" ("tenant_id", "id");
CREATE UNIQUE INDEX "ai_analyses_active_document_kind_key"
    ON "ai_analyses" ("tenant_id", "contract_document_id", "kind")
    WHERE "status" IN ('pending', 'processing');
CREATE INDEX "ai_analyses_document_history_idx" ON "ai_analyses" ("tenant_id", "contract_document_id", "kind", "created_at", "id");
CREATE INDEX "ai_analyses_requested_by_idx" ON "ai_analyses" ("requested_by");
CREATE INDEX "ai_analyses_pending_idx" ON "ai_analyses" ("available_at", "id") WHERE "status" = 'pending';
CREATE INDEX "ai_analyses_expired_lease_idx" ON "ai_analyses" ("lease_expires_at", "id") WHERE "status" = 'processing';
CREATE INDEX "ai_analysis_requests_tenant_id_analysis_id_idx" ON "ai_analysis_requests" ("tenant_id", "analysis_id");
CREATE INDEX "ai_analysis_requests_requested_by_idx" ON "ai_analysis_requests" ("requested_by");

ALTER TABLE "ai_analyses" ADD CONSTRAINT "ai_analyses_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "ai_analyses" ADD CONSTRAINT "ai_analyses_tenant_id_contract_document_id_fkey" FOREIGN KEY ("tenant_id", "contract_document_id") REFERENCES "contract_documents"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "ai_analyses" ADD CONSTRAINT "ai_analyses_requested_by_fkey" FOREIGN KEY ("requested_by") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "ai_analysis_requests" ADD CONSTRAINT "ai_analysis_requests_tenant_id_analysis_id_fkey" FOREIGN KEY ("tenant_id", "analysis_id") REFERENCES "ai_analyses"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "ai_analysis_requests" ADD CONSTRAINT "ai_analysis_requests_requested_by_fkey" FOREIGN KEY ("requested_by") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

COMMIT;
