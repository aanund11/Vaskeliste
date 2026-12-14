-- Vaskelista: databaseoppsett for Supabase
-- Kjør hele filen i Supabase → SQL Editor → New query → Run.
-- IKKE skriv den ekte PIN-koden her (repoet er offentlig). Kjør filen som den er, og endre
-- PIN-en etterpå i Supabase → Table Editor → admin_secret → pin.
-- Filen kan kjøres flere ganger; eksisterende data beholdes.

-- ─── Tabeller ────────────────────────────────────────────────────────────────

create table if not exists members (
  id         text primary key check (id in ('alexander', 'olav', 'aanund', 'simon')),
  name       text not null,
  phone      text,
  character  text,
  updated_at timestamptz not null default now()
);

create table if not exists zones (
  id    int primary key check (id between 0 and 3),
  name  text not null,
  tasks jsonb not null default '[]'::jsonb
);

create table if not exists settings (
  id           int primary key default 1 check (id = 1),
  start_monday date not null,
  start_zones  jsonb not null,            -- {"alexander":0,"olav":1,"aanund":2,"simon":3}
  site_url     text                       -- settes automatisk fra admin-siden
);
-- Rekkefølgen sonene prioriteres i når noen er borte (sone-id-er, viktigst først)
alter table settings add column if not exists priority jsonb not null default '[1, 0, 2, 3]'::jsonb;

create table if not exists completions (
  member_id    text not null references members(id) on delete cascade,
  week_start   date not null,             -- mandagen i uka
  zone_id      int  not null check (zone_id between 0 and 3),
  completed_at timestamptz not null default now(),
  primary key (member_id, week_start)
);

create table if not exists absences (
  id         uuid primary key default gen_random_uuid(),
  member_id  text not null references members(id) on delete cascade,
  from_date  date not null,
  to_date    date not null,
  created_at timestamptz not null default now(),
  check (to_date >= from_date)
);

-- Ikke lesbar for nettsiden. Bare funksjonene under kan se PIN-koden.
create table if not exists admin_secret (
  id  int primary key default 1 check (id = 1),
  pin text not null
);

-- ─── Startdata ───────────────────────────────────────────────────────────────

insert into zones (id, name) values
  (0, 'Bad nede'),
  (1, 'Bad oppe'),
  (2, 'Kjøkken'),
  (3, 'Fellesareal')
on conflict (id) do nothing;

insert into settings (id, start_monday, start_zones) values
  (1, '2026-11-30', '{"alexander":0,"olav":1,"aanund":2,"simon":3}')
on conflict (id) do nothing;

insert into admin_secret (id, pin) values (1, 'BYTT-MEG')
on conflict (id) do nothing;

-- ─── Tilgang (Row Level Security) ────────────────────────────────────────────

alter table members      enable row level security;
alter table zones        enable row level security;
alter table settings     enable row level security;
alter table completions  enable row level security;
alter table absences     enable row level security;
alter table admin_secret enable row level security;   -- ingen policyer = ingen tilgang

-- Mandagen i inneværende uke, norsk tid
create or replace function current_week_start() returns date
language sql stable as $$
  select date_trunc('week', now() at time zone 'Europe/Oslo')::date
$$;

drop policy if exists "alle leser medlemmer" on members;
drop policy if exists "alle registrerer seg" on members;
drop policy if exists "alle oppdaterer profil" on members;
create policy "alle leser medlemmer"   on members for select to anon using (true);
create policy "alle registrerer seg"   on members for insert to anon with check (true);
create policy "alle oppdaterer profil" on members for update to anon using (true) with check (true);

drop policy if exists "alle leser soner" on zones;
create policy "alle leser soner" on zones for select to anon using (true);

drop policy if exists "alle leser innstillinger" on settings;
create policy "alle leser innstillinger" on settings for select to anon using (true);

-- Man kan bare krysse av (og angre) for inneværende uke
drop policy if exists "alle leser fullføringer" on completions;
drop policy if exists "kryss av denne uka" on completions;
drop policy if exists "angre denne uka" on completions;
create policy "alle leser fullføringer" on completions for select to anon using (true);
create policy "kryss av denne uka" on completions for insert to anon
  with check (week_start = current_week_start());
create policy "angre denne uka" on completions for delete to anon
  using (week_start = current_week_start());

drop policy if exists "alle leser fravær" on absences;
drop policy if exists "legg inn fravær" on absences;
drop policy if exists "fjern fravær" on absences;
create policy "alle leser fravær" on absences for select to anon using (true);
create policy "legg inn fravær"   on absences for insert to anon with check (to_date >= current_week_start());
create policy "fjern fravær"      on absences for delete to anon using (true);

grant select, insert, update on members to anon;
grant select on zones, settings to anon;
grant select, insert, delete on completions to anon;
grant select, insert, delete on absences to anon;

