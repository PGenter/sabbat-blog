export const SUPPORTED_LANGUAGES = ["german", "spanish"] as const;
export type Language = (typeof SUPPORTED_LANGUAGES)[number];

const translations = {
  german: {
    cancel: "Abbrechen",
    logout: "Logout",
    upload: "Upload",
    editMap: "Einträge bearbeiten",
    editGallery: "Galerie bearbeiten",
    invite: "Freunde einladen",
    languageToggleTitle: "Sprache wechseln",
    photoGallery: "Foto Galerie",
    map: "Karte",
    newUserInvite: "Freunde einladen",
    photoUpload: "Foto Upload",
    firstNamePlaceholder: "Vorname",
    lastNamePlaceholder: "Nachname",
    emailPlaceholder: "Email",
    inviteSend: "Einladung versenden",
    titlePlaceholder: "Gib einen Titel für die Etappe an...",
    descriptionPlaceholder: "Beschreibe, was wir erlebt haben...",
    titlePlaceholderDe: "Titel der Etappe (Deutsch)...",
    descriptionPlaceholderDe: "Beschreibung der Etappe (Deutsch)...",
    titlePlaceholderEs: "Título de la etapa (Español)...",
    descriptionPlaceholderEs: "Descripción de la etapa (Español)...",
    languageFieldGroupHint:
      "Fülle Titel und Beschreibung in einer Sprache aus und tippe auf „Übersetzen“. Die Übersetzung kannst du danach noch anpassen.",
    translateFields: "Übersetzen",
    translateFieldsTitle: "Ausgefüllte Felder automatisch in die andere Sprache übersetzen",
    translating: "Übersetze...",
    translateNothing: "Bitte fülle zuerst Titel oder Beschreibung in einer Sprache aus.",
    translateConfirmOverwrite: "Die Felder der anderen Sprache sind schon ausgefüllt. Sollen sie mit der neuen Übersetzung überschrieben werden?",
    translateError: "Übersetzung fehlgeschlagen.",
    commentTranslated: "Automatisch übersetzt",
    commentShowOriginal: "Original anzeigen",
    commentShowTranslation: "Übersetzung anzeigen",
    commentOriginalShown: "Original",
    pleaseProvideTitleEs: "Bitte gib einen spanischen Titel an",
    pleaseProvideDescriptionEs: "Bitte gib eine spanische Beschreibung ein",
    chooseImages: "Bilder auswählen",
    noFileSelected: "Kein Bild ausgewählt",
    fileSelectedSingle: "1 Datei ausgewählt",
    filesSelected: "Dateien ausgewählt",
    uploadStart: "Upload starten",
    uploadRunning: "Upload läuft...",
    loginRequired: "Login erforderlich!",
    noImagesSelected: "Keine Bilder ausgewählt",
    pleaseProvideTitle: "Bitte gib einen Titel an",
    pleaseProvideDescription: "Bitte gib eine Beschreibung ein",
    noGpsData: "Keines der Bilder enthält GPS-Daten.",
    mobileGpsHint: "Hinweis: Auf Mobilgeräten werden GPS-Standortdaten aus Datenschutzgründen oft automatisch aus Fotos entfernt. Falls keine Standortdaten gefunden werden, kannst du den Ort anschließend manuell auf der Karte markieren.",
    pickLocationHint: "Keine GPS-Daten gefunden. Bitte tippe auf die Karte, um den Standort dieser Fotos festzulegen.",
    adjustLocationHint: "Verschiebe den Marker bei Bedarf und bestätige mit \"Übernehmen\".",
    confirmLocation: "Übernehmen",
    hello: "Hallo",
    welcomeLine1: "schön, dass du hier bist! Auf dieser Seite kannst du uns auf unserer Reise begleiten.",
    welcomeLine2: "Die Marker auf der Karte zeigen die Stationen, die wir bislang besucht haben.",
    currentLocation: "Aktuell befinden wir uns in",
    noNewStations: "Es gibt aktuell leider keine neuen Stationen zu entdecken. Wir werden bald neue Bilder hochladen. Bis dahin kannst du unsere bisherigen Stationen noch einmal erkunden.",
    oneNewStation: "Es gibt noch <u>{count} Station</u>, die du noch nicht entdeckt hast.",
    manyNewStations: "Es gibt noch <u>{count} Stationen</u>, die du noch nicht entdeckt hast.",
    uploadLabel: "Upload",
    editHint: "Bearbeiten",
    editMarker: "Marker bearbeiten",
    changePosition: "Position ändern",
    movePositionHint: "Ziehe den Marker an die neue Position oder tippe auf die Karte und bestätige mit \"Übernehmen\".",
    positionOutsideCountries: "Diese Position liegt in keinem der Länder der Reise.",
    save: "Speichern",
    delete: "Löschen",
    confirmDeleteEntry: "Bist du sicher, dass du diesen Eintrag löschen möchtest? Diese Aktion kann nicht rückgängig gemacht werden.",
    entryDeleted: "Eintrag gelöscht",
    errorSaving: "Fehler beim Speichern: ",
    errorDeleting: "Fehler beim Löschen",
    photoNumber: "Bild",
    of: "von",
    editDescriptionPlaceholder: "Beschreibung bearbeiten...",
    saveDescription: "Beschreibung speichern",
    descriptionSaved: "Beschreibung gespeichert",
    confirmDeletePhoto: "Bist du sicher, dass du dieses Bild löschen möchtest?",
    errorDeletingPhoto: "Fehler beim Löschen des Bildes",
    errorSavingDescription: "Fehler beim Speichern der Beschreibung",
    comments: "Kommentare",
    commentsToggle: "Kommentarbereich öffnen",
    commentsActions: "Kommentaraktionen",
    commentPlaceholder: "Schreibe einen Kommentar...",
    addComment: "Kommentar senden",
    noCommentsYet: "Noch keine Kommentare",
    errorSavingComment: "Fehler beim Speichern des Kommentars",
    loginRequiredComment: "Bitte melde dich an, um zu kommentieren.",
    likePhoto: "Gefällt mir",
    puzzleTitle: "Foto-Puzzle",
    puzzleClose: "Schließen",
    puzzleAgain: "Nochmal",
    puzzleToggleHint: "Vorlage ein-/ausblenden",
    puzzleSolved: "Geschafft!",
    puzzleSolvedTime: "Du hast das Puzzle in {time} gelöst.",
    unlikePhoto: "Gefällt mir nicht mehr",
    likesCount: "Likes",
    loginRequiredLike: "Bitte melde dich an, um Fotos zu liken.",
    errorLike: "Der Like konnte nicht gespeichert werden.",
    reactionPickerTitle: "Reagieren",
    reactionAdd: "Reaktion hinzufügen",
    reactionChange: "Reaktion ändern",
    reactionRemove: "Reaktion entfernen",
    loginRequiredReaction: "Bitte melde dich an, um auf Kommentare zu reagieren.",
    errorReaction: "Die Reaktion konnte nicht gespeichert werden.",
    confirmDeleteComment: "Bist du sicher, dass du diesen Kommentar löschen möchtest?",
    errorDeletingComment: "Fehler beim Löschen des Kommentars",
    errorEditingComment: "Fehler beim Bearbeiten des Kommentars",
    commentAuthor: "Benutzer",
    anonymousUser: "Anonym",
    loginTitle: "Bitte melde dich an",
    loginButton: "Login",
    forgotPassword: "Passwort vergessen?",
    resetRequestTitle: "Passwort zurücksetzen",
    resetRequestButton: "Reset-Link senden",
    resetPasswordTitle: "Neues Passwort setzen",
    newPasswordPlaceholder: "Neues Passwort",
    confirmPasswordPlaceholder: "Neues Passwort bestätigen",
    passwordRuleLength: "Mindestens 8 Zeichen",
    passwordRuleLetter: "Mindestens ein Buchstabe",
    passwordRuleNumber: "Mindestens eine Zahl",
    passwordRuleSpecial: "Mindestens ein Sonderzeichen",
    passwordRuleMatch: "Passwörter stimmen überein",
    passwordRequirementsNotMet: "Bitte erfülle alle Passwort-Anforderungen.",
    resetLinkSent: "Reset-Link wurde gesendet! Bitte prüfe deine Email.",
    passwordSetSuccess: "Passwort erfolgreich gesetzt! Weiterleitung...",
    passwordPlaceholder: "Passwort",
    // Stationsliste
    entryListCountry: "Land",
    entryListFilterAll: "Alle",
    entryListFilterNew: "Neu",
    entryListFilterVisited: "Besucht",
    entryListEntriesOne: "{count} Station",
    entryListEntriesMany: "{count} Stationen",
    entryListHasNew: "Neu",
    entryListHasNewTitle: "Neue Stationen vorhanden",
    entryListNewest: "Neueste zuerst",
    entryListCreated: "Erstellt",
    entryListImages: "Bilder",
    entryListVisitors: "Besucher",
    entryListLikes: "Likes",
    newCommentsOne: "{count} neuer Kommentar",
    newCommentsMany: "{count} neue Kommentare",
    entryListStatusNew: "Neu",
    entryListStatusVisited: "Besucht",
    entryListEmpty: "Keine Stationen in dieser Ansicht",
    entryListToggle: "Stationsliste ein- oder ausklappen",
    entryListSelectCountry: "Land auswählen",
    // Start-Loader (erste Anzeige setzt das Inline-Skript in map.html)
    appLoading: "Karte wird geladen …",
    // Benachrichtigungen
    notifications: "Benachrichtigungen",
    notifyDevice: "Auf diesem Gerät",
    notifyDeviceOn: "Eingeschaltet",
    notifyDeviceOff: "Ausgeschaltet",
    notifyDenied:
      "Benachrichtigungen sind im Browser blockiert. Erlaube sie in den Website-Einstellungen und versuche es erneut.",
    notifyUnsupported: "Dieser Browser unterstützt keine Benachrichtigungen.",
    notifyIosInstall:
      "Auf iPhone und iPad: zuerst über Teilen → „Zum Home-Bildschirm“ hinzufügen und die App von dort öffnen.",
    notifyMissingKey: "Benachrichtigungen sind noch nicht eingerichtet.",
    notifyError: "Das hat nicht geklappt. Bitte versuche es erneut.",
    notifyKindsTitle: "Benachrichtige mich bei …",
    notifyNewEntry: "neuen Stationen",
    notifyNewComment: "neuen Kommentaren",
    notifyCommentReply: "weiteren Kommentaren zu Fotos, die ich kommentiert habe",
    notifyCommentReaction: "Reaktionen auf meine Kommentare",
    notifyFootnote:
      "Gilt für alle Geräte, auf denen du Benachrichtigungen eingeschaltet hast.",
    notifyPromptText:
      "Möchtest du über neue Stationen und Antworten benachrichtigt werden?",
    notifyPromptEnable: "Aktivieren",
    notifyPromptLater: "Nicht jetzt",
  },
  spanish: {
    cancel: "Cancelar",
    logout: "Cerrar sesión",
    upload: "Subir",
    editMap: "Editar entradas",
    editGallery: "Editar galería",
    invite: "Invitar amigos",
    languageToggleTitle: "Cambiar idioma",
    photoGallery: "Galería de fotos",
    map: "Mapa",
    newUserInvite: "Invitar amigos",
    photoUpload: "Subida de fotos",
    firstNamePlaceholder: "Nombre",
    lastNamePlaceholder: "Apellido",
    emailPlaceholder: "Correo electrónico",
    inviteSend: "Enviar invitación",
    titlePlaceholder: "Escribe un título para la etapa...",
    descriptionPlaceholder: "Describe lo que vivimos...",
    titlePlaceholderDe: "Titel der Etappe (Deutsch)...",
    descriptionPlaceholderDe: "Beschreibung der Etappe (Deutsch)...",
    titlePlaceholderEs: "Título de la etapa (Español)...",
    descriptionPlaceholderEs: "Descripción de la etapa (Español)...",
    languageFieldGroupHint:
      "Completa el título y la descripción en un idioma y pulsa «Traducir». Después puedes ajustar la traducción.",
    translateFields: "Traducir",
    translateFieldsTitle: "Traducir automáticamente los campos rellenados al otro idioma",
    translating: "Traduciendo...",
    translateNothing: "Primero completa el título o la descripción en un idioma.",
    translateConfirmOverwrite: "Los campos del otro idioma ya están rellenados. ¿Quieres sobrescribirlos con la nueva traducción?",
    translateError: "La traducción ha fallado.",
    commentTranslated: "Traducido automáticamente",
    commentShowOriginal: "Ver original",
    commentShowTranslation: "Ver traducción",
    commentOriginalShown: "Original",
    pleaseProvideTitleEs: "Por favor ingresa un título en español",
    pleaseProvideDescriptionEs: "Por favor ingresa una descripción en español",
    chooseImages: "Seleccionar imágenes",
    noFileSelected: "Ninguna imagen seleccionada",
    fileSelectedSingle: "1 imagen seleccionada",
    filesSelected: "imágenes seleccionadas",
    uploadStart: "Iniciar subida",
    uploadRunning: "Subiendo...",
    loginRequired: "¡Inicio de sesión requerido!",
    noImagesSelected: "No se seleccionaron imágenes",
    pleaseProvideTitle: "Por favor ingresa un título",
    pleaseProvideDescription: "Por favor ingresa una descripción",
    noGpsData: "Ninguna de las imágenes contiene datos GPS.",
    mobileGpsHint: "Aviso: en dispositivos móviles, los datos de ubicación GPS suelen eliminarse automáticamente de las fotos por motivos de privacidad. Si no se encuentran datos de ubicación, podrás marcar el lugar manualmente en el mapa.",
    pickLocationHint: "No se encontraron datos GPS. Por favor, toca el mapa para indicar la ubicación de estas fotos.",
    adjustLocationHint: "Mueve el marcador si es necesario y confirma con \"Aceptar\".",
    confirmLocation: "Aceptar",
    hello: "Hola",
    welcomeLine1: "¡qué bueno que estés aquí! En esta página puedes acompañarnos en nuestro viaje.",
    welcomeLine2: "Los marcadores en el mapa muestran las estaciones que hemos visitado hasta ahora.",
    currentLocation: "Actualmente nos encontramos en",
    noNewStations: "Actualmente no hay nuevas estaciones para descubrir. Pronto subiremos más fotos. Hasta entonces puedes explorar nuestras estaciones anteriores.",
    oneNewStation: "Todavía hay <u>{count} estación</u> que no has descubierto.",
    manyNewStations: "Todavía hay <u>{count} estaciones</u> que no has descubierto.",
    uploadLabel: "Subida",
    editHint: "Editar",
    editMarker: "Editar marcador",
    changePosition: "Cambiar posición",
    movePositionHint: "Arrastra el marcador a la nueva posición o toca el mapa y confirma con \"Aceptar\".",
    positionOutsideCountries: "Esta posición no está en ninguno de los países del viaje.",
    save: "Guardar",
    delete: "Eliminar",
    confirmDeleteEntry: "¿Estás seguro de que deseas eliminar esta entrada? Esta acción no se puede deshacer.",
    entryDeleted: "Entrada eliminada",
    errorSaving: "Error al guardar: ",
    errorDeleting: "Error al eliminar",
    photoNumber: "Foto",
    of: "de",
    editDescriptionPlaceholder: "Editar descripción...",
    saveDescription: "Guardar descripción",
    descriptionSaved: "Descripción guardada",
    confirmDeletePhoto: "¿Estás seguro de que deseas eliminar esta foto?",
    errorDeletingPhoto: "Error al eliminar la foto",
    errorSavingDescription: "Error al guardar la descripción",
    comments: "Comentarios",
    commentsToggle: "Abrir la sección de comentarios",
    commentsActions: "Acciones de comentarios",
    commentPlaceholder: "Escribe un comentario...",
    addComment: "Enviar comentario",
    noCommentsYet: "Aún no hay comentarios",
    errorSavingComment: "Error al guardar el comentario",
    loginRequiredComment: "Por favor inicia sesión para comentar.",
    likePhoto: "Me gusta",
    puzzleTitle: "Puzle de foto",
    puzzleClose: "Cerrar",
    puzzleAgain: "Otra vez",
    puzzleToggleHint: "Mostrar/ocultar la imagen de guía",
    puzzleSolved: "¡Lo lograste!",
    puzzleSolvedTime: "Has resuelto el puzle en {time}.",
    unlikePhoto: "Ya no me gusta",
    likesCount: "Me gusta",
    loginRequiredLike: "Por favor inicia sesión para dar me gusta a las fotos.",
    errorLike: "No se pudo guardar el me gusta.",
    reactionPickerTitle: "Reaccionar",
    reactionAdd: "Añadir reacción",
    reactionChange: "Cambiar reacción",
    reactionRemove: "Quitar reacción",
    loginRequiredReaction: "Por favor inicia sesión para reaccionar a los comentarios.",
    errorReaction: "No se pudo guardar la reacción.",
    confirmDeleteComment: "¿Estás seguro de que deseas eliminar este comentario?",
    errorDeletingComment: "Error al eliminar el comentario",
    errorEditingComment: "Error al editar el comentario",
    commentAuthor: "Usuario",
    anonymousUser: "Anónimo",
    loginTitle: "Por favor inicia sesión",
    loginButton: "Iniciar sesión",
    forgotPassword: "¿Olvidaste tu contraseña?",
    resetRequestTitle: "Restablecer contraseña",
    resetRequestButton: "Enviar enlace de restablecimiento",
    resetPasswordTitle: "Establecer nueva contraseña",
    newPasswordPlaceholder: "Nueva contraseña",
    confirmPasswordPlaceholder: "Confirmar nueva contraseña",
    passwordRuleLength: "Al menos 8 caracteres",
    passwordRuleLetter: "Al menos una letra",
    passwordRuleNumber: "Al menos un número",
    passwordRuleSpecial: "Al menos un carácter especial",
    passwordRuleMatch: "Las contraseñas coinciden",
    passwordRequirementsNotMet: "Por favor cumple todos los requisitos de la contraseña.",
    resetLinkSent: "¡Enlace de restablecimiento enviado! Por favor revisa tu correo.",
    passwordSetSuccess: "¡Contraseña establecida correctamente! Redirigiendo...",
    passwordPlaceholder: "Contraseña",
    // Stationsliste
    entryListCountry: "País",
    entryListFilterAll: "Todas",
    entryListFilterNew: "Nuevas",
    entryListFilterVisited: "Visitadas",
    entryListEntriesOne: "{count} estación",
    entryListEntriesMany: "{count} estaciones",
    entryListHasNew: "Nuevo",
    entryListHasNewTitle: "Hay estaciones nuevas",
    entryListNewest: "Más recientes primero",
    entryListCreated: "Creada",
    entryListImages: "Imágenes",
    entryListVisitors: "Visitantes",
    entryListLikes: "Me gusta",
    newCommentsOne: "{count} comentario nuevo",
    newCommentsMany: "{count} comentarios nuevos",
    entryListStatusNew: "Nueva",
    entryListStatusVisited: "Visitada",
    entryListEmpty: "No hay estaciones en esta vista",
    entryListToggle: "Mostrar u ocultar la lista de estaciones",
    entryListSelectCountry: "Elegir país",
    // Start-Loader (erste Anzeige setzt das Inline-Skript in map.html)
    appLoading: "Cargando el mapa …",
    // Notificaciones
    notifications: "Notificaciones",
    notifyDevice: "En este dispositivo",
    notifyDeviceOn: "Activadas",
    notifyDeviceOff: "Desactivadas",
    notifyDenied:
      "Las notificaciones están bloqueadas en el navegador. Permítelas en la configuración del sitio e inténtalo de nuevo.",
    notifyUnsupported: "Este navegador no admite notificaciones.",
    notifyIosInstall:
      "En iPhone y iPad: primero añade la página con Compartir → «Añadir a pantalla de inicio» y ábrela desde allí.",
    notifyMissingKey: "Las notificaciones aún no están configuradas.",
    notifyError: "No ha funcionado. Inténtalo de nuevo.",
    notifyKindsTitle: "Avísame de …",
    notifyNewEntry: "nuevas estaciones",
    notifyNewComment: "nuevos comentarios",
    notifyCommentReply: "más comentarios en fotos que he comentado",
    notifyCommentReaction: "reacciones a mis comentarios",
    notifyFootnote:
      "Se aplica a todos los dispositivos en los que hayas activado las notificaciones.",
    notifyPromptText:
      "¿Quieres recibir avisos de nuevas estaciones y respuestas?",
    notifyPromptEnable: "Activar",
    notifyPromptLater: "Ahora no",
  },
} as const;

