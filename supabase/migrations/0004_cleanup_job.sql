-- Runs the location-data cleanup every 5 minutes. Needs pg_cron (available on Supabase).
create extension if not exists pg_cron;
select cron.schedule('dhappa-purge', '*/5 * * * *', 'select game.purge()');
