-- CreateTable
CREATE TABLE "contract_documents" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "contract_id" UUID NOT NULL,
    "version_number" INTEGER NOT NULL,
    "source_type" "document_source" NOT NULL,
    "storage_key" TEXT,
    "original_filename" TEXT,
    "content_text" TEXT,
    "content_json" JSONB,
    "processing_status" "processing_status" NOT NULL DEFAULT 'pending',
    "error_message" TEXT,
    "created_by" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "contract_documents_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "contract_documents_created_by_idx" ON "contract_documents"("created_by");

-- CreateIndex
CREATE UNIQUE INDEX "contract_documents_tenant_id_id_key" ON "contract_documents"("tenant_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "contract_documents_tenant_id_contract_id_version_number_key" ON "contract_documents"("tenant_id", "contract_id", "version_number");

-- AddForeignKey
ALTER TABLE "contract_documents" ADD CONSTRAINT "contract_documents_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "contract_documents" ADD CONSTRAINT "contract_documents_tenant_id_contract_id_fkey" FOREIGN KEY ("tenant_id", "contract_id") REFERENCES "contracts"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "contract_documents" ADD CONSTRAINT "contract_documents_created_by_fkey" FOREIGN KEY ("created_by") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "contract_documents" ADD CONSTRAINT "contract_documents_positive_version" CHECK ("version_number" > 0);
ALTER TABLE "contract_documents" ADD CONSTRAINT "contract_documents_rich_text_content" CHECK (
  "source_type" <> 'rich_text' OR (
    "content_json" IS NOT NULL AND jsonb_typeof("content_json") = 'object'
    AND "content_text" IS NOT NULL AND length("content_text") > 0
    AND "storage_key" IS NULL AND "original_filename" IS NULL
  )
);
