CREATE TABLE "organization_creations" (
    "user_id" UUID NOT NULL,
    "request_id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "name" VARCHAR(200) NOT NULL,
    "description" TEXT,

    CONSTRAINT "organization_creations_pkey" PRIMARY KEY ("user_id", "request_id")
);

CREATE UNIQUE INDEX "organization_creations_organization_id_key" ON "organization_creations"("organization_id");

ALTER TABLE "organization_creations" ADD CONSTRAINT "organization_creations_user_id_fkey"
    FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "organization_creations" ADD CONSTRAINT "organization_creations_organization_id_fkey"
    FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
