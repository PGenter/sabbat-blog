// Automatische Übersetzung Deutsch <-> Spanisch über die Edge Function
// "translate" (DeepL, siehe supabase/functions/translate).

import { t } from "./i18n";
import { supabase } from "./supabase";

export type AppLang = "de" | "es";

type TextTranslation = { source: string; target: AppLang; text: string };

async function invokeTranslate<T>(body: Record<string, unknown>): Promise<T> {
  const { data, error } = await supabase.functions.invoke("translate", {
    body,
  });
  if (error) {
    // Fehlermeldung der Function (z. B. "DeepL: Kontingent aufgebraucht")
    let message = error.message;
    try {
      const context = (error as { context?: Response }).context;
      const details = await context?.json();
      if (details?.error) message = details.error;
    } catch {
      // keine Details
    }
    throw new Error(message);
  }
  return data as T;
}

/* ==========================================================================
   Stopps: Titel und Beschreibung
   ========================================================================== */

export type LangFieldSet = {
  titleDe: HTMLInputElement | HTMLTextAreaElement;
  descriptionDe: HTMLInputElement | HTMLTextAreaElement;
  titleEs: HTMLInputElement | HTMLTextAreaElement;
  descriptionEs: HTMLInputElement | HTMLTextAreaElement;
};

type FieldPair = {
  de: HTMLInputElement | HTMLTextAreaElement;
  es: HTMLInputElement | HTMLTextAreaElement;
};

const wiredButtons = new WeakSet<HTMLButtonElement>();

// Richtet den Knopf "Übersetzen" für ein Formular mit deutschen und
// spanischen Feldern ein. Pro Feld (Titel, Beschreibung) wird die ausgefüllte
// Seite in die andere Sprache übersetzt. Sind beide Seiten ausgefüllt, zählt
// die zuletzt bearbeitete; ihr Gegenstück wird erst nach Rückfrage
// überschrieben. Die Ergebnisse bleiben normale, änderbare Eingabefelder.
export function setupTranslateButton(
  button: HTMLButtonElement,
  fields: LangFieldSet,
) {
  const pairs: FieldPair[] = [
    { de: fields.titleDe, es: fields.titleEs },
    { de: fields.descriptionDe, es: fields.descriptionEs },
  ];

  // Wird das Formular erneut geöffnet, nur den Bearbeitungsstand vergessen
  pairs.forEach((pair) => {
    pair.de.dataset.translateEdited = "";
    pair.es.dataset.translateEdited = "";
  });

  const label = () =>
    `<i class="bi bi-translate"></i><span>${t("translateFields")}</span>`;
  button.type = "button";
  button.innerHTML = label();
  button.title = t("translateFieldsTitle");

  if (wiredButtons.has(button)) return;
  wiredButtons.add(button);

  pairs.forEach((pair) => {
    pair.de.addEventListener("input", () => {
      pair.de.dataset.translateEdited = String(Date.now());
    });
    pair.es.addEventListener("input", () => {
      pair.es.dataset.translateEdited = String(Date.now());
    });
  });

  button.addEventListener("click", async () => {
    if (button.disabled) return;

    // Ausgangsseite je Feld bestimmen
    const jobs: { pair: FieldPair; from: AppLang }[] = [];
    pairs.forEach((pair) => {
      const de = pair.de.value.trim();
      const es = pair.es.value.trim();
      if (de && !es) jobs.push({ pair, from: "de" });
      else if (es && !de) jobs.push({ pair, from: "es" });
      else if (de && es) {
        const deAt = Number(pair.de.dataset.translateEdited || 0);
        const esAt = Number(pair.es.dataset.translateEdited || 0);
        if (deAt > esAt) jobs.push({ pair, from: "de" });
        else if (esAt > deAt) jobs.push({ pair, from: "es" });
        // beide unverändert: nichts zu tun
      }
    });

    if (jobs.length === 0) {
      alert(t("translateNothing"));
      return;
    }

    const willOverwrite = jobs.some(({ pair, from }) =>
      (from === "de" ? pair.es : pair.de).value.trim()
    );
    if (willOverwrite && !confirm(t("translateConfirmOverwrite"))) return;

    button.disabled = true;
    button.innerHTML =
      `<i class="bi bi-hourglass-split"></i><span>${t("translating")}</span>`;
    try {
      const groups: AppLang[] = ["de", "es"];
      for (const from of groups) {
        const group = jobs.filter((job) => job.from === from);
        if (group.length === 0) continue;
        const { translations } = await invokeTranslate<{
          translations: TextTranslation[];
        }>({
          action: "texts",
          from,
          texts: group.map(({ pair }) =>
            (from === "de" ? pair.de : pair.es).value.trim()
          ),
        });

        group.forEach(({ pair }, index) => {
          const result = translations[index];
          if (!result) return;
          const original = (from === "de" ? pair.de : pair.es).value.trim();
          // Text stand im falschen Feld (z. B. Spanisch im deutschen Feld):
          // Original ins richtige Feld, Übersetzung ins andere
          const sourceField = result.target === "es" ? pair.de : pair.es;
          const targetField = result.target === "es" ? pair.es : pair.de;
          sourceField.value = original;
          targetField.value = result.text;
          [sourceField, targetField].forEach((field) => {
            field.dataset.translateEdited = "";
            field.dispatchEvent(new Event("change", { bubbles: true }));
          });
          targetField.classList.add("field-translated");
          window.setTimeout(
            () => targetField.classList.remove("field-translated"),
            1600,
          );
        });
      }
    } catch (error) {
      console.error("Übersetzung fehlgeschlagen:", error);
      alert(`${t("translateError")} ${(error as Error).message ?? ""}`.trim());
    } finally {
      button.disabled = false;
      button.innerHTML = label();
    }
  });
}

