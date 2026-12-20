-- Dhappa: Scope mode, a team game where players shoot each other's lights through the phone camera.
-- Manhunt behaves exactly as before. The new columns and functions are only used when games.mode = 'scope'.

alter table game.games
  add column mode      text not null default 'manhunt' check (mode in ('manhunt','scope')),
  add column respawn_s int  not null default 20 check (respawn_s between 5 and 120),
  add column team_a    text not null default 'red'   check (team_a in ('red','green','blue')),
  add column team_b    text not null default 'green' check (team_b in ('red','green','blue')),
  add constraint games_teams_differ check (team_a <> team_b);

alter table game.games drop constraint games_winner_check;
alter table game.games add constraint games_winner_check
  check (winner in ('hunters','hiders','red','green','blue','tie'));

alter table game.players drop constraint players_role_check;
alter table game.players add constraint players_role_check check (role in ('hunter','hider','spectator','fighter'));
alter table game.players drop constraint players_start_role_check;
alter table game.players add constraint players_start_role_check check (start_role in ('hunter','hider','fighter'));
alter table game.players
  add column team         text check (team in ('red','green','blue')),
  add column out_until    timestamptz,   -- a player who was hit sits out until then
  add column last_fire_at timestamptz;

-- Teams alternate in join order. Used when the host switches to Scope or changes the colours.
create or replace function game.assign_teams(p_game uuid)
returns void language plpgsql set search_path = '' as $$
declare g game.games;
begin
  select * into g from game.games where id = p_game;
  if g.mode = 'scope' then
    update game.players p set team = case when s.n % 2 = 1 then g.team_a else g.team_b end
      from (select id, row_number() over (order by joined_at, id) as n
              from game.players where game_id = p_game and state <> 'left') s
     where p.id = s.id;
  else
    update game.players set team = null where game_id = p_game;
  end if;
end $$;

-- Confirmed hits made by one team.
create or replace function game.team_score(p_game uuid, p_team text)
returns int language sql stable set search_path = '' as $$
  select count(*)::int from game.tag_claims c join game.players p on p.id = c.hunter_id
   where c.game_id = p_game and c.status = 'confirmed' and p.team = p_team;
$$;


create or replace function game.check_win(p_game uuid)
returns void language plpgsql set search_path = '' as $$
declare g game.games;
begin
  select * into g from game.games where id = p_game;
  if g.mode = 'scope' then
    -- A team that has left the game loses.
    if not exists (select 1 from game.players where game_id = p_game and team = g.team_a and state in ('active','tagged')) then
      perform game.finish(p_game, g.team_b, 'team_empty');
    elsif not exists (select 1 from game.players where game_id = p_game and team = g.team_b and state in ('active','tagged')) then
      perform game.finish(p_game, g.team_a, 'team_empty');
    end if;
    return;
  end if;
  if not exists (select 1 from game.players where game_id = p_game and role = 'hider' and state = 'active') then
    perform game.finish(p_game, 'hunters', 'all_caught');
  elsif not exists (select 1 from game.players where game_id = p_game and role = 'hunter' and state = 'active') then
    perform game.finish(p_game, 'hiders', 'no_hunters');
  end if;
end $$;

create or replace function game.settle_claim(p_claim uuid)
returns void language plpgsql set search_path = '' as $$
declare c game.tag_claims; v_max int;
begin
  select * into c from game.tag_claims where id = p_claim and status = 'pending';
  if not found then return; end if;
  select case when mode = 'scope' then 50 else 40 end into v_max from game.games where id = c.game_id;
  if c.distance_m is not null and c.distance_m <= v_max then
    perform game.catch_hider(c.id);
  else
    update game.tag_claims set status = 'expired', resolved_at = now() where id = c.id;
  end if;
end $$;