const LANGUAGE_STORAGE_KEY = "sabbat-blog-language";

function getInitialLanguage(): Language {
  if (typeof window !== "undefined") {
    const storedLanguage = getStoredLanguage();
    if (storedLanguage) return storedLanguage;

    const browserLanguage = navigator.language?.slice(0, 2).toLowerCase();
    if (browserLanguage === "de") return "german";
    if (browserLanguage === "es") return "spanish";
  }

  return "german";
}

let currentLanguage: Language = getInitialLanguage();

function isSupportedLanguage(value: unknown): value is Language {
  return typeof value === "string" && SUPPORTED_LANGUAGES.includes(value as Language);
}

export function getStoredLanguage(): Language | null {
  if (typeof window === "undefined") return null;
  const stored = localStorage.getItem(LANGUAGE_STORAGE_KEY);
  return isSupportedLanguage(stored) ? stored : null;
}

export function setLanguage(language: Language) {
  currentLanguage = language;
  document.documentElement.lang = getLanguageCode(language);
  if (typeof window !== "undefined") {
    localStorage.setItem(LANGUAGE_STORAGE_KEY, language);
  }
}

export function getCurrentLanguage(): Language {
  return currentLanguage;
}

export function t<Key extends keyof typeof translations["german"]>(key: Key): string {
  const dictionary = translations[currentLanguage] as Record<string, string>;
  return dictionary[key] ?? translations.german[key];
}

