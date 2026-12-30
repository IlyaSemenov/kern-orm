--
-- PostgreSQL database dump
--

\restrict saJrBHtgvVlYtfxRAxI21kSthof0bvId9Xkg5B9TajzqmWpNnueGQXyhJUNRfht

-- Dumped from database version 19.0 (Homebrew)
-- Dumped by pg_dump version 19.0 (Homebrew)

SET statement_timeout = 0;
SET lock_timeout = 0;
SET idle_in_transaction_session_timeout = 0;
SET transaction_timeout = 0;
SET client_encoding = 'UTF8';
SET standard_conforming_strings = on;
SELECT pg_catalog.set_config('search_path', '', false);
SET check_function_bodies = false;
SET xmloption = content;
SET client_min_messages = warning;
SET row_security = off;

--
-- Name: public; Type: SCHEMA; Schema: -; Owner: -
--

CREATE SCHEMA public;


--
-- Name: SCHEMA public; Type: COMMENT; Schema: -; Owner: -
--

COMMENT ON SCHEMA public IS 'standard public schema';


--
-- Name: natural_sort; Type: COLLATION; Schema: public; Owner: -
--

CREATE COLLATION public.natural_sort (provider = icu, locale = 'en-u-kn');


--
-- Name: form_status; Type: TYPE; Schema: public; Owner: -
--

CREATE TYPE public.form_status AS ENUM (
    'draft',
    'published'
);


SET default_tablespace = '';

SET default_table_access_method = heap;

--
-- Name: form; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.form (
    id integer NOT NULL,
    name public.citext NOT NULL,
    title text COLLATE public.natural_sort,
    status public.form_status DEFAULT 'draft'::public.form_status NOT NULL,
    slug text,
    help_url text DEFAULT 'https://public.example.com/'::text,
    submission_count integer DEFAULT 0 NOT NULL,
    CONSTRAINT form_slug_check CHECK ((slug ~ '^[a-z\d]+$'::text))
);


--
-- Name: TABLE form; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON TABLE public.form IS 'Forms of public.form';


--
-- Name: count_drafts(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.count_drafts() RETURNS bigint
    LANGUAGE sql STABLE
    RETURN (SELECT count(*) AS count FROM public.form WHERE (form.status = 'draft'::public.form_status));


--
-- Name: count_forms(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.count_forms() RETURNS bigint
    LANGUAGE sql STABLE
    AS $$SELECT count(*) FROM form$$;


--
-- Name: count_submission(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.count_submission() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
BEGIN
  UPDATE form SET submission_count = submission_count + 1 WHERE id = NEW.form_id;


  RETURN NEW;
END $$;


--
-- Name: form_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.form_id_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: form_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.form_id_seq OWNED BY public.form.id;


--
-- Name: published_form; Type: VIEW; Schema: public; Owner: -
--

CREATE VIEW public.published_form AS
 SELECT id,
    name
   FROM public.form
  WHERE (status = 'published'::public.form_status);


--
-- Name: submission; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.submission (
    id bigint NOT NULL,
    form_id integer NOT NULL
);


--
-- Name: submission_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

ALTER TABLE public.submission ALTER COLUMN id ADD GENERATED ALWAYS AS IDENTITY (
    SEQUENCE NAME public.submission_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);


--
-- Name: form id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.form ALTER COLUMN id SET DEFAULT nextval('public.form_id_seq'::regclass);


--
-- Name: form form_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.form
    ADD CONSTRAINT form_pkey PRIMARY KEY (id);


--
-- Name: submission submission_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.submission
    ADD CONSTRAINT submission_pkey PRIMARY KEY (id);


--
-- Name: form_published_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX form_published_idx ON public.form USING btree (name) WHERE (status = 'published'::public.form_status);


--
-- Name: submission count_submission; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER count_submission AFTER INSERT ON public.submission FOR EACH ROW EXECUTE FUNCTION public.count_submission();


--
-- Name: submission submission_form_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.submission
    ADD CONSTRAINT submission_form_id_fkey FOREIGN KEY (form_id) REFERENCES public.form(id) ON DELETE CASCADE;


--
-- PostgreSQL database dump complete
--

\unrestrict saJrBHtgvVlYtfxRAxI21kSthof0bvId9Xkg5B9TajzqmWpNnueGQXyhJUNRfht

