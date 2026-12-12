// DeepL-Anbindung und reine Hilfsfunktionen der Edge Function "translate"
// (ohne Supabase, damit sie sich lokal mit Deno testen lassen).

export type AppLang = "de" | "es";

export type TranslationResult = {
  // Erkannte Ausgangssprache in Kleinbuchstaben ("de", "es", "en", ...)
  source: string;
  // Sprache der Übersetzung
  target: AppLang;
  text: string;
};

type FetchLike = (input: string, init?: RequestInit) => Promise<Response>;

export class DeepLError extends Error {
  constructor(message: string, readonly status: number) {
    super(message);
  }
}

// Freie Schlüssel enden auf ":fx" und laufen über einen eigenen Server
export function deeplEndpoint(apiKey: string): string {
  const host = apiKey.trim().endsWith(":fx")
    ? "https://api-free.deepl.com"
    : "https://api.deepl.com";
  return `${host}/v2/translate`;
}

export function otherLang(lang: string): AppLang {
  return lang === "es" ? "de" : "es";
}

// Zielsprache eines Kommentars: Spanisches wird ins Deutsche übersetzt,
// alles andere (Deutsch, aber auch z. B. Englisch) ins Spanische
export function commentTargetLang(sourceLang: string): AppLang {
  return otherLang(sourceLang);
}

// Gleicher Text (z. B. nur Emojis, "OK", Namen): keine Übersetzung speichern
export function isSameText(a: string, b: string): boolean {
  const norm = (s: string) => s.trim().replace(/\s+/g, " ").toLowerCase();
  return norm(a) === norm(b);
}

async function callDeepL(
  texts: string[],
  target: AppLang,
  apiKey: string,
  fetchFn: FetchLike,
): Promise<{ detected: string; text: string }[]> {
  const response = await fetchFn(deeplEndpoint(apiKey), {
    method: "POST",
    headers: {
      Authorization: `DeepL-Auth-Key ${apiKey.trim()}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      text: texts,
      target_lang: target.toUpperCase(),
      // Blog unter Freunden: lieber "du" als "Sie" bzw. "tú" als "usted"
      formality: "prefer_less",
      preserve_formatting: true,
    }),
  });

  if (!response.ok) {
    const body = await response.text().catch(() => "");
    let message = `DeepL ${response.status}`;
    if (response.status === 403) message = "DeepL: API-Schlüssel ungültig";
    if (response.status === 456) message = "DeepL: Kontingent aufgebraucht";
    if (response.status === 429) message = "DeepL: zu viele Anfragen";
    throw new DeepLError(`${message} ${body}`.trim(), response.status);
  }

  const data = await response.json();
  const translations = Array.isArray(data?.translations)
    ? data.translations
    : [];
  if (translations.length !== texts.length) {
    throw new DeepLError("DeepL: unerwartete Antwort", 502);
  }
  return translations.map((t: { detected_source_language?: string; text?: string }) => ({
    detected: String(t.detected_source_language ?? "").toLowerCase(),
    text: String(t.text ?? ""),
  }));
}

// Übersetzt Texte mit automatischer Spracherkennung in die jeweils andere
// App-Sprache. "guess" ist die vermutete Ausgangssprache (z. B. das Feld, in
// das getippt wurde). Stellt DeepL fest, dass ein Text schon in der Zielsprache
// war, wird er noch einmal in die andere Sprache übersetzt.
export async function translateAuto(
  texts: string[],
  guess: AppLang,
  apiKey: string,
  fetchFn: FetchLike = fetch,
): Promise<TranslationResult[]> {
  if (texts.length === 0) return [];
  const firstTarget = otherLang(guess);
  const first = await callDeepL(texts, firstTarget, apiKey, fetchFn);

  const results: TranslationResult[] = first.map((item) => ({
    source: item.detected || guess,
    target: firstTarget,
    text: item.text,
  }));

  const retry = results
    .map((item, index) => ({ item, index }))
    .filter(({ item }) => item.source === firstTarget);
  if (retry.length > 0) {
    const secondTarget = otherLang(firstTarget);
    const second = await callDeepL(
      retry.map(({ index }) => texts[index]),
      secondTarget,
      apiKey,
      fetchFn,
    );
    retry.forEach(({ index }, i) => {
      results[index] = {
        source: second[i].detected || firstTarget,
        target: secondTarget,
        text: second[i].text,
      };
    });
  }
  return results;
}
