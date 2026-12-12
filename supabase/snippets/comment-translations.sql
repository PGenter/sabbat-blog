-- Automatische Übersetzung der Kommentare (Deutsch <-> Spanisch)
--
-- content_lang:       erkannte Sprache des Originals ("de", "es", "en", ...),
--                     NULL = noch nicht übersetzt
-- content_translated: Übersetzung (Spanisches ins Deutsche, alles andere ins
--                     Spanische); NULL, wenn nichts zu übersetzen war
--                     (z. B. nur Emojis)
--
-- Beide Spalten schreibt nur die Edge Function "translate" (Secret-Key).
-- Ein Trigger sorgt dafür, dass User sie nicht selbst setzen können und dass
-- eine Übersetzung verworfen wird, sobald der Kommentar geändert wird.
-- Bestehende Kommentare übersetzt die App beim nächsten Öffnen durch einen
-- Administrator/Superuser automatisch nach (action "backfill").

alter table public.comments
  add column if not exists content_lang text,
  add column if not exists content_translated text;

-- Schnelle Suche nach noch nicht übersetzten Kommentaren
create index if not exists comments_untranslated_idx
  on public.comments (created_at)
  where content_lang is null;

create or replace function public.comments_guard_translation()
returns trigger
language plpgsql
set search_path = public
as $$
declare
  -- Über die API eingeloggte bzw. anonyme User; die Edge Function läuft als
  -- service_role und darf die Spalten setzen.
  is_client boolean := current_user in ('authenticated', 'anon');
begin
  if tg_op = 'INSERT' then
    if is_client then
      new.content_lang := null;
      new.content_translated := null;
    end if;
    return new;
  end if;

  if new.content is distinct from old.content then
    -- Text geändert: alte Übersetzung passt nicht mehr
    new.content_lang := null;
    new.content_translated := null;
  elsif is_client then
    new.content_lang := old.content_lang;
    new.content_translated := old.content_translated;
  end if;
  return new;
end;
$$;

drop trigger if exists comments_guard_translation on public.comments;
create trigger comments_guard_translation
  before insert or update on public.comments
  for each row execute function public.comments_guard_translation();
