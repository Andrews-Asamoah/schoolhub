-- Sign-in looks an account up by its lower-case address. An address stored with capital letters (from an
-- import, a seed or manual SQL) can therefore never sign in, even with the right password.

-- 1. Lower-case every address that can be lower-cased without clashing with another account's address.
UPDATE "users" AS u
SET "email" = lower(u."email")
WHERE u."email" <> lower(u."email")
  AND NOT EXISTS (
    SELECT 1 FROM "users" AS other
    WHERE other."id" <> u."id" AND lower(other."email") = lower(u."email")
  );

-- 2. Any left are clashes: two accounts whose addresses differ only by capital letters. Someone has to decide
--    which one to keep, so this says so instead of guessing.
DO $$
DECLARE clashes integer;
BEGIN
  SELECT count(*) INTO clashes FROM "users" WHERE "email" <> lower("email");
  IF clashes > 0 THEN
    RAISE NOTICE '% account(s) still have capital letters in their email because another account already uses the lower-case address. Find them with: SELECT id, email FROM users WHERE email <> lower(email);', clashes;
  END IF;
END $$;

-- 3. Keep it that way for every future write, whatever path it takes.
CREATE OR REPLACE FUNCTION "users_email_lowercase"() RETURNS trigger AS $$
BEGIN
  NEW."email" := lower(NEW."email");
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS "users_email_lowercase" ON "users";
CREATE TRIGGER "users_email_lowercase"
  BEFORE INSERT OR UPDATE OF "email" ON "users"
  FOR EACH ROW EXECUTE FUNCTION "users_email_lowercase"();
