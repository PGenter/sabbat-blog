import { createClient } from "@supabase/supabase-js";
import {
  type AppLang,
  DeepLError,
  isSameText,
  translateAuto,
} from "./deepl.ts";

// Übersetzt Texte zwischen Deutsch und Spanisch mit DeepL (Secret
// DEEPL_API_KEY). Die Sprache wird automatisch erkannt.
//
// Aufrufe aus der App:
// - { action: "texts", texts: string[], from: "de" | "es" }
//   Titel/Beschreibung eines Stopps (nur Administrator/Superuser). Liefert
//   die Übersetzungen, speichert nichts.
// - { action: "comments", ids: [...] }
//   Übersetzt diese Kommentare (alle eingeloggten User) und speichert
//   Sprache + Übersetzung in public.comments (content_lang,
//   content_translated, siehe supabase/snippets/comment-translations.sql).
//   Bereits übersetzte Kommentare werden übersprungen.
// - { action: "backfill" }
//   Übersetzt die nächsten noch nicht übersetzten Kommentare (nur
//   Administrator/Superuser). Liefert "remaining"; die App ruft so lange
//   auf, bis nichts mehr übrig ist.

const APP_URL = Deno.env.get("APP_URL") ?? "https://koala-kiwi-coconut.de";
const DEEPL_API_KEY = Deno.env.get("DEEPL_API_KEY") ?? "";

// Obergrenzen gegen Missbrauch und zu große Anfragen (DeepL: 128 KiB)
const MAX_TEXTS = 10;
const MAX_TEXT_LENGTH = 10_000;
const MAX_COMMENT_IDS = 50;
const BACKFILL_BATCH = 40;

const supabaseAdmin = createClient(
  Deno.env.get("SUPABASE_URL")!,
  getSecretKey(),
);

function getSecretKey(): string {
  try {
    const keys = JSON.parse(Deno.env.get("SUPABASE_SECRET_KEYS") ?? "{}");
    if (typeof keys.default === "string" && keys.default) return keys.default;
  } catch {
    // ungültiges JSON -> Ersatz verwenden
  }
  const legacy = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!legacy) throw new Error("Kein Secret-Key für Supabase gefunden");
  return legacy;
}

type CommentRow = { id: string | number; content: string | null };

Deno.serve(async (req) => {
  const cors = corsHeaders(req);

  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: cors });
  }
  if (req.method !== "POST") {
    return json({ error: "method not allowed" }, 405, cors);
  }

  // --- Login prüfen ---
  const token = (req.headers.get("Authorization") ?? "").replace(
    /^Bearer\s+/i,
    "",
  );
  if (!token) return json({ error: "unauthorized" }, 401, cors);
  const { data: userData, error: userError } =
    await supabaseAdmin.auth.getUser(token);
  if (userError || !userData?.user) {
    return json({ error: "unauthorized" }, 401, cors);
  }
  const role = userData.user.app_metadata?.role;
  const isEditor = role === "administrator" || role === "superuser";

  let body: Record<string, unknown>;
  try {
    body = await req.json();
  } catch {
    return json({ error: "invalid json" }, 400, cors);
  }

  if (!DEEPL_API_KEY) {
    return json({ error: "DEEPL_API_KEY ist nicht gesetzt" }, 500, cors);
  }

  try {
    switch (body.action) {
      case "texts": {
        if (!isEditor) return json({ error: "forbidden" }, 403, cors);
        const texts = body.texts;
        const from: AppLang = body.from === "es" ? "es" : "de";
        if (
          !Array.isArray(texts) ||
          texts.length === 0 ||
          texts.length > MAX_TEXTS ||
          texts.some(
            (t) => typeof t !== "string" || !t.trim() ||
              t.length > MAX_TEXT_LENGTH,
          )
        ) {
          return json({ error: "texts ungültig" }, 400, cors);
        }
        const translations = await translateAuto(
          texts as string[],
          from,
          DEEPL_API_KEY,
        );
        return json({ translations }, 200, cors);
      }

      case "comments": {
        const ids = body.ids;
        if (
          !Array.isArray(ids) ||
          ids.length === 0 ||
          ids.length > MAX_COMMENT_IDS ||
          ids.some((id) => typeof id !== "string" && typeof id !== "number")
        ) {
          return json({ error: "ids ungültig" }, 400, cors);
        }
        const { data, error } = await supabaseAdmin
          .from("comments")
          .select("id, content")
          .in("id", ids)
          .is("content_lang", null);
        if (error) throw error;
        const translated = await translateComments(data ?? []);
        return json({ translated }, 200, cors);
      }

      case "backfill": {
        if (!isEditor) return json({ error: "forbidden" }, 403, cors);
        const { data, error } = await supabaseAdmin
          .from("comments")
          .select("id, content")
          .is("content_lang", null)
          .order("created_at", { ascending: true })
          .limit(BACKFILL_BATCH);
        if (error) throw error;
        const translated = await translateComments(data ?? []);

        const { count, error: countError } = await supabaseAdmin
          .from("comments")
          .select("id", { count: "exact", head: true })
          .is("content_lang", null);
        if (countError) throw countError;
        return json({ translated, remaining: count ?? 0 }, 200, cors);
      }

      default:
        return json({ error: "action unbekannt" }, 400, cors);
    }
  } catch (error) {
    console.error("translate:", error);
    if (error instanceof DeepLError) {
      return json({ error: error.message }, 502, cors);
    }
    return json({ error: "Übersetzung fehlgeschlagen" }, 500, cors);
  }
});

// Übersetzt Kommentare und speichert Sprache + Übersetzung. Gespeichert wird
// nur, wenn der Text inzwischen nicht geändert wurde (sonst gehört die
// Übersetzung zu einer alten Fassung).
async function translateComments(rows: CommentRow[]): Promise<number> {
  const valid = rows.filter(
    (row) => typeof row.content === "string" && row.content.trim(),
  );
  // Leere Kommentare gar nicht erst an DeepL schicken
  const empty = rows.filter((row) => !valid.includes(row));
  for (const row of empty) {
    await supabaseAdmin
      .from("comments")
      .update({ content_lang: "und", content_translated: null })
      .eq("id", row.id)
      .is("content_lang", null);
  }
  if (valid.length === 0) return 0;

  const texts = valid.map((row) =>
    (row.content as string).slice(0, MAX_TEXT_LENGTH)
  );
  const results = await translateAuto(texts, "de", DEEPL_API_KEY);

  let saved = 0;
  for (let i = 0; i < valid.length; i++) {
    const row = valid[i];
    const result = results[i];
    const translation = isSameText(result.text, texts[i]) ? null : result.text;
    const { error } = await supabaseAdmin
      .from("comments")
      .update({
        content_lang: result.source || "und",
        content_translated: translation,
      })
      .eq("id", row.id)
      .eq("content", row.content as string);
    if (error) {
      console.error("Kommentar-Übersetzung nicht gespeichert:", row.id, error);
    } else {
      saved++;
    }
  }
  return saved;
}

function corsHeaders(req: Request): Record<string, string> {
  const origin = req.headers.get("Origin") ?? "";
  const allowed =
    origin === APP_URL || /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin)
      ? origin
      : APP_URL;
  return {
    "Access-Control-Allow-Origin": allowed,
    "Access-Control-Allow-Headers":
      "authorization, x-client-info, apikey, content-type",
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    Vary: "Origin",
  };
}

function json(body: unknown, status: number, headers: Record<string, string>) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...headers, "Content-Type": "application/json" },
  });
}