type TranslationKey = keyof (typeof translations)["german"];

// Text mit Anzahl: wählt Singular- oder Pluralschlüssel und setzt {count} ein.
export function tCount(
  oneKey: TranslationKey,
  manyKey: TranslationKey,
  count: number,
): string {
  return t(count === 1 ? oneKey : manyKey).replace("{count}", String(count));
}

type LocalizableEntry = {
  title?: string | null;
  description?: string | null;
  title_es?: string | null;
  description_es?: string | null;
};

// Wählt Titel bzw. Beschreibung eines Eintrags in der aktuell aktiven Sprache
// aus. Fehlt der spanische Text (Altbestand), wird auf den deutschen Text
// zurückgefallen.
export function localizeEntryField(
  entry: LocalizableEntry | null | undefined,
  field: "title" | "description",
): string {
  if (!entry) return "";
  if (currentLanguage === "spanish") {
    return entry[`${field}_es`] || entry[field] || "";
  }
  return entry[field] || "";
}

// Liefert den Spaltennamen, in den ein bearbeiteter Text je nach aktiver Sprache
// geschrieben werden muss.
export function localizedEntryColumn(
  field: "title" | "description",
): "title" | "description" | "title_es" | "description_es" {
  return currentLanguage === "spanish"
    ? (`${field}_es` as "title_es" | "description_es")
    : field;
}

export function getLanguageFlag(language: Language) {
  return language === "german"
    ? "/assets/lang/de-20.png"
    : "/assets/lang/es-20.png";
}

export function getLanguageFlagSet(language: Language) {
  return language === "german"
    ? "/assets/lang/de-40.png"
    : "/assets/lang/es-40.png";
}

export function getLanguageCode(language: Language) {
  return language === "german" ? "de-DE" : "es-ES";
}

export function formatCountText(count: number): string {
  if (currentLanguage === "german") {
    if (count === 1) return translations.german.oneNewStation.replace("{count}", String(count));
    return translations.german.manyNewStations.replace("{count}", String(count));
  }
  if (count === 1) return translations.spanish.oneNewStation.replace("{count}", String(count));
  return translations.spanish.manyNewStations.replace("{count}", String(count));
}
