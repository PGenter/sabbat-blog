-- Einmalig: Aufforderung für Benachrichtigungen an ALLE bestehenden User
-- (ersetzt die frühere Grenze "mehr als 40 gesehene Stationen").
-- Neue User bekommen auto_enable weiterhin per Trigger
-- (siehe push-notifications.sql). Mehrfaches Ausführen schadet nicht.
-- Eingestellte Benachrichtigungsarten bleiben unverändert.

insert into public.notification_settings (user_id, auto_enable)
select u.id, true
  from auth.users u
on conflict (user_id) do update set auto_enable = true;
