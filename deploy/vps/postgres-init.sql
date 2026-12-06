-- Runs once, when the hellopie-pgdata volume is first created. The backend's 001_init.sql also creates it; this makes
-- sure the engine (Mastra PgVector) finds the type even if it starts its schema before the backend's migrations.
create extension if not exists vector;
