-- Dhappa: server-only game engine. None of these are callable from a phone.

create or replace function game.distance_m(lat1 float8, lng1 float8, lat2 float8, lng2 float8)
returns float8 language sql immutable set search_path = '' as $$
  select 2 * 6371000 * asin(sqrt(least(1,
    power(sin(radians(lat2 - lat1) / 2), 2) +
    cos(radians(lat1)) * cos(radians(lat2)) * power(sin(radians(lng2 - lng1) / 2), 2))));
$$;

-- Metres outside the play zone; 0 when inside.
create or replace function game.outside_m(zone jsonb, lat float8, lng float8)
returns float8 language plpgsql immutable set search_path = '' as $$
declare
  n int; i int; j int;
  inside boolean := false;
  best float8 := null;
  kx float8; ky float8 := 111320;
  ax float8; ay float8; bx float8; by_ float8; t float8; d float8; len2 float8;
begin
  if zone is null then return 0; end if;
  if zone->>'type' = 'circle' then
    return greatest(0, game.distance_m(lat, lng, (zone->'center'->>0)::float8, (zone->'center'->>1)::float8)
                       - (zone->>'radius')::float8);
  end if;
  -- polygon: work in metres around the player, who sits at (0,0)
  kx := 111320 * cos(radians(lat));
  n := jsonb_array_length(zone->'points');
  j := n - 1;
  for i in 0 .. n - 1 loop
    ax := ((zone->'points'->j->>1)::float8 - lng) * kx;  ay := ((zone->'points'->j->>0)::float8 - lat) * ky;
    bx := ((zone->'points'->i->>1)::float8 - lng) * kx;  by_ := ((zone->'points'->i->>0)::float8 - lat) * ky;
    if (ay > 0) <> (by_ > 0) and (bx - ax) * (0 - ay) / (by_ - ay) + ax > 0 then
      inside := not inside;
    end if;
    len2 := (bx - ax)^2 + (by_ - ay)^2;
    t := case when len2 = 0 then 0 else greatest(0, least(1, -(ax * (bx - ax) + ay * (by_ - ay)) / len2)) end;
    d := sqrt((ax + t * (bx - ax))^2 + (ay + t * (by_ - ay))^2);
    if best is null or d < best then best := d; end if;
    j := i;
  end loop;
  return case when inside then 0 else best end;
end $$;

create or replace function game.valid_zone(zone jsonb)
returns boolean language plpgsql immutable set search_path = '' as $$
declare p jsonb; lat0 float8; lng0 float8;
begin
  if zone is null or jsonb_typeof(zone) <> 'object' then return false; end if;
  if zone->>'type' = 'circle' then
    return coalesce(
      (zone->'center'->>0)::float8 between -85 and 85
      and (zone->'center'->>1)::float8 between -180 and 180
      and (zone->>'radius')::float8 between 50 and 2000, false);
  elsif zone->>'type' = 'polygon' then
    if jsonb_typeof(zone->'points') <> 'array' or jsonb_array_length(zone->'points') not between 3 and 30 then
      return false;
    end if;
    lat0 := (zone->'points'->0->>0)::float8; lng0 := (zone->'points'->0->>1)::float8;
    for p in select * from jsonb_array_elements(zone->'points') loop
      if not coalesce((p->>0)::float8 between -85 and 85 and (p->>1)::float8 between -180 and 180
                      and game.distance_m(lat0, lng0, (p->>0)::float8, (p->>1)::float8) <= 4000, false) then
        return false;
      end if;
    end loop;
    return true;
  end if;
  return false;
exception when others then
  return false;
end $$;

create or replace function game.ms(t timestamptz)
returns bigint language sql immutable set search_path = '' as $$
  select (extract(epoch from t) * 1000)::bigint;
$$;

create or replace function game.add_event(p_game uuid, p_kind text, p_player uuid default null, p_other uuid default null)
returns void language sql set search_path = '' as $$
  insert into game.events (game_id, kind, player_id, other_id) values (p_game, p_kind, p_player, p_other);
$$;

create or replace function game.finish(p_game uuid, p_winner text, p_reason text)
returns void language plpgsql set search_path = '' as $$
begin
  update game.games set status = 'ended', ended_at = now(), winner = p_winner, end_reason = p_reason,
         next_ping_at = null
   where id = p_game and status = 'running';
  if not found then return; end if;
  update game.tag_claims set status = 'expired', resolved_at = now() where game_id = p_game and status = 'pending';
  delete from game.pings where game_id = p_game;
  -- Live positions go now. Someone with an open SOS stays visible so the group can reach them.
  delete from game.positions po using game.players p
   where po.player_id = p.id and p.game_id = p_game and p.sos_at is null;
  update game.players set outside_since = null where game_id = p_game;
  perform game.add_event(p_game, 'end');
end $$;

create or replace function game.check_win(p_game uuid)
returns void language plpgsql set search_path = '' as $$
begin
  if not exists (select 1 from game.players where game_id = p_game and role = 'hider' and state = 'active') then
    perform game.finish(p_game, 'hunters', 'all_caught');
  elsif not exists (select 1 from game.players where game_id = p_game and role = 'hunter' and state = 'active') then
    perform game.finish(p_game, 'hiders', 'no_hunters');
  end if;
end $$;

-- A confirmed tag. Caller must hold the game row lock.
create or replace function game.catch_hider(p_claim uuid)
returns void language plpgsql set search_path = '' as $$
declare c game.tag_claims; v_rule text;
begin
  select * into c from game.tag_claims where id = p_claim and status = 'pending';
  if not found then return; end if;
  select tag_rule into v_rule from game.games where id = c.game_id;
  update game.tag_claims set status = 'confirmed', resolved_at = now() where id = c.id;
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

