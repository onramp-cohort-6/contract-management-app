ALTER TABLE "templates"
    ADD COLUMN "version" INTEGER NOT NULL DEFAULT 1,
    ADD CONSTRAINT "templates_version_check" CHECK ("version" > 0);
