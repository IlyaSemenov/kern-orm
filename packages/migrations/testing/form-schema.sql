-- Schema that another migrator could have built, whose dump is form-dump.sql.
-- It needs the extension citext.

CREATE COLLATION natural_sort (provider = icu, locale = 'en-u-kn');

CREATE TYPE form_status AS ENUM ('draft', 'published');

CREATE TABLE form (
  id serial PRIMARY KEY,
  name citext NOT NULL,
  title text COLLATE natural_sort,
  status form_status NOT NULL DEFAULT 'draft',
  slug text CHECK (slug ~ '^[a-z\d]+$'),
  help_url text DEFAULT 'https://public.example.com/',
  submission_count integer NOT NULL DEFAULT 0
);

COMMENT ON TABLE form IS 'Forms of public.form';

CREATE INDEX form_published_idx ON form (name) WHERE status = 'published';

CREATE TABLE submission (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  form_id integer NOT NULL REFERENCES form ON DELETE CASCADE
);

CREATE VIEW published_form AS SELECT id, name FROM form WHERE status = 'published';

CREATE FUNCTION count_submission() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  UPDATE form SET submission_count = submission_count + 1 WHERE id = NEW.form_id;


  RETURN NEW;
END $$;

CREATE TRIGGER count_submission AFTER INSERT ON submission
  FOR EACH ROW EXECUTE FUNCTION count_submission();

CREATE FUNCTION count_forms() RETURNS bigint LANGUAGE sql STABLE AS 'SELECT count(*) FROM form';

CREATE FUNCTION count_drafts() RETURNS bigint LANGUAGE sql STABLE
  RETURN (SELECT count(*) FROM form WHERE status = 'draft');
