-- CreateTable
CREATE TABLE "template_version_pages" (
    "tenant_id" UUID NOT NULL,
    "template_version_id" UUID NOT NULL,
    "page_number" INTEGER NOT NULL,
    "content_text" TEXT NOT NULL,

    CONSTRAINT "template_version_pages_pkey" PRIMARY KEY ("tenant_id", "template_version_id", "page_number"),
    CONSTRAINT "template_version_pages_page_number_check" CHECK ("page_number" > 0)
);

-- AddForeignKey
ALTER TABLE "template_version_pages" ADD CONSTRAINT "template_version_pages_tenant_id_template_version_id_fkey" FOREIGN KEY ("tenant_id", "template_version_id") REFERENCES "template_versions"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;
