-- Dhappa: the only functions a phone can call. Each one checks who is calling
-- and returns only what that player's role is allowed to see.

create or replace function game.uid()
returns uuid language plpgsql stable set search_path = '' as $$
declare v uuid := auth.uid();
begin
  if v is null then raise exception 'NOT_SIGNED_IN'; end if;
  return v;
end $$;

create or replace function game.me(p_game uuid)
returns game.players language plpgsql stable set search_path = '' as $$
declare p game.players;
begin
  select * into p from game.players where game_id = p_game and user_id = game.uid() and state <> 'left';
  if not found then raise exception 'NOT_IN_GAME'; end if;
  return p;
end $$;

create or replace function game.clean_name(p text)
returns text language plpgsql immutable set search_path = '' as $$
declare v text := left(btrim(regexp_replace(regexp_replace(coalesce(p, ''), '[[:cntrl:]]', '', 'g'), '\s+', ' ', 'g')), 20);
begin
  if v = '' then raise exception 'BAD_NAME'; end if;
  return v;
end $$;

create or replace function game.new_code()
returns text language plpgsql volatile set search_path = '' as $$
declare
  abc constant text := 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';  -- no I, L, O, 0, 1
  v text;
begin
  loop
    select string_agg(substr(abc, 1 + floor(random() * length(abc))::int, 1), '') into v from generate_series(1, 6);
    exit when not exists (select 1 from game.games where code = v);
  end loop;
  return v;
end $$;

-- A person plays one game at a time.
create or replace function game.leave_others(p_user uuid, p_keep uuid default null)
returns void language plpgsql set search_path = '' as $$
declare r record;
begin
  for r in select p.id from game.players p join game.games g on g.id = p.game_id
            where p.user_id = p_user and p.state <> 'left' and g.status <> 'ended'
              and g.id is distinct from p_keep
  loop
    perform game.remove_player(r.id);
  end loop;
end $$;

-- What one player may see right now.
create or replace function game.view(p_game uuid, p_me uuid)
returns jsonb language plpgsql set search_path = '' as $$
declare g game.games; me game.players;
begin
  select * into g from game.games where id = p_game;
  select * into me from game.players where id = p_me;
  return jsonb_build_object(
    'server_now', game.ms(clock_timestamp()),
    'game', jsonb_build_object(
      'id', g.id, 'code', g.code, 'status', g.status, 'zone', g.zone,
      'round_s', g.round_s, 'head_start_s', g.head_start_s, 'ping_s', g.ping_s,
      'hunter_count', g.hunter_count, 'tag_rule', g.tag_rule, 'fuzz_m', g.fuzz_m,
      'started_at', game.ms(g.started_at), 'hunt_starts_at', game.ms(g.hunt_starts_at),
      'ends_at', game.ms(g.ends_at), 'next_ping_at', game.ms(g.next_ping_at),
      'ended_at', game.ms(g.ended_at), 'winner', g.winner, 'end_reason', g.end_reason),
    'me', jsonb_build_object(
      'id', me.id, 'role', me.role, 'start_role', me.start_role, 'state', me.state,
      'is_host', me.is_host, 'wants_hunt', me.wants_hunt,
      'rules_accepted', me.rules_accepted_at is not null,
      'outside_since', game.ms(me.outside_since), 'sos', me.sos_at is not null),
    'players', (
      select coalesce(jsonb_agg(jsonb_build_object(
               'id', p.id, 'name', p.name, 'role', p.role, 'start_role', p.start_role, 'state', p.state,
               'is_host', p.is_host, 'wants_hunt', p.wants_hunt,
               'ready', p.rules_accepted_at is not null and p.gps_ok and p.last_seen_at >= now() - interval '20 seconds',
               'online', p.last_seen_at >= now() - interval '20 seconds',
               'sos', p.sos_at is not null,
               'caught_at', game.ms(p.caught_at),
               'tags', (select count(*) from game.tag_claims c where c.hunter_id = p.id and c.status = 'confirmed')
             ) order by p.joined_at, p.id), '[]'::jsonb)
        from game.players p where p.game_id = g.id),
    -- Exact positions: active hunters, plus anyone asking for help. Never a hider.
    'positions', (
      select coalesce(jsonb_agg(jsonb_build_object(
               'id', p.id, 'lat', po.lat, 'lng', po.lng, 'acc', po.acc, 'at', game.ms(po.updated_at))), '[]'::jsonb)
        from game.players p join game.positions po on po.player_id = p.id
       where p.game_id = g.id and p.id <> me.id and p.state <> 'left'
         and (p.sos_at is not null or (g.status = 'running' and p.role = 'hunter' and p.state = 'active'))),
    -- Blurred circles: hunters and spectators see every hider's; a hider sees only their own.
    'pings', (
      select coalesce(jsonb_agg(jsonb_build_object(
               'id', pi.player_id, 'lat', pi.lat, 'lng', pi.lng, 'r', pi.radius_m,
               'taken_at', game.ms(pi.taken_at), 'fix_at', game.ms(pi.fix_at))), '[]'::jsonb)
        from game.pings pi
       where pi.game_id = g.id and g.status = 'running'
         and (me.role in ('hunter', 'spectator') or pi.player_id = me.id)),
    'incoming_tag', (
      select jsonb_build_object('claim_id', c.id, 'hunter_id', c.hunter_id, 'created_at', game.ms(c.created_at))
        from game.tag_claims c where c.hider_id = me.id and c.status = 'pending' limit 1),
    'outgoing_tag', (
      select jsonb_build_object('claim_id', c.id, 'hider_id', c.hider_id, 'status', c.status,
               'created_at', game.ms(c.created_at), 'resolved_at', game.ms(c.resolved_at))
        from game.tag_claims c
       where c.hunter_id = me.id and (c.status = 'pending' or c.resolved_at >= now() - interval '15 seconds')
       order by c.created_at desc limit 1),
    'events', (
      select coalesce(jsonb_agg(jsonb_build_object(
               'id', e.id, 'at', game.ms(e.at), 'kind', e.kind, 'player_id', e.player_id, 'other_id', e.other_id)
             order by e.id), '[]'::jsonb)
        from (select * from game.events where game_id = g.id order by id desc limit 12) e)
  );
