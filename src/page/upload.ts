import { getUser, supabase } from "../lib/supabase";
import { determineSection, isCountryCode } from "../lib/geo";
import { v4 as uuidv4 } from "uuid";
import imageCompression from "browser-image-compression";
import * as exifr from "exifr";
import { handleError } from "../lib/errorHandler";
import { setBackgroundBlocked } from "../lib/modal.ts";
import { t } from "../lib/i18n.ts";
import { notifyEntryPublished } from "../lib/notifications.ts";
import { setupTranslateButton } from "../lib/translate.ts";
import {
  currentCountry,
  map,
  pickLocationOnMap,
  refreshMarkers,
  selectCountry,
} from "../lib/map.ts";

// Blendet das Upload-Modal aus bzw. wieder ein, z. B. damit die Karte für die
// manuelle Standortauswahl klickbar wird oder nach erfolgreichem Upload.
// Wichtig: Der Hintergrund wird über setBackgroundBlocked() gesperrt/entsperrt
// (inert-Attribut), genau wie beim Öffnen des Modals in main.ts. Früher wurde
// hier nur der Backdrop umgeschaltet; das inert-Attribut blieb nach dem Upload
// stehen und die ganze Seite reagierte nicht mehr, bis man neu geladen hat.
function setUploadModalVisible(visible: boolean) {
  const uploadSection = document.getElementById(
    "upload-section",
  ) as HTMLDivElement;

  uploadSection.style.visibility = visible ? "visible" : "hidden";
  uploadSection.style.opacity = visible ? "1" : "0";
  setBackgroundBlocked(visible);

  if (visible) {
    map.scrollWheelZoom.disable();
  } else {
    map.scrollWheelZoom.enable();
  }
}

// Ersetzt während des gesamten Upload-Vorgangs (Bildverarbeitung + Übertragung)
// das Upload-Icon im Button durch einen kleinen Spinner.
function setUploadButtonBusy(button: HTMLButtonElement, busy: boolean) {
  button.disabled = busy;
  const icon = busy
    ? '<span class="btn-spinner"></span>'
    : '<i class="bi bi-cloud-arrow-up"></i>';
  button.innerHTML = `${icon} ${t(busy ? "uploadRunning" : "uploadStart")}`;
}

function isHeicFile(file: File): boolean {
  const type = file.type.toLowerCase();
  const name = file.name.toLowerCase();
  return (
    type === "image/heic" ||
    type === "image/heif" ||
    name.endsWith(".heic") ||
    name.endsWith(".heif")
  );
}

// Handyfotos im HEIC/HEIF-Format lassen sich im Browser nicht direkt per Canvas
// komprimieren, deshalb zuerst nach JPEG konvertieren.
async function convertHeicToJpeg(file: File): Promise<File> {
  const { default: heic2any } = await import("heic2any");
  const converted = await heic2any({
    blob: file,
    toType: "image/jpeg",
    quality: 0.9,
  });
  const blob = Array.isArray(converted) ? converted[0] : converted;
  const newName = file.name.replace(/\.hei[cf]$/i, ".jpg");
  return new File([blob], newName, { type: "image/jpeg" });
}

