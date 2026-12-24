BEGIN;

ALTER TABLE "contract_status_history" ADD COLUMN "contract_version" INTEGER;

-- Older events lack revision numbers. Preserve their previous display order,
-- with creation first. New events use the actual committed contract version.
WITH ordered AS (
  SELECT id, row_number() OVER (
    PARTITION BY tenant_id, contract_id
    ORDER BY (previous_status IS NOT NULL), changed_at, id
  ) AS position
  FROM contract_status_history
)
UPDATE contract_status_history AS history
SET contract_version = ordered.position
FROM ordered WHERE history.id = ordered.id;

ALTER TABLE "contract_status_history"
  ALTER COLUMN "contract_version" SET NOT NULL,
  ADD CONSTRAINT "contract_status_history_version_check" CHECK ("contract_version" > 0);
CREATE UNIQUE INDEX "contract_history_tenant_contract_version_key"
  ON "contract_status_history"("tenant_id", "contract_id", "contract_version");

COMMIT;
