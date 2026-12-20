BEGIN;

ALTER TABLE "users" ADD COLUMN "email_verified_at" TIMESTAMPTZ(6);

CREATE TABLE "registration_verifications" (
    "email" VARCHAR(320) NOT NULL,
    "digest" CHAR(64) NOT NULL,
    "expires_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "registration_verifications_pkey" PRIMARY KEY ("email")
);

CREATE UNIQUE INDEX "registration_verifications_digest_key"
    ON "registration_verifications"("digest");

COMMIT;