export async function startUpload() {

  type ProcessedFile = {
    fullImage: File;
    thumbnail: File;
    latitude: number | null;
    longitude: number | null;
    takenAt: Date;
  };

  const progressContainer = document.getElementById("progressContainer")!;
  const progressBar = document.getElementById("progressBar")!;
  const progressText = document.getElementById("progressText")!;

  const input = document.getElementById("images") as HTMLInputElement;
  const titleEl = document.getElementById("title") as HTMLInputElement;
  const descriptionEl = document.getElementById(
    "description",
  ) as HTMLTextAreaElement;
  const titleEsEl = document.getElementById("title-es") as HTMLInputElement;
  const descriptionEsEl = document.getElementById(
    "description-es",
  ) as HTMLTextAreaElement;
  const langFieldsHint = document.getElementById(
    "lang-fields-hint",
  ) as HTMLElement | null;
  const button = document.getElementById("uploadBtn") as HTMLButtonElement;
  const fileLabel = document.querySelector(".file-label") as HTMLElement | null;

  if (titleEl) titleEl.placeholder = t("titlePlaceholderDe");
  if (descriptionEl) descriptionEl.placeholder = t("descriptionPlaceholderDe");
  if (titleEsEl) titleEsEl.placeholder = t("titlePlaceholderEs");
  if (descriptionEsEl)
    descriptionEsEl.placeholder = t("descriptionPlaceholderEs");
  if (langFieldsHint) langFieldsHint.textContent = t("languageFieldGroupHint");
  if (fileLabel) fileLabel.textContent = t("chooseImages");
  if (button) setUploadButtonBusy(button, false);

  const translateButton = document.getElementById(
    "upload-translate-btn",
  ) as HTMLButtonElement | null;
  if (translateButton && titleEl && descriptionEl && titleEsEl && descriptionEsEl) {
    setupTranslateButton(translateButton, {
      titleDe: titleEl,
      descriptionDe: descriptionEl,
      titleEs: titleEsEl,
      descriptionEs: descriptionEsEl,
    });
  }

  button.addEventListener("click", async () => {
    // Nutzer erst beim Klick aus der lokalen Sitzung lesen. Früher lief hier beim
    // Start supabase.auth.getUser() (Server-Anfrage) und hat die Karte verzögert;
    // die Berechtigung prüft ohnehin die Datenbank (RLS) beim Speichern.
    const user = await getUser();
    if (!user) {
      console.error("Kein Benutzer eingeloggt");
      alert(t("loginRequired"));
      return;
    }
    const files = input.files;
    const title = titleEl.value.trim();
    const description = descriptionEl.value.trim();
    const titleEs = titleEsEl.value.trim();
    const descriptionEs = descriptionEsEl.value.trim();

    if (!files || files.length === 0) {
      alert(t("noImagesSelected"));
      return;
    }

    if (!title) {
      alert(t("pleaseProvideTitle"));
      return;
    }

    if (!description) {
      alert(t("pleaseProvideDescription"));
      return;
    }

    if (!titleEs) {
      alert(t("pleaseProvideTitleEs"));
      return;
    }

    if (!descriptionEs) {
      alert(t("pleaseProvideDescriptionEs"));
      return;
    }

    const processedFiles: ProcessedFile[] = [];

    setUploadButtonBusy(button, true);

    for (const originalFile of Array.from(files)) {
      try {
        // HEIC/HEIF (Handyfotos) können nicht direkt komprimiert werden
        const compressibleFile = isHeicFile(originalFile)
          ? await convertHeicToJpeg(originalFile)
          : originalFile;

        // Bild komprimieren
        // FULL VERSION
        const fullImage = await imageCompression(compressibleFile, {
          maxWidthOrHeight: 1920,
          initialQuality: 0.8,
          useWebWorker: true,
        });

        // THUMBNAIL
        const thumbnail = await imageCompression(fullImage, {
          maxWidthOrHeight: 400,
          initialQuality: 0.7,
          useWebWorker: true,
        });

        console.log("Original:", originalFile.size / 1024 / 1024, "MB");
        console.log("Compressed:", fullImage.size / 1024 / 1024, "MB");
        console.log("Thumbnail:", thumbnail.size / 1024 / 1024, "MB");

        // 2️⃣ EXIF vom Original lesen (nicht vom komprimierten!)
        const exif = await exifr.parse(originalFile);
        let lat = exif?.latitude;
        let lng = exif?.longitude;

        // Fallback: exifr.parse liefert bei manchen Dateien (v.a. HEIC) keine
        // Koordinaten, obwohl welche vorhanden sind - der dedizierte GPS-Parser
        // kommt damit oft besser klar.
        if (lat == null || lng == null) {
          try {
            const gps = await exifr.gps(originalFile);
            if (gps) {
              lat = gps.latitude;
              lng = gps.longitude;
            }
          } catch (gpsError) {
            console.warn("GPS-Fallback fehlgeschlagen:", gpsError);
          }
        }

        const takenAt = exif?.DateTimeOriginal || new Date();

        processedFiles.push({
          fullImage,
          thumbnail,
          latitude: lat ?? null,
          longitude: lng ?? null,
          takenAt,
        });
      } catch (error) {
        console.error("Bildverarbeitung fehlgeschlagen:", error);
        handleError(error);
        setUploadButtonBusy(button, false);
        return;
      }
    }

    const gpsFiles = processedFiles.filter((f) => f.latitude && f.longitude);

    let avgLat: number;
    let avgLng: number;

    if (gpsFiles.length === 0) {
      // Handy-Betriebssysteme entfernen GPS-EXIF-Daten aus Fotos, die über eine
      // Website ausgewählt werden (Datenschutz) - deshalb Standort manuell auf
      // der Karte festlegen lassen, statt den Upload abzubrechen.
      setUploadModalVisible(false);
      const picked = await pickLocationOnMap();
      setUploadModalVisible(true);

      if (!picked) {
        setUploadButtonBusy(button, false);
        return;
      }

      avgLat = picked.lat;
      avgLng = picked.lng;
    } else {
      avgLat =
        gpsFiles.reduce((sum, f) => sum + f.latitude!, 0) / gpsFiles.length;
      avgLng =
        gpsFiles.reduce((sum, f) => sum + f.longitude!, 0) / gpsFiles.length;
    }

    const section = await determineSection(avgLat, avgLng);

    const earliestDate = processedFiles
      .map((f) => new Date(f.takenAt))
      .sort((a, b) => a.getTime() - b.getTime())[0];

    processedFiles.forEach((f) => {
      if (!f.latitude || !f.longitude) {
        f.latitude = avgLat;
        f.longitude = avgLng;
      }
    });

    // Transaktions-Tracking
    let entryId: string | null = null;
    const uploadedPaths: string[] = [];
    let uploadSucceeded = false;

    try {
      let completed = 0;
      const total = processedFiles.length;
      progressContainer.style.display = "block";
      updateProgress();

      function updateProgress() {
        const percent = Math.round((completed / total) * 100);
        progressBar.style.width = percent + "%";
        progressText.textContent = `${completed} von ${total} Bildern verarbeitet (${percent}%)`;
      }
      // Entry erstellen
      const { data: entry, error: entryError } = await supabase
        .from("entries")
        .insert({
          title,
          description,
          title_es: titleEs,
          description_es: descriptionEs,
          section,
          latitude: avgLat,
          longitude: avgLng,
          taken_at: earliestDate.toISOString(),
          user_id: user.id,
        })
        .select()
        .single();

      if (entryError) throw entryError;

      entryId = entry.id;

      // Bilder hochladen
      const results = await runWithConcurrencyLimit(
        processedFiles,
        4, // Limit
        async (fileData) => {
          const result = await processAndUploadImage(
            fileData,
            entryId!,
            user.id,
          );

          completed++;
          updateProgress();

          return result;
        },
      );

      uploadedPaths.push(...results.flat());
      uploadSucceeded = true;
    } catch (error) {
      console.error("Upload fehlgeschlagen:", error);

      // ROLLBACK
      if (uploadedPaths.length > 0) {
        await supabase.storage.from("travel-images").remove(uploadedPaths);
      }

      if (entryId) {
        await supabase.from("entries").delete().eq("id", entryId);
      }

      progressContainer.style.display = "none";

      handleError(error);
    }

    setUploadButtonBusy(button, false);

    if (uploadSucceeded) {
      // Formular zurücksetzen, Modal schließen und die neue Station sofort
      // auf der Karte sichtbar machen.
      titleEl.value = "";
      descriptionEl.value = "";
      titleEsEl.value = "";
      descriptionEsEl.value = "";
      input.value = "";
      progressContainer.style.display = "none";

      const fileInfo = document.getElementById("file-info") as HTMLElement | null;
      if (fileInfo) fileInfo.textContent = t("noFileSelected");

      setUploadModalVisible(false);

      // Alle anderen über die neue Station benachrichtigen (läuft im
      // Hintergrund, ein Fehler hier macht den Upload nicht ungültig)
      if (entryId) void notifyEntryPublished(entryId);

      if (isCountryCode(section) && section !== currentCountry) {
        selectCountry(section);
      } else {
        await refreshMarkers();
      }
    }
  });

  async function processAndUploadImage(
    fileData: ProcessedFile,
    entryId: string,
    userId: string,
  ): Promise<string[]> {
    const fileName = `${uuidv4()}.jpg`;

    const fullPath = `${entryId}/full/${fileName}`;
    const thumbPath = `${entryId}/thumb/${fileName}`;

    // Die Bilder ändern sich nach dem Upload nie - daher lange Cache-Dauer,
    // damit Browser und Supabase Smart-CDN sie speichern und nicht bei jedem
    // Öffnen der Galerie erneut ausgeliefert werden (Egress sparen).
    const uploadOptions = { cacheControl: "2592000" }; // 30 Tage

    // Upload Full
    const { error: fullError } = await supabase.storage
      .from("travel-images")
      .upload(fullPath, fileData.fullImage, uploadOptions);

    if (fullError) throw fullError;

    // Upload Thumb
    const { error: thumbError } = await supabase.storage
      .from("travel-images")
      .upload(thumbPath, fileData.thumbnail, uploadOptions);

    if (thumbError) throw thumbError;

    const { error: photoError } = await supabase.from("photos").insert({
      entry_id: entryId,
      image_url: fullPath,
      thumbnail_url: thumbPath,
      latitude: fileData.latitude,
      longitude: fileData.longitude,
      taken_at: fileData.takenAt,
      user_id: userId,
    });

    if (photoError) throw photoError;

    return [fullPath, thumbPath]; // Für Rollback
  }

  async function runWithConcurrencyLimit<T>(
    items: T[],
    limit: number,
    asyncFn: (item: T) => Promise<any>,
  ) {
    const results: any[] = [];
    const executing: Promise<any>[] = [];

    for (const item of items) {
      const p = asyncFn(item).then((result) => {
        executing.splice(executing.indexOf(p), 1);
        return result;
      });

      results.push(p);
      executing.push(p);

      if (executing.length >= limit) {
        await Promise.race(executing);
      }
    }

    return Promise.all(results);
  }
}