create or replace function game.catch_hider(p_claim uuid)
returns void language plpgsql set search_path = '' as $$
declare c game.tag_claims; v_rule text; v_mode text; v_resp int;
begin
  select * into c from game.tag_claims where id = p_claim and status = 'pending';
  if not found then return; end if;
  select tag_rule, mode, respawn_s into v_rule, v_mode, v_resp from game.games where id = c.game_id;
  update game.tag_claims set status = 'confirmed', resolved_at = now() where id = c.id;
  if v_mode = 'scope' then
    -- Hit: sit out for a while, then come back. The player stays on their team's map.
    update game.players set state = 'tagged', out_until = now() + make_interval(secs => v_resp)
     where id = c.hider_id and state = 'active';
    perform game.add_event(c.game_id, 'hit', c.hider_id, c.hunter_id);
    return;
  end if;
  if v_rule = 'join_hunters' then
    update game.players set role = 'hunter', caught_at = now()
     where id = c.hider_id and role = 'hider' and state = 'active';
  else
    update game.players set role = 'spectator', state = 'tagged', caught_at = now(), outside_since = null
     where id = c.hider_id and role = 'hider' and state = 'active';
    if found then
      delete from game.positions po using game.players p
       where po.player_id = c.hider_id and p.id = po.player_id and p.sos_at is null;
    end if;
  end if;
  delete from game.pings where player_id = c.hider_id;
  perform game.add_event(c.game_id, 'tag', c.hider_id, c.hunter_id);
end $$;

create or replace function game.tick(p_game uuid)
returns void language plpgsql set search_path = '' as $$
declare g game.games; r record; v_a int; v_b int;
begin
  select * into g from game.games where id = p_game and status = 'running' for no key update skip locked;
  if not found then return; end if;

  if g.mode = 'scope' then
    -- An unanswered hit counts after 8 s if the two phones were in range.
    for r in select id from game.tag_claims
              where game_id = p_game and status = 'pending' and created_at <= now() - interval '8 seconds'
    loop
      perform game.settle_claim(r.id);
    end loop;
    -- Players who were hit come back.
    for r in select id from game.players
              where game_id = p_game and state = 'tagged' and out_until <= now()
    loop
      update game.players set state = 'active', out_until = null where id = r.id;
      perform game.add_event(p_game, 'respawn', r.id);
    end loop;
    perform game.check_win(p_game);
    select * into g from game.games where id = p_game;
    if g.status <> 'running' then return; end if;
    if now() >= g.ends_at then
      for r in select id from game.tag_claims where game_id = p_game and status = 'pending' loop
        perform game.settle_claim(r.id);
      end loop;
      v_a := game.team_score(p_game, g.team_a);
      v_b := game.team_score(p_game, g.team_b);
      perform game.finish(p_game, case when v_a > v_b then g.team_a when v_b > v_a then g.team_b else 'tie' end, 'time_up');
    end if;
    return;
  end if;

  for r in select id from game.tag_claims
            where game_id = p_game and status = 'pending' and created_at <= now() - interval '120 seconds'
  loop
    perform game.settle_claim(r.id);
  end loop;

  -- Hiders who stayed outside for 60 s, judged only on a fresh fix.
  for r in
    select p.id from game.players p join game.positions po on po.player_id = p.id
     where p.game_id = p_game and p.role = 'hider' and p.state = 'active'
       and p.outside_since <= now() - interval '60 seconds'
       and po.updated_at >= now() - interval '20 seconds'
  loop
    update game.players set role = 'spectator', state = 'out', caught_at = now(), outside_since = null where id = r.id;
    update game.tag_claims set status = 'expired', resolved_at = now() where hider_id = r.id and status = 'pending';
    delete from game.pings where player_id = r.id;
    delete from game.positions po using game.players p
     where po.player_id = r.id and p.id = po.player_id and p.sos_at is null;
    perform game.add_event(p_game, 'out_zone', r.id);
  end loop;

  perform game.check_win(p_game);
  select * into g from game.games where id = p_game;
  if g.status <> 'running' then return; end if;

  if now() >= g.ends_at then
    -- Give last-second tags 30 s to be answered.
    if now() < g.ends_at + interval '30 seconds'
       and exists (select 1 from game.tag_claims where game_id = p_game and status = 'pending') then
      return;
    end if;
    for r in select id from game.tag_claims where game_id = p_game and status = 'pending' loop
      perform game.settle_claim(r.id);
    end loop;
    perform game.check_win(p_game);
    perform game.finish(p_game, 'hiders', 'time_up');  -- no-op if hunters just won
  elsif g.next_ping_at is not null and now() >= g.next_ping_at then
    perform game.send_pings(p_game);
    -- Schedule from the planned time so pings do not drift; skip any that were missed.
    update game.games
       set next_ping_at = next_ping_at + make_interval(secs =>
             ping_s * (floor(extract(epoch from (now() - next_ping_at)) / ping_s) + 1))
     where id = p_game;
  end if;