end $$;

revoke execute on all functions in schema game from public, anon, authenticated;

------------------------------------------------------------------------------
-- Public API
------------------------------------------------------------------------------

create or replace function public.create_game(p_name text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_uid uuid := game.uid(); v_name text := game.clean_name(p_name); v_game uuid; v_code text;
begin
  if (select count(*) from game.players where user_id = v_uid and is_host and joined_at > now() - interval '1 hour') >= 10 then
    raise exception 'SLOW_DOWN';
  end if;
  perform game.leave_others(v_uid);
  v_code := game.new_code();
  insert into game.games (code) values (v_code) returning id into v_game;
  insert into game.players (game_id, user_id, name, is_host) values (v_game, v_uid, v_name, true);
  return jsonb_build_object('game_id', v_game, 'code', v_code);
end $$;

-- Errors are returned, not raised, so that failed guesses are still counted.
create or replace function public.join_game(p_code text, p_name text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := game.uid(); v_name text := game.clean_name(p_name);
  v_code text := upper(regexp_replace(coalesce(p_code, ''), '[^A-Za-z0-9]', '', 'g'));
  g game.games; p game.players;
begin
  if (select count(*) from game.join_failures where user_id = v_uid and at > now() - interval '10 minutes') >= 10 then
    return jsonb_build_object('error', 'SLOW_DOWN');
  end if;
  select * into g from game.games where code = v_code for no key update;
  if not found then
    insert into game.join_failures (user_id) values (v_uid);
    return jsonb_build_object('error', 'GAME_NOT_FOUND');
  end if;
  select * into p from game.players where game_id = g.id and user_id = v_uid;
  if found then
    if p.state = 'left' then return jsonb_build_object('error', 'YOU_LEFT'); end if;
    return jsonb_build_object('game_id', g.id);
  end if;
  if g.status <> 'lobby' then return jsonb_build_object('error', 'ALREADY_STARTED'); end if;
  if (select count(*) from game.players where game_id = g.id) >= 24 then
    return jsonb_build_object('error', 'GAME_FULL');
  end if;
  perform game.leave_others(v_uid, g.id);
  insert into game.players (game_id, user_id, name) values (g.id, v_uid, v_name);
  return jsonb_build_object('game_id', g.id);
end $$;

create or replace function public.update_settings(p_game uuid, p_settings jsonb)
returns void language plpgsql security definer set search_path = '' as $$
declare me game.players := game.me(p_game); s jsonb := coalesce(p_settings, '{}'::jsonb);
begin
  if not me.is_host then raise exception 'HOST_ONLY'; end if;
  if s ? 'zone' and not game.valid_zone(s->'zone') then raise exception 'BAD_ZONE'; end if;
  update game.games set
    zone         = case when s ? 'zone' then s->'zone' else zone end,
    round_s      = coalesce((s->>'round_s')::int, round_s),
    head_start_s = coalesce((s->>'head_start_s')::int, head_start_s),
    ping_s       = coalesce((s->>'ping_s')::int, ping_s),
    hunter_count = case when s ? 'hunter_count' then (s->>'hunter_count')::int else hunter_count end,
    tag_rule     = coalesce(s->>'tag_rule', tag_rule),
    fuzz_m       = coalesce((s->>'fuzz_m')::int, fuzz_m)
  where id = p_game and status = 'lobby';
  if not found then raise exception 'ALREADY_STARTED'; end if;
exception
  when check_violation or invalid_text_representation or numeric_value_out_of_range then
    raise exception 'BAD_SETTINGS';
end $$;

create or replace function public.set_ready(
  p_game uuid, p_rules_accepted boolean default null, p_wants_hunt boolean default null, p_gps_ok boolean default null)
returns void language plpgsql security definer set search_path = '' as $$
declare me game.players := game.me(p_game);
begin
  update game.players set
    rules_accepted_at = case when p_rules_accepted then coalesce(rules_accepted_at, now()) else rules_accepted_at end,
    wants_hunt = coalesce(p_wants_hunt, wants_hunt),
    gps_ok = coalesce(p_gps_ok, gps_ok),
    last_seen_at = now()
  where id = me.id;
end $$;

create or replace function public.start_game(p_game uuid, p_skip_unready boolean default false)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  me game.players := game.me(p_game); g game.games;
  v_ready int; v_unready int; v_hunters int;
begin
  if not me.is_host then raise exception 'HOST_ONLY'; end if;
  select * into g from game.games where id = p_game for no key update;
  if g.status <> 'lobby' then return jsonb_build_object('ok', true); end if;
  if g.zone is null then return jsonb_build_object('error', 'NO_ZONE'); end if;
  update game.players set last_seen_at = now() where id = me.id;

  select count(*) filter (where ok), count(*) filter (where not ok) into v_ready, v_unready
    from (select rules_accepted_at is not null and gps_ok and last_seen_at >= now() - interval '20 seconds' as ok, id
            from game.players where game_id = p_game) s;
  if not exists (select 1 from game.players where id = me.id and rules_accepted_at is not null and gps_ok) then
    return jsonb_build_object('error', 'HOST_NOT_READY');
  end if;
  if v_ready < 2 then return jsonb_build_object('error', 'NEED_TWO'); end if;
  if v_unready > 0 and not p_skip_unready then
    return jsonb_build_object('error', 'NOT_ALL_READY', 'count', v_unready);
  end if;

  delete from game.players
   where game_id = p_game and not (rules_accepted_at is not null and gps_ok and last_seen_at >= now() - interval '20 seconds');
  v_hunters := least(v_ready - 1, coalesce(g.hunter_count, greatest(1, round(v_ready / 5.0)::int)));

  update game.players set role = 'hider', start_role = 'hider', state = 'active' where game_id = p_game;
  update game.players set role = 'hunter', start_role = 'hunter'
   where id in (select id from game.players where game_id = p_game order by wants_hunt desc, random() limit v_hunters);

  update game.games set
    status = 'running',
    started_at = now(),
    hunt_starts_at = now() + make_interval(secs => head_start_s),
    ends_at = now() + make_interval(secs => head_start_s + round_s),
    next_ping_at = now() + make_interval(secs => head_start_s)
  where id = p_game;
  perform game.add_event(p_game, 'start');
  return jsonb_build_object('ok', true);
end $$;

-- Called every few seconds by every phone: send my position, get back what I may see.
create or replace function public.sync(
  p_game uuid, p_lat float8 default null, p_lng float8 default null, p_acc float8 default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := game.uid(); me game.players; g game.games;
  v_fix boolean; v_playing boolean; v_outside timestamptz;
begin
  select * into me from game.players where game_id = p_game and user_id = v_uid and state <> 'left';
  if not found then return jsonb_build_object('error', 'NOT_IN_GAME'); end if;
  select * into g from game.games where id = p_game;

  -- A fix worse than 150 m is not usable.
  v_fix := coalesce(p_lat between -90 and 90 and p_lng between -180 and 180 and coalesce(p_acc, 0) <= 150, false);
  v_playing := g.status = 'running' and me.state = 'active' and me.role in ('hunter', 'hider');
  v_outside := me.outside_since;

  -- Location is stored only while playing, or while asking for help.
  if v_fix and (v_playing or me.sos_at is not null) then
    insert into game.positions (player_id, lat, lng, acc, updated_at) values (me.id, p_lat, p_lng, p_acc, now())
    on conflict (player_id) do update
      set lat = excluded.lat, lng = excluded.lng, acc = excluded.acc, updated_at = excluded.updated_at;
  end if;

  if v_fix and v_playing then
    if not exists (select 1 from game.tracks where player_id = me.id and at > now() - interval '9 seconds') then
      insert into game.tracks (game_id, player_id, lat, lng) values (p_game, me.id, p_lat, p_lng);
    end if;
    -- Ignore wobble smaller than the GPS accuracy (between 10 and 50 m).
    if game.outside_m(g.zone, p_lat, p_lng) > least(50, greatest(10, coalesce(p_acc, 10))) then
      v_outside := coalesce(v_outside, now());
    else
      v_outside := null;
    end if;
  end if;

  update game.players set last_seen_at = now(), outside_since = v_outside where id = me.id;
  perform game.tick(p_game);
  return game.view(p_game, me.id);
end $$;

create or replace function public.claim_tag(p_game uuid, p_hider uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare me game.players; g game.games; v_dist float8;
begin
  me := game.me(p_game);
  select * into g from game.games where id = p_game for no key update;
  perform game.tick(p_game);
  select * into g from game.games where id = p_game;
  me := game.me(p_game);

  if g.status <> 'running' or now() < g.hunt_starts_at or now() >= g.ends_at then
    return jsonb_build_object('error', 'NOT_HUNTING');
  end if;
  if me.role <> 'hunter' or me.state <> 'active' then return jsonb_build_object('error', 'NOT_A_HUNTER'); end if;
  if me.outside_since is not null then return jsonb_build_object('error', 'YOU_ARE_OUTSIDE'); end if;
  if not exists (select 1 from game.players where id = p_hider and game_id = p_game and role = 'hider' and state = 'active') then
    return jsonb_build_object('error', 'BAD_HIDER');
  end if;
  if exists (select 1 from game.tag_claims where status = 'pending' and (hunter_id = me.id or hider_id = p_hider)) then
    return jsonb_build_object('error', 'TAG_PENDING');
  end if;
  if exists (select 1 from game.tag_claims where hunter_id = me.id and hider_id = p_hider
              and status = 'rejected' and resolved_at > now() - interval '30 seconds') then
    return jsonb_build_object('error', 'TOO_SOON');
  end if;

  select game.distance_m(a.lat, a.lng, b.lat, b.lng) into v_dist
    from game.positions a, game.positions b where a.player_id = me.id and b.player_id = p_hider;
  insert into game.tag_claims (game_id, hunter_id, hider_id, distance_m) values (p_game, me.id, p_hider, v_dist);
  -- The distance is deliberately not returned: it would reveal where the hider is.
  return jsonb_build_object('ok', true);
end $$;

create or replace function public.answer_tag(p_claim uuid, p_yes boolean)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare c game.tag_claims; me game.players;
begin
  select * into c from game.tag_claims where id = p_claim;
  if not found then return jsonb_build_object('error', 'ALREADY_SETTLED'); end if;
  me := game.me(c.game_id);
  if c.hider_id <> me.id then raise exception 'NOT_YOURS'; end if;
  perform 1 from game.games where id = c.game_id for no key update;
  select * into c from game.tag_claims where id = p_claim and status = 'pending';
  if not found then return jsonb_build_object('error', 'ALREADY_SETTLED'); end if;
  if p_yes then
    perform game.catch_hider(c.id);
    perform game.check_win(c.game_id);
  else
    update game.tag_claims set status = 'rejected', resolved_at = now() where id = c.id;
    perform game.add_event(c.game_id, 'tag_rejected', c.hider_id, c.hunter_id);
  end if;
  return jsonb_build_object('ok', true);
end $$;

-- "Alert the group": shares my exact position with everyone in this game until I clear it.
create or replace function public.set_sos(
  p_game uuid, p_on boolean, p_lat float8 default null, p_lng float8 default null, p_acc float8 default null)
returns void language plpgsql security definer set search_path = '' as $$
declare me game.players := game.me(p_game); g game.games;
begin
  select * into g from game.games where id = p_game for no key update;
  if p_on then
    if me.sos_at is null then perform game.add_event(p_game, 'sos', me.id); end if;
    update game.players set sos_at = coalesce(sos_at, now()), last_seen_at = now() where id = me.id;
    if p_lat between -90 and 90 and p_lng between -180 and 180 then
      insert into game.positions (player_id, lat, lng, acc, updated_at) values (me.id, p_lat, p_lng, p_acc, now())
      on conflict (player_id) do update
        set lat = excluded.lat, lng = excluded.lng, acc = excluded.acc, updated_at = excluded.updated_at;
    end if;
  elsif me.sos_at is not null then
    update game.players set sos_at = null where id = me.id;
    perform game.add_event(p_game, 'sos_clear', me.id);
    if not (g.status = 'running' and me.state = 'active' and me.role in ('hunter', 'hider')) then
      delete from game.positions where player_id = me.id;
    end if;
  end if;
end $$;

-- "End game for me": stop sharing and erase my location from this game.
create or replace function public.leave_game(p_game uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare v_uid uuid := game.uid(); v_player uuid;
begin
  select id into v_player from game.players where game_id = p_game and user_id = v_uid and state <> 'left';
  if v_player is not null then perform game.remove_player(v_player); end if;
end $$;

create or replace function public.end_game(p_game uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare me game.players := game.me(p_game); g game.games;
begin
  if not me.is_host then raise exception 'HOST_ONLY'; end if;
  select * into g from game.games where id = p_game for no key update;
  if g.status = 'lobby' then
    delete from game.games where id = p_game;
  elsif g.status = 'running' then
    perform game.finish(p_game, null, 'host_ended');
  end if;
end $$;

create or replace function public.get_replay(p_game uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare me game.players := game.me(p_game); g game.games; v_open boolean;
begin
  select * into g from game.games where id = p_game;
  if g.status <> 'ended' then raise exception 'NOT_ENDED'; end if;
  v_open := g.ended_at > now() - interval '1 hour';
  return jsonb_build_object(
    'started_at', game.ms(g.started_at),
    'ended_at', game.ms(g.ended_at),
    'expires_at', game.ms(g.ended_at + interval '1 hour'),
    'zone', g.zone,
    'tracks', (
      select coalesce(jsonb_object_agg(s.player_id, s.points), '{}'::jsonb) from (
        select t.player_id,
               jsonb_agg(jsonb_build_array(round(extract(epoch from (t.at - g.started_at))), t.lat, t.lng) order by t.at) as points
          from game.tracks t where t.game_id = g.id and v_open group by t.player_id) s),
    'events', (
      select coalesce(jsonb_agg(jsonb_build_object(
               'id', e.id, 'at', game.ms(e.at), 'kind', e.kind, 'player_id', e.player_id, 'other_id', e.other_id)
             order by e.id), '[]'::jsonb)
        from game.events e where e.game_id = g.id));
end $$;

-- Lets the app reopen where it was after a refresh or a crash.
create or replace function public.current_game()
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_uid uuid := game.uid(); v_game uuid;
begin
  select g.id into v_game
    from game.players p join game.games g on g.id = p.game_id
   where p.user_id = v_uid and p.state <> 'left'
     and (g.status <> 'ended' or g.ended_at > now() - interval '1 hour')
   order by p.joined_at desc limit 1;
  return jsonb_build_object('game_id', v_game);
end $$;

create or replace function public.delete_my_data()
returns void language plpgsql security definer set search_path = '' as $$
declare v_uid uuid := game.uid(); r record;
begin
  for r in select id from game.players where user_id = v_uid loop
    perform game.remove_player(r.id);
  end loop;
  update game.players set name = 'Deleted player' where user_id = v_uid;
  delete from game.join_failures where user_id = v_uid;
  delete from auth.users where id = v_uid;
end $$;

-- Signed-in players only (anonymous sign-in counts as signed in).
do $$
declare f text;
begin
  foreach f in array array[
    'public.create_game(text)',
    'public.join_game(text,text)',
    'public.update_settings(uuid,jsonb)',
    'public.set_ready(uuid,boolean,boolean,boolean)',
    'public.start_game(uuid,boolean)',
    'public.sync(uuid,float8,float8,float8)',
    'public.claim_tag(uuid,uuid)',
    'public.answer_tag(uuid,boolean)',
    'public.set_sos(uuid,boolean,float8,float8,float8)',
    'public.leave_game(uuid)',
    'public.end_game(uuid)',
    'public.get_replay(uuid)',
    'public.current_game()',
    'public.delete_my_data()'
  ] loop
    execute format('revoke execute on function %s from public, anon', f);
    execute format('grant execute on function %s to authenticated', f);
  end loop;
end $$;