-- ─── Fordeling av soner ──────────────────────────────────────────────────────
-- Man regnes som borte en uke hvis fraværet dekker minst 4 av ukas 7 dager.

create or replace function is_away(p_member text, p_week date) returns boolean
language sql stable security definer set search_path = public as $$
  select count(distinct d) >= 4
    from absences a,
         generate_series(greatest(a.from_date, p_week), least(a.to_date, p_week + 6), interval '1 day') d
   where a.member_id = p_member
     and a.from_date <= p_week + 6
     and a.to_date   >= p_week
$$;

-- Hvem vasker hva en gitt uke. Vanlig rullering (bytte hver 2. uke), men er noen borte,
-- vaskes bare de viktigste sonene. De som er hjemme beholder sonen sin hvis den fortsatt
-- skal vaskes; ellers tar de den viktigste ledige sonen. Samme regel som i app.js.
create or replace function week_assignment(p_week date)
returns table (out_member text, out_zone int)
language plpgsql stable security definer set search_path = public as $$
declare
  s        settings;
  idx      int;
  prio     int[];
  mids     text[] := array['alexander', 'olav', 'aanund', 'simon'];
  present  text[] := '{}';
  needed   int[];
  taken    int[] := '{}';
  leftover text[] := '{}';
  mid      text;
  z        int;
begin
  select * into s from settings where id = 1;
  idx := greatest(0, (p_week - s.start_monday) / 7);
  prio := array(select jsonb_array_elements_text(s.priority)::int);

  foreach mid in array mids loop
    if not is_away(mid, p_week) then present := present || mid; end if;
  end loop;
  needed := prio[1:coalesce(array_length(present, 1), 0)];

  foreach mid in array present loop
    z := ((s.start_zones ->> mid)::int + idx / 2) % 4;
    if z = any(needed) then
      out_member := mid; out_zone := z; taken := taken || z; return next;
    else
      leftover := leftover || mid;
    end if;
  end loop;

  foreach mid in array leftover loop
    select t.x into z from unnest(needed) with ordinality as t(x, o)
     where not (t.x = any(taken)) order by t.o limit 1;
    out_member := mid; out_zone := z; taken := taken || z; return next;
  end loop;
end $$;

-- ─── Admin-funksjoner (sjekker PIN på serveren) ──────────────────────────────

create or replace function admin_check(p_pin text) returns boolean
language sql security definer set search_path = public as $$
  select exists (select 1 from admin_secret where pin = p_pin)
$$;

drop function if exists admin_save_settings(text, date, jsonb, text);
create or replace function admin_save_settings(p_pin text, p_start date, p_zones jsonb, p_site_url text, p_priority jsonb)
returns void
language plpgsql security definer set search_path = public as $$
begin
  if not admin_check(p_pin) then raise exception 'Feil PIN-kode'; end if;
  if extract(isodow from p_start) <> 1 then raise exception 'Startdatoen må være en mandag'; end if;
  if (select count(distinct value) from jsonb_each_text(p_zones)) <> 4 then
    raise exception 'Hver sone må ha nøyaktig én person';
  end if;
  if jsonb_array_length(p_priority) <> 4
     or (select count(distinct value) from jsonb_array_elements_text(p_priority)) <> 4 then
    raise exception 'Prioriteringen må inneholde hver sone én gang';
  end if;
  update settings
     set start_monday = p_start,
         start_zones  = p_zones,
         priority     = p_priority,
         site_url     = coalesce(nullif(p_site_url, ''), site_url)
   where id = 1;
end $$;

create or replace function admin_save_zone(p_pin text, p_id int, p_name text, p_tasks jsonb)
returns void
language plpgsql security definer set search_path = public as $$
begin
  if not admin_check(p_pin) then raise exception 'Feil PIN-kode'; end if;
  update zones set name = p_name, tasks = p_tasks where id = p_id;
end $$;

-- Etterregistrer (eller fjern) en vask i en tidligere uke. Sonen hentes fra fordelingen den uka.
create or replace function admin_set_completion(p_pin text, p_member text, p_week date, p_done boolean)
returns void
language plpgsql security definer set search_path = public as $$
declare
  z int;
begin
  if not admin_check(p_pin) then raise exception 'Feil PIN-kode'; end if;
  if extract(isodow from p_week) <> 1
     or p_week >= current_week_start()
     or p_week < (select start_monday from settings where id = 1) then
    raise exception 'Velg en tidligere uke i rulleringen';
  end if;
  if not p_done then
    delete from completions where member_id = p_member and week_start = p_week;
    return;
  end if;
  select out_zone into z from week_assignment(p_week) where out_member = p_member;
  if z is null then raise exception 'Personen var borte den uka'; end if;
  insert into completions (member_id, week_start, zone_id) values (p_member, p_week, z)
  on conflict do nothing;
end $$;

