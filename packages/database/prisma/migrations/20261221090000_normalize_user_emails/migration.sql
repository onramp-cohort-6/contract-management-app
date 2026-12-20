BEGIN;

-- Prevent new writes between detecting collisions and enforcing normalization.
LOCK TABLE "users" IN SHARE ROW EXCLUSIVE MODE;

DO $$
DECLARE
    trim_chars CONSTANT text := U&'\0009\000A\000B\000C\000D\0020\00A0\1680\2000\2001\2002\2003\2004\2005\2006\2007\2008\2009\200A\2028\2029\202F\205F\3000\FEFF';
BEGIN
    IF EXISTS (
        SELECT 1
        FROM "users"
        GROUP BY lower(btrim("email", trim_chars) COLLATE "C")
        HAVING count(*) > 1
    ) THEN
        RAISE EXCEPTION 'User emails collide after trimming and case normalization. Resolve the conflicting accounts before retrying this migration.';
    END IF;

    UPDATE "users"
    SET "email" = lower(btrim("email", trim_chars) COLLATE "C")
    WHERE "email" COLLATE "C" <> lower(btrim("email", trim_chars) COLLATE "C");
END $$;

-- The existing unique index now enforces case-insensitive uniqueness because
-- every stored address must be in canonical form.
ALTER TABLE "users" ADD CONSTRAINT "users_email_normalized_check" CHECK (
    "email" COLLATE "C" = lower(btrim(
        "email",
        U&'\0009\000A\000B\000C\000D\0020\00A0\1680\2000\2001\2002\2003\2004\2005\2006\2007\2008\2009\200A\2028\2029\202F\205F\3000\FEFF'
    ) COLLATE "C")
);

COMMIT;