end $$;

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
      'ended_at', game.ms(g.ended_at), 'winner', g.winner, 'end_reason', g.end_reason,
      'mode', g.mode, 'respawn_s', g.respawn_s, 'team_a', g.team_a, 'team_b', g.team_b,
      'score_a', game.team_score(g.id, g.team_a), 'score_b', game.team_score(g.id, g.team_b)),
    'me', jsonb_build_object(
      'id', me.id, 'role', me.role, 'start_role', me.start_role, 'state', me.state,
      'is_host', me.is_host, 'wants_hunt', me.wants_hunt,
      'rules_accepted', me.rules_accepted_at is not null,
      'outside_since', game.ms(me.outside_since), 'sos', me.sos_at is not null,
      'team', me.team, 'out_until', game.ms(me.out_until)),
    'players', (
      select coalesce(jsonb_agg(jsonb_build_object(
               'id', p.id, 'name', p.name, 'role', p.role, 'start_role', p.start_role, 'state', p.state,
               'is_host', p.is_host, 'wants_hunt', p.wants_hunt,
               'ready', p.rules_accepted_at is not null and p.gps_ok and p.last_seen_at >= now() - interval '20 seconds',
               'online', p.last_seen_at >= now() - interval '20 seconds',
               'sos', p.sos_at is not null,
               'caught_at', game.ms(p.caught_at),
               'tags', (select count(*) from game.tag_claims c where c.hunter_id = p.id and c.status = 'confirmed'),
               'team', p.team, 'out_until', game.ms(p.out_until),
               'deaths', (select count(*) from game.tag_claims c where c.hider_id = p.id and c.status = 'confirmed')
             ) order by p.joined_at, p.id), '[]'::jsonb)
        from game.players p where p.game_id = g.id),
    -- Exact positions: in Manhunt, active hunters. In Scope, only your own team. Plus anyone asking for help.
    -- Never a hider, and never the other team.
    'positions', (
      select coalesce(jsonb_agg(jsonb_build_object(
               'id', p.id, 'lat', po.lat, 'lng', po.lng, 'acc', po.acc, 'at', game.ms(po.updated_at))), '[]'::jsonb)
        from game.players p join game.positions po on po.player_id = p.id
       where p.game_id = g.id and p.id <> me.id and p.state <> 'left'
         and (p.sos_at is not null
              or (g.mode = 'manhunt' and g.status = 'running' and p.role = 'hunter' and p.state = 'active')
              or (g.mode = 'scope' and g.status = 'running' and p.team = me.team and p.state in ('active', 'tagged')))),
    -- Blurred circles: hunters and spectators see every hider's; a hider sees only their own.
    'pings', (
      select coalesce(jsonb_agg(jsonb_build_object(
               'id', pi.player_id, 'lat', pi.lat, 'lng', pi.lng, 'r', pi.radius_m,
               'taken_at', game.ms(pi.taken_at), 'fix_at', game.ms(pi.fix_at))), '[]'::jsonb)
        from game.pings pi
       where pi.game_id = g.id and g.status = 'running' and g.mode = 'manhunt'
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
  v_playing := g.status = 'running' and me.state = 'active' and me.role in ('hunter', 'hider', 'fighter');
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
    if not (g.status = 'running' and me.state = 'active' and me.role in ('hunter', 'hider', 'fighter')) then
      delete from game.positions where player_id = me.id;
    end if;
  end if;
end $$;

create or replace function public.update_settings(p_game uuid, p_settings jsonb)
returns void language plpgsql security definer set search_path = '' as $$
declare me game.players := game.me(p_game); s jsonb := coalesce(p_settings, '{}'::jsonb); g_old game.games; g_new game.games;
begin
  if not me.is_host then raise exception 'HOST_ONLY'; end if;
  if s ? 'zone' and not game.valid_zone(s->'zone') then raise exception 'BAD_ZONE'; end if;
  select * into g_old from game.games where id = p_game;
  update game.games set
    zone         = case when s ? 'zone' then s->'zone' else zone end,
    round_s      = coalesce((s->>'round_s')::int, round_s),
    head_start_s = coalesce((s->>'head_start_s')::int, head_start_s),
    ping_s       = coalesce((s->>'ping_s')::int, ping_s),
    hunter_count = case when s ? 'hunter_count' then (s->>'hunter_count')::int else hunter_count end,
    tag_rule     = coalesce(s->>'tag_rule', tag_rule),
    fuzz_m       = coalesce((s->>'fuzz_m')::int, fuzz_m),
    mode         = coalesce(s->>'mode', mode),
    respawn_s    = coalesce((s->>'respawn_s')::int, respawn_s),
    team_a       = coalesce(s->>'team_a', team_a),
    team_b       = coalesce(s->>'team_b', team_b)
  where id = p_game and status = 'lobby';
  if not found then raise exception 'ALREADY_STARTED'; end if;
  select * into g_new from game.games where id = p_game;
  if g_new.mode <> g_old.mode or g_new.team_a <> g_old.team_a or g_new.team_b <> g_old.team_b then
    perform game.assign_teams(p_game);
  end if;
exception
  when check_violation or invalid_text_representation or numeric_value_out_of_range then
    raise exception 'BAD_SETTINGS';
end $$;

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
  if g.mode = 'scope' then
    -- Join the smaller team.
    update game.players set team = case
        when (select count(*) from game.players where game_id = g.id and team = g.team_a)
          <= (select count(*) from game.players where game_id = g.id and team = g.team_b) then g.team_a else g.team_b end
     where game_id = g.id and user_id = v_uid;
  end if;
  return jsonb_build_object('game_id', g.id);
end $$;

create or replace function public.start_game(p_game uuid, p_skip_unready boolean default false)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  me game.players := game.me(p_game); g game.games;
  v_ready int; v_unready int; v_hunters int; v_a int; v_b int;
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
  if g.mode = 'scope' then
    select count(*) filter (where team = g.team_a), count(*) filter (where team = g.team_b) into v_a, v_b
      from game.players
     where game_id = p_game and rules_accepted_at is not null and gps_ok and last_seen_at >= now() - interval '20 seconds';
    if v_a = 0 or v_b = 0 then return jsonb_build_object('error', 'NEED_BOTH_TEAMS'); end if;
  end if;
  if v_unready > 0 and not p_skip_unready then
    return jsonb_build_object('error', 'NOT_ALL_READY', 'count', v_unready);
  end if;

  delete from game.players
   where game_id = p_game and not (rules_accepted_at is not null and gps_ok and last_seen_at >= now() - interval '20 seconds');
  if g.mode = 'scope' then
    update game.players set role = 'fighter', start_role = 'fighter', state = 'active', out_until = null
     where game_id = p_game;
  else
    v_hunters := least(v_ready - 1, coalesce(g.hunter_count, greatest(1, round(v_ready / 5.0)::int)));

    update game.players set role = 'hider', start_role = 'hider', state = 'active' where game_id = p_game;
    update game.players set role = 'hunter', start_role = 'hunter'
     where id in (select id from game.players where game_id = p_game order by wants_hunt desc, random() limit v_hunters);
  end if;

  update game.games set
    status = 'running',
    started_at = now(),
    hunt_starts_at = now() + make_interval(secs => head_start_s),
    ends_at = now() + make_interval(secs => head_start_s + round_s),
    next_ping_at = case when mode = 'scope' then null else now() + make_interval(secs => head_start_s) end
  where id = p_game;
  perform game.add_event(p_game, 'start');
  return jsonb_build_object('ok', true);
end $$;

-- Lobby: change my own team.
create or replace function public.set_team(p_game uuid, p_team text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare me game.players := game.me(p_game); g game.games;
begin
  select * into g from game.games where id = p_game for no key update;
  if g.status <> 'lobby' then return jsonb_build_object('error', 'ALREADY_STARTED'); end if;
  if g.mode <> 'scope' or p_team not in (g.team_a, g.team_b) then return jsonb_build_object('error', 'BAD_TEAM'); end if;
  update game.players set team = p_team where id = me.id;
  return jsonb_build_object('ok', true);
end $$;

-- A shot. The phone has seen an enemy light in the crosshair; the server finds who it most likely was:
-- the nearest enemy who is up, has a fresh fix and is within 50 m. That player answers "was I hit?"
-- (and it counts after 8 s if they do not). Only the name comes back, never where they are.
create or replace function public.fire(p_game uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare me game.players; g game.games; v_target_id uuid; v_target_name text; v_dist float8;
begin
  me := game.me(p_game);
  select * into g from game.games where id = p_game for no key update;
  perform game.tick(p_game);
  select * into g from game.games where id = p_game;
  me := game.me(p_game);

  if g.mode <> 'scope' then return jsonb_build_object('error', 'NOT_SCOPE'); end if;
  if g.status <> 'running' or now() < g.hunt_starts_at or now() >= g.ends_at then
    return jsonb_build_object('error', 'NOT_FIGHTING');
  end if;
  if me.role <> 'fighter' or me.state <> 'active' then return jsonb_build_object('error', 'YOU_ARE_DOWN'); end if;
  if me.outside_since is not null then return jsonb_build_object('error', 'YOU_ARE_OUTSIDE'); end if;
  if me.last_fire_at is not null and me.last_fire_at > now() - interval '1500 milliseconds' then
    return jsonb_build_object('error', 'TOO_FAST');
  end if;
  update game.players set last_fire_at = now() where id = me.id;
  if exists (select 1 from game.tag_claims where hunter_id = me.id and status = 'pending') then
    return jsonb_build_object('error', 'TAG_PENDING');
  end if;
  if not exists (select 1 from game.positions where player_id = me.id and updated_at > now() - interval '30 seconds') then
    return jsonb_build_object('error', 'NO_FIX');
  end if;

  select p.id, p.name, game.distance_m(a.lat, a.lng, b.lat, b.lng) as d
    into v_target_id, v_target_name, v_dist
    from game.players p
    join game.positions b on b.player_id = p.id
    join game.positions a on a.player_id = me.id
   where p.game_id = p_game and p.team <> me.team and p.role = 'fighter' and p.state = 'active'
     and b.updated_at > now() - interval '30 seconds'
     and game.distance_m(a.lat, a.lng, b.lat, b.lng) <= 50
     and not exists (select 1 from game.tag_claims c where c.hider_id = p.id and c.status = 'pending')
     and not exists (select 1 from game.tag_claims c where c.hunter_id = me.id and c.hider_id = p.id
                      and c.status = 'rejected' and c.resolved_at > now() - interval '30 seconds')
   order by d limit 1;
  if v_target_id is null then return jsonb_build_object('result', 'NO_TARGET'); end if;

  insert into game.tag_claims (game_id, hunter_id, hider_id, distance_m) values (p_game, me.id, v_target_id, v_dist);
  return jsonb_build_object('result', 'ASKED', 'target', v_target_name);
end $$;

revoke execute on function game.assign_teams(uuid), game.team_score(uuid, text) from public, anon, authenticated;

do $$
declare f text;
begin
  foreach f in array array['public.set_team(uuid,text)', 'public.fire(uuid)'] loop
    execute format('revoke execute on function %s from public, anon', f);
    execute format('grant execute on function %s to authenticated', f);
  end loop;
end $$;