-- ─── Påminnelser via ntfy ────────────────────────────────────────────────────
-- Hver person abonnerer på emnet <ntfy_prefix>-<id> i ntfy-appen (f.eks. vaskelista-3f9a1c2b7d-olav).
-- Prefikset lages tilfeldig, så emnene er vanskelige å gjette.

alter table settings add column if not exists ntfy_prefix text not null
  default ('vaskelista-' || substr(md5(random()::text || clock_timestamp()::text), 1, 10));

-- Hvem har ikke vasket denne uka? Returnerer [{ id, name, zone, topic, title, message }].
-- De som er borte er ikke med.
create or replace function missing_this_week() returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  s     settings;
  wk    date := current_week_start();
  res   jsonb := '[]'::jsonb;
  r     record;
  body  text;
  n     int := 0;
  -- Overdrevne standardtekster. %1$s = navn, %2$s = sone. Velges ut fra uke og person.
  lines text[] := array[
    'Kjære %1$s. %2$s har sendt en formell klage til FN. Vitner melder om lyder fra sluket. Situasjonen er kritisk.',
    '%1$s! Støvdottene i %2$s har dannet en egen regjering og krever selvstyre. Bare du kan stoppe dem før søndag er over.',
    'BREAKING: Forskere fra NTNU har funnet en ny livsform i %2$s. Den ser sulten ut. %1$s, du er menneskehetens siste håp.',
    'Hei %1$s. Dette er %2$s. Jeg har ikke sett en klut siden forrige uke. Jeg er ikke sint, bare skuffet. Svært skuffet.',
    '%1$s, naboene har begynt å spørre om lukten fra %2$s. Vi har sagt at det er et kunstprosjekt. Det holder ikke lenge.',
    'Varsel om ekstremvær: 100 %% sannsynlighet for skitt i %2$s. %1$s bes evakuere sofaen og finne fram vaskebøtta.'
  ];
begin
  select * into s from settings where id = 1;
  if wk < s.start_monday then return res; end if;   -- rulleringen har ikke startet

  for r in
    select wa.out_member as id,
           case wa.out_member when 'alexander' then 'Alexander' when 'olav' then 'Olav'
                              when 'aanund' then 'Ånund' else 'Simon' end as name,
           z.name as zone_name
      from week_assignment(wk) wa
      join zones z on z.id = wa.out_zone
     where not exists (select 1 from completions c where c.member_id = wa.out_member and c.week_start = wk)
  loop
    n := n + 1;
    body := format(lines[1 + ((((wk - s.start_monday) / 7) + n) % array_length(lines, 1))], r.name, r.zone_name);
    res := res || jsonb_build_object(
      'id',    r.id,
      'name',  r.name,
      'zone',  r.zone_name,
      'topic', s.ntfy_prefix || '-' || r.id,
      'title', '🤖 Automatisk melding fra Vaskelista',
      'message',
        body || chr(10) || chr(10) ||
        'Frist: i kveld kl. 23.59. Trykk på varselet og så «Ferdig» når du er ferdig.' || chr(10) || chr(10) ||
        '(Generert og sendt automatisk av en robot. Ingen i kollektivet har skrevet dette, og ingen er egentlig så dramatiske.)',
      'click', s.site_url
    );
  end loop;
  return res;
end $$;

-- Sender varslene. Kjøres av pg_cron søndag kl. 16 og 17 UTC; sender bare når klokka er 18 i Norge
-- (dekker både vinter- og sommertid). Test manuelt med: select send_reminders(true);
create extension if not exists pg_net;
create extension if not exists pg_cron;

create or replace function send_reminders(p_force boolean default false) returns int
language plpgsql security definer set search_path = public as $$
declare
  m jsonb;
  n int := 0;
begin
  if not p_force and extract(hour from now() at time zone 'Europe/Oslo') <> 18 then return 0; end if;
  for m in select * from jsonb_array_elements(missing_this_week()) loop
    perform net.http_post(
      url     := 'https://ntfy.sh/',
      body    := jsonb_strip_nulls(jsonb_build_object(
                   'topic', m ->> 'topic', 'title', m ->> 'title', 'message', m ->> 'message',
                   'priority', 4, 'click', m ->> 'click')),
      headers := '{"Content-Type": "application/json"}'::jsonb
    );
    n := n + 1;
  end loop;
  return n;
end $$;

revoke execute on function send_reminders(boolean) from public, anon, authenticated;

select cron.schedule('vaskelista-paaminnelse', '0 16,17 * * 0', $cron$select public.send_reminders()$cron$);

grant execute on function current_week_start()                                to anon;
grant execute on function is_away(text, date)                                 to anon;
grant execute on function week_assignment(date)                               to anon;
grant execute on function admin_check(text)                                   to anon;
grant execute on function admin_save_settings(text, date, jsonb, text, jsonb) to anon;
grant execute on function admin_save_zone(text, int, text, jsonb)             to anon;
grant execute on function admin_set_completion(text, text, date, boolean)    to anon;
grant execute on function missing_this_week()                                 to anon;
