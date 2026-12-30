-- CreateTable
CREATE TABLE "contract_uploads" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "original_filename" TEXT NOT NULL,
    "created_by" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "contract_uploads_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "contract_uploads_tenant_id_idx" ON "contract_uploads"("tenant_id");

-- CreateIndex
CREATE INDEX "contract_uploads_created_by_idx" ON "contract_uploads"("created_by");

-- CreateIndex
CREATE INDEX "contract_uploads_created_at_idx" ON "contract_uploads"("created_at");

-- AddForeignKey
ALTER TABLE "contract_uploads" ADD CONSTRAINT "contract_uploads_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "contract_uploads" ADD CONSTRAINT "contract_uploads_created_by_fkey" FOREIGN KEY ("created_by") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "contract_documents" ADD CONSTRAINT "contract_documents_pdf_content" CHECK (
  "source_type" <> 'pdf' OR (
    "storage_key" IS NOT NULL AND "original_filename" IS NOT NULL
    AND "content_json" IS NOT NULL AND "content_text" IS NOT NULL
  )
);
