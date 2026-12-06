-- Echte Route zwischen den Stationen (statt Luftlinie)
--
-- Pro Land (entries.section) werden die Stationen nach taken_at sortiert
-- (frühestes Foto einer Station; bei Gleichstand created_at). Für jedes Paar
-- aufeinanderfolgender Stationen speichert die Edge Function "compute-route"
-- hier einmalig die Autoroute von OpenRouteService.
--
-- parts: Liste von Teilstücken, z. B.
--   [{"mode":"road","coords":[[lat,lng],...]},{"mode":"ferry","coords":[...]}]
--   mode = "road"   -> Straße (durchgezogene Linie)
--          "ferry"  -> Fähre laut OpenStreetMap (gestrichelt)
--          "direct" -> keine Route gefunden, Luftlinie (gestrichelt)
-- from_/to_lat/lng halten fest, mit welchen Koordinaten gerechnet wurde. Wird
-- eine Station verschoben, passen sie nicht mehr und der Abschnitt wird neu
-- berechnet. Abschnitte, die durch Löschen/Verschieben/Umsortieren nicht mehr
-- gebraucht werden, räumt die Edge Function auf.
--
-- Lesen dürfen alle eingeloggten User. Schreiben nur die Edge Function
-- (Secret-Key, umgeht RLS) - deshalb gibt es keine Schreib-Policies.

-- Spaltentyp von entries.id übernehmen (uuid oder bigint)
do $$
declare
  entry_id_type text;
begin
  select format_type(atttypid, atttypmod) into entry_id_type
    from pg_attribute
   where attrelid = 'public.entries'::regclass and attname = 'id';

  execute format($ddl$
    create table if not exists public.entry_routes (
      from_entry_id %1$s not null references public.entries (id) on delete cascade,
      to_entry_id   %1$s not null references public.entries (id) on delete cascade,
      section       text not null,
      from_lat      double precision not null,
      from_lng      double precision not null,
      to_lat        double precision not null,
      to_lng        double precision not null,
      parts         jsonb not null,
      distance_m    double precision,
      computed_at   timestamptz not null default now(),
      constraint entry_routes_pkey primary key (from_entry_id, to_entry_id)
    )
  $ddl$, entry_id_type);
end
$$;

create index if not exists entry_routes_section_idx
  on public.entry_routes (section);

-- Sortierung der Route: hilft beim Laden der Stationen eines Landes
create index if not exists entries_section_taken_at_idx
  on public.entries (section, taken_at, created_at);

alter table public.entry_routes enable row level security;

drop policy if exists "entry_routes_select" on public.entry_routes;
create policy "entry_routes_select" on public.entry_routes
  for select to authenticated
  using (true);

grant select on public.entry_routes to authenticated;
