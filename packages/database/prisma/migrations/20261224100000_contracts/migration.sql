-- CreateEnum
CREATE TYPE "contract_status" AS ENUM ('draft', 'active', 'expired', 'terminated');

-- CreateTable
CREATE TABLE "contracts" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "title" VARCHAR(250) NOT NULL,
    "counterparty" VARCHAR(250) NOT NULL,
    "status" "contract_status" NOT NULL DEFAULT 'draft',
    "effective_date" DATE,
    "expiry_date" DATE,
    "contract_value" DECIMAL(19,4),
    "currency" CHAR(3),
    "payment_terms" TEXT,
    "renewal_terms" TEXT,
    "notes" TEXT,
    "version" INTEGER NOT NULL DEFAULT 1,
    "created_by" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,
    "deleted_at" TIMESTAMPTZ(6),

    CONSTRAINT "contracts_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "tags" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "name" VARCHAR(80) NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "tags_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "contract_tags" (
    "tenant_id" UUID NOT NULL,
    "contract_id" UUID NOT NULL,
    "tag_id" UUID NOT NULL,

    CONSTRAINT "contract_tags_pkey" PRIMARY KEY ("tenant_id","contract_id","tag_id")
);

-- CreateTable
CREATE TABLE "contract_status_history" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "contract_id" UUID NOT NULL,
    "previous_status" "contract_status",
    "new_status" "contract_status" NOT NULL,
    "changed_by" UUID,
    "changed_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "contract_status_history_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "contracts_tenant_id_status_expiry_date_idx" ON "contracts"("tenant_id", "status", "expiry_date");

-- CreateIndex
CREATE INDEX "contracts_tenant_id_updated_at_idx" ON "contracts"("tenant_id", "updated_at");

-- CreateIndex
CREATE INDEX "contracts_created_by_idx" ON "contracts"("created_by");

-- CreateIndex
CREATE UNIQUE INDEX "contracts_tenant_id_id_key" ON "contracts"("tenant_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "tags_tenant_id_id_key" ON "tags"("tenant_id", "id");

-- CreateIndex
CREATE INDEX "contract_tags_tenant_id_tag_id_contract_id_idx" ON "contract_tags"("tenant_id", "tag_id", "contract_id");

-- CreateIndex
CREATE INDEX "contract_status_history_tenant_id_contract_id_changed_at_idx" ON "contract_status_history"("tenant_id", "contract_id", "changed_at");

-- CreateIndex
CREATE INDEX "contract_status_history_changed_by_idx" ON "contract_status_history"("changed_by");

-- CreateIndex
CREATE UNIQUE INDEX "contract_status_history_tenant_id_id_key" ON "contract_status_history"("tenant_id", "id");

-- AddForeignKey
ALTER TABLE "contracts" ADD CONSTRAINT "contracts_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "contracts" ADD CONSTRAINT "contracts_created_by_fkey" FOREIGN KEY ("created_by") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "tags" ADD CONSTRAINT "tags_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "contract_tags" ADD CONSTRAINT "contract_tags_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "contract_tags" ADD CONSTRAINT "contract_tags_tenant_id_contract_id_fkey" FOREIGN KEY ("tenant_id", "contract_id") REFERENCES "contracts"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "contract_tags" ADD CONSTRAINT "contract_tags_tenant_id_tag_id_fkey" FOREIGN KEY ("tenant_id", "tag_id") REFERENCES "tags"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "contract_status_history" ADD CONSTRAINT "contract_status_history_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "contract_status_history" ADD CONSTRAINT "contract_status_history_tenant_id_contract_id_fkey" FOREIGN KEY ("tenant_id", "contract_id") REFERENCES "contracts"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "contract_status_history" ADD CONSTRAINT "contract_status_history_changed_by_fkey" FOREIGN KEY ("changed_by") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Tag names are unique per tenant regardless of case.
CREATE UNIQUE INDEX "tags_tenant_id_lower_name_key" ON "tags"("tenant_id", lower("name"));

ALTER TABLE "contracts"
    ADD CONSTRAINT "contracts_dates_check" CHECK ("expiry_date" >= "effective_date"),
    ADD CONSTRAINT "contracts_value_check" CHECK (
        "contract_value" IS NULL
        OR ("contract_value" >= 0 AND "currency" IS NOT NULL)
    ),
    ADD CONSTRAINT "contracts_currency_check" CHECK ("currency" ~ '^[A-Z]{3}$'),
    ADD CONSTRAINT "contracts_version_check" CHECK ("version" > 0);