/* ==========================================================================
   Kommentare
   ========================================================================== */

// Bereits in dieser Sitzung angefragte Kommentare (kein Dauerfeuer, wenn
// z. B. der DeepL-Schlüssel fehlt)
const requestedComments = new Set<string>();

// Lässt Kommentare übersetzen und speichern. Liefert true, wenn mindestens
// ein Kommentar übersetzt wurde (dann lohnt sich ein Neuladen).
export async function requestCommentTranslations(
  ids: (string | number)[],
): Promise<boolean> {
  const pending = ids.filter((id) => !requestedComments.has(String(id)));
  if (pending.length === 0) return false;
  pending.forEach((id) => requestedComments.add(String(id)));

  let translated = 0;
  try {
    for (let i = 0; i < pending.length; i += 50) {
      const result = await invokeTranslate<{ translated: number }>({
        action: "comments",
        ids: pending.slice(i, i + 50),
      });
      translated += result?.translated ?? 0;
    }
  } catch (error) {
    console.warn("Kommentare konnten nicht übersetzt werden:", error);
  }
  return translated > 0;
}

// Nach einer Änderung darf derselbe Kommentar erneut angefragt werden
export function forgetCommentTranslation(id: string | number) {
  requestedComments.delete(String(id));
}

let backfillRunning = false;

// Administrator/Superuser: alle noch nicht übersetzten Kommentare nachholen
// (läuft still im Hintergrund, pro Aufruf ein Stapel)
export async function backfillCommentTranslations() {
  if (backfillRunning) return;
  backfillRunning = true;
  try {
    for (let round = 0; round < 100; round++) {
      const result = await invokeTranslate<{
        translated: number;
        remaining: number;
      }>({ action: "backfill" });
      if (!result?.remaining || result.remaining <= 0) break;
      if (!result.translated) break;
    }
  } catch (error) {
    console.warn("Nachübersetzung der Kommentare fehlgeschlagen:", error);
  } finally {
    backfillRunning = false;
  }
}
