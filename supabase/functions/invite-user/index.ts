import { createClient } from "@supabase/supabase-js";

// URL der Frontend-App: bestimmt sowohl den erlaubten CORS-Origin als auch
// das Redirect-Ziel im Einladungs-Link. Für lokale Tests per Secret/.env
// auf die lokale Dev-URL überschreiben.
const APP_URL = Deno.env.get("APP_URL") ?? "https://koala-kiwi-coconut.de";

// Admin-Client mit dem neuen Secret-Key (sb_secret_..., Standard-Key
// "default"). Der alte service_role-Key dient nur noch als Ersatz, bis er
// abgeschaltet ist.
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

Deno.serve(async (req) => {
  // --- CORS Preflight ---
  if (req.method === "OPTIONS") {
    return new Response("ok", {
      headers: corsHeaders,
    });
  }

  // --- Authorization Header prüfen ---
  const authHeader = req.headers.get("Authorization");

  if (!authHeader || !authHeader.startsWith("Bearer ")) {
    return jsonResponse({ error: "Zugang verweigert", code: "UNAUTHORIZED" }, 401);
  }

  const token = authHeader.replace("Bearer ", "");

  // Token des eingeloggten Users prüfen (geht auch mit dem Secret-Key, der
  // alte anon-Key wird dafür nicht mehr gebraucht)
  const {
    data: { user },
    error: userError,
  } = await supabaseAdmin.auth.getUser(token);

  if (userError || !user) {
    return jsonResponse({ error: "Zugang verweigert", code: "UNAUTHORIZED" }, 401);
  }

  if (user.app_metadata?.role !== "administrator") {
    return jsonResponse({ error: "Fehlende Berechtigung", code: "FORBIDDEN" }, 403);
  }

  const { email, firstName, lastName, selectedLanguage } = await req.json();

  if (!email) {
    return jsonResponse({ error: "Email-Adresse erforderlich", code: "VALIDATION_ERROR" }, 400);
  }

  if (!firstName || !lastName) {
    return jsonResponse({ error: "Vorname und Nachname erforderlich", code: "VALIDATION_ERROR" }, 400);
  }

  const displayName = firstName + " " + lastName;

  const { data, error } = await supabaseAdmin.auth.admin.inviteUserByEmail(
    email,
    {
      data: {
        display_name: displayName,
        first_name: firstName,
        last_name: lastName,
        language: selectedLanguage,        
      },
      redirectTo: `${APP_URL}/?type=invite&next=/reset-password.html`,
    },
  );

  if (error) {
    return jsonResponse({ error: "Allgemeiner Fehler: " + error.message, code: "VALIDATION_ERROR" }, 400);
  }

  return jsonResponse({ success: true, data, code: "SUCCESS" }, 200);
});

function jsonResponse(body: any, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      ...corsHeaders,
      "Content-Type": "application/json",
    },
  });
}

// --- CORS Headers ---
const corsHeaders = {
  "Access-Control-Allow-Origin": APP_URL,
  "Access-Control-Allow-Headers": "authorization, content-type",
};
