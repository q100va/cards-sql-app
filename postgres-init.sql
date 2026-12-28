-- The PostgreSQL entrypoint runs this only for an empty data directory.
\getenv app_user CARDS_DB_USER
\getenv app_password CARDS_DB_PASSWORD
\getenv app_database POSTGRES_DB

SET log_min_error_statement = 'panic';

CREATE ROLE :"app_user" LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE
    NOREPLICATION NOBYPASSRLS PASSWORD :'app_password';
GRANT CONNECT ON DATABASE :"app_database" TO :"app_user";
GRANT USAGE, CREATE ON SCHEMA public TO :"app_user";