-- Unanswered claim: it counts only if the two phones were close when it was made.
create or replace function game.settle_claim(p_claim uuid)
returns void language plpgsql set search_path = '' as $$
declare c game.tag_claims;
begin
  select * into c from game.tag_claims where id = p_claim and status = 'pending';
  if not found then return; end if;
  if c.distance_m is not null and c.distance_m <= 40 then
    perform game.catch_hider(c.id);
  else
    update game.tag_claims set status = 'expired', resolved_at = now() where id = c.id;
  end if;
end $$;

create or replace function game.send_pings(p_game uuid)
returns void language plpgsql set search_path = '' as $$
declare
  g game.games; r record; old game.pings;
  v_dist float8; v_bearing float8; v_lat float8; v_lng float8; v_alat float8; v_alng float8;
begin
  select * into g from game.games where id = p_game;
  for r in
    select p.id, po.lat, po.lng, po.updated_at
      from game.players p join game.positions po on po.player_id = p.id
     where p.game_id = p_game and p.role = 'hider' and p.state = 'active'
  loop
    select * into old from game.pings where player_id = r.id;
    if found and game.distance_m(old.true_lat, old.true_lng, r.lat, r.lng) <= g.fuzz_m * 0.35 then
      -- Barely moved: keep the same circle so repeated pings cannot be averaged.
      v_lat := old.lat; v_lng := old.lng; v_alat := old.true_lat; v_alng := old.true_lng;
    else
      -- Circle centre is 25-60% of the radius away from the hider, in a random direction.
      v_dist := g.fuzz_m * sqrt(0.0625 + random() * (0.36 - 0.0625));
      v_bearing := random() * 2 * pi();
      v_lat := r.lat + (v_dist * cos(v_bearing)) / 111320;
      v_lng := r.lng + (v_dist * sin(v_bearing)) / (111320 * cos(radians(r.lat)));
      v_alat := r.lat; v_alng := r.lng;
    end if;
    insert into game.pings (player_id, game_id, lat, lng, radius_m, taken_at, fix_at, true_lat, true_lng)
    values (r.id, p_game, v_lat, v_lng, g.fuzz_m, now(), r.updated_at, v_alat, v_alng)
    on conflict (player_id) do update
      set lat = excluded.lat, lng = excluded.lng, radius_m = excluded.radius_m,
          taken_at = excluded.taken_at, fix_at = excluded.fix_at,
          true_lat = excluded.true_lat, true_lng = excluded.true_lng;
  end loop;
end $$;

-- Moves a running game forward. Cheap to call often; if another request is already
-- doing it, this one skips instead of waiting, so a big group never queues up.
create or replace function game.tick(p_game uuid)
returns void language plpgsql set search_path = '' as $$
declare g game.games; r record;
begin
  select * into g from game.games where id = p_game and status = 'running' for no key update skip locked;
  if not found then return; end if;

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

-- Removes a player and everything we know about where they were.
create or replace function game.remove_player(p_player uuid)
returns void language plpgsql set search_path = '' as $$
declare p game.players; g game.games; v_next uuid;
begin
  select * into p from game.players where id = p_player;
  if not found then return; end if;
  select * into g from game.games where id = p.game_id for no key update;

  delete from game.positions where player_id = p.id;
  delete from game.tracks where player_id = p.id;
  delete from game.pings where player_id = p.id;

  if g.status = 'lobby' then
    delete from game.players where id = p.id;
  else
    update game.tag_claims set status = 'expired', resolved_at = now()
     where status = 'pending' and (hunter_id = p.id or hider_id = p.id);
    update game.players set state = 'left', outside_since = null, sos_at = null, is_host = false,
           caught_at = coalesce(caught_at, case when g.status = 'running' and p.role = 'hider' then now() end)
     where id = p.id;
    if p.state <> 'left' and g.status = 'running' then perform game.add_event(g.id, 'left', p.id); end if;
  end if;

  if p.is_host then
    select id into v_next from game.players where game_id = g.id and state <> 'left' and id <> p.id
     order by joined_at limit 1;
    if v_next is not null then
      update game.players set is_host = false where id = p.id;
      update game.players set is_host = true where id = v_next;
    elsif g.status = 'lobby' then
      delete from game.games where id = g.id;
      return;
    end if;
  end if;

  if g.status = 'running' then perform game.check_win(g.id); end if;
end $$;

-- Deletes location data on schedule. Run every few minutes by pg_cron.
create or replace function game.purge()
returns void language plpgsql security definer set search_path = '' as $$
declare r record;
begin
  -- Finish games that every phone has walked away from.
  for r in select id from game.games where status = 'running' and ends_at <= now() - interval '30 seconds' loop
    perform game.tick(r.id);
  end loop;
  delete from game.tracks t using game.games g
   where t.game_id = g.id and g.status = 'ended' and g.ended_at <= now() - interval '1 hour';
  delete from game.positions po using game.players p, game.games g
   where po.player_id = p.id and p.game_id = g.id
     and g.status = 'ended' and g.ended_at <= now() - interval '1 hour';
  delete from game.games
   where (status = 'ended' and ended_at <= now() - interval '24 hours')
      or (status = 'lobby' and created_at <= now() - interval '6 hours')
      or (status = 'running' and ends_at <= now() - interval '24 hours');
  delete from game.join_failures where at <= now() - interval '1 hour';
end $$;

revoke execute on all functions in schema game from public, anon, authenticated;
