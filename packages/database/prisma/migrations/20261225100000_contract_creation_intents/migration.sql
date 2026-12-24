ALTER TABLE "contracts"
  ADD COLUMN "creation_request_id" UUID,
  ADD COLUMN "creation_digest" CHAR(64),
  ADD CONSTRAINT "contracts_creation_intent_check" CHECK (
    ("creation_request_id" IS NULL) = ("creation_digest" IS NULL)
  );

CREATE UNIQUE INDEX "contracts_creation_intent_key"
  ON "contracts" ("tenant_id", "created_by", "creation_request_id");
