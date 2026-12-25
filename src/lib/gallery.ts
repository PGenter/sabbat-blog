import { getCountryName } from "./geo";
import {
  t,
  getLanguageCode,
  getCurrentLanguage,
  localizeEntryField,
  localizedEntryColumn,
} from "./i18n";
import {
  adjustEntryLikes,
  currentCountry,
  isEditMode,
  refreshNewCommentCounts,
} from "./map";
import { getUser, supabase } from "./supabase";
import {
  forgetCommentTranslation,
  requestCommentTranslations,
} from "./translate";
import { attachPuzzleTapTrigger, isPuzzleOpen } from "./puzzle";
import type { User } from "@supabase/supabase-js";
import Swiper from "swiper";
import { Navigation, Pagination, Thumbs, Zoom } from "swiper/modules";
import "swiper/css";
import "swiper/css/navigation";
import "swiper/css/pagination";
import "swiper/css/zoom";
// import "swiper/css/effect-coverflow";

export let currentGalleryEntryId: string | null = null;
export let currentGalleryTitle: string | null = null;
export let currentGalleryDescription: string | null = null;
let isImageFullscreen = false;
// Zeitpunkte der letzten Umschaltungen per Klick aufs Foto (für das Puzzle)
let fullscreenToggleTimes: number[] = [];

let currentGalleryPhotoId: string | null = null;
let activeCommentElements: CommentActionElements | null = null;
let activeCommentUser: Awaited<ReturnType<typeof getUser>> = null;
let activeCommentIsAdmin = false;
let swiper: Swiper | null = null;
let thumbsSwiper: Swiper | null = null;

// Likes der Fotos der aktuell geöffneten Galerie (photo_id -> Zustand)
type PhotoLikeState = { count: number; liked: boolean; pending: boolean };
const photoLikes = new Map<string, PhotoLikeState>();

type GalleryComment = {
  id: string;
  photo_id: string;
  content: string;
  user_id: string | null;
  author_name?: string | null;
  author_email?: string | null;
  created_at: string;
  // Automatische Übersetzung (supabase/snippets/comment-translations.sql)
  content_lang?: string | null;
  content_translated?: string | null;
};

type GalleryUser = Awaited<ReturnType<typeof getUser>>;

type CommentActionElements = {
  commentsList: HTMLUListElement;
  emptyState: HTMLDivElement;
  // countBadge: HTMLSpanElement;
  commentInput: HTMLTextAreaElement;
  submitCommentButton: HTMLButtonElement;
  commentsToggle: HTMLButtonElement;
};
// type LayoutState = { comments: number };

// nextDom!.onclick = () => swiper?.slideNext();
// prevDom!.onclick = () => swiper?.slidePrev();

document.body.addEventListener("keydown", (event) => {
  const key = event.key;
  if (!isEditMode && swiper) {
    const target = event.target as HTMLElement | null;
    if (target?.closest("input, textarea, select, [contenteditable='true']"))
      return;

    switch (key) {
      case "ArrowLeft":
        swiper.slidePrev();
        // showSlider("prev");
        break;
      case "ArrowRight":
        swiper.slideNext();
        // showSlider("next");
        break;
    }
  }
});

function toggleImageFullscreen(force?: boolean) {
  const gallery = document.getElementById("photo-gallery");
  if (!gallery) return;

  swiper?.zoom?.out();
  isImageFullscreen = force ?? !isImageFullscreen;
  gallery.classList.toggle("image-fullscreen", isImageFullscreen);
  updateLikeButtonInsets();
}

/* ==========================================================================
   Likes
   ========================================================================== */

function getLikeState(photoId: string): PhotoLikeState {
  let state = photoLikes.get(photoId);
  if (!state) {
    state = { count: 0, liked: false, pending: false };
    photoLikes.set(photoId, state);
  }
  return state;
}

async function loadLikesForPhotos(photoIds: string[], userId: string | null) {
  photoLikes.clear();
  photoIds.forEach((id) => getLikeState(id));
  if (photoIds.length === 0) return;

  const { data, error } = await supabase
    .from("photo_likes")
    .select("photo_id, user_id")
    .in("photo_id", photoIds);

  if (error) {
    console.error("Error loading likes:", error);
    return;
  }

  data?.forEach((like: { photo_id: string; user_id: string }) => {
    const state = getLikeState(String(like.photo_id));
    state.count += 1;
    if (userId && like.user_id === userId) state.liked = true;
  });
}

function createLikeButton(photoId: string) {
  const button = document.createElement("button");
  button.type = "button";
  // swiper-no-swiping: ein Tipp aufs Herz startet kein Wischen
  button.className = "photo-like-button swiper-no-swiping";
  button.dataset.photoId = photoId;

  const icon = document.createElement("i");
  icon.setAttribute("aria-hidden", "true");
  const count = document.createElement("span");
  count.className = "photo-like-count";
  button.append(icon, count);

  button.addEventListener("click", (event) => {
    event.stopPropagation();
    void togglePhotoLike(photoId);
  });

  renderLikeButton(button);
  return button;
}

function renderLikeButton(button: HTMLButtonElement) {
  const state = getLikeState(button.dataset.photoId!);
  const icon = button.querySelector("i")!;
  const count = button.querySelector(".photo-like-count")!;
  const label = state.liked ? t("unlikePhoto") : t("likePhoto");

  button.classList.toggle("is-liked", state.liked);
  button.setAttribute("aria-pressed", String(state.liked));
  button.setAttribute("aria-label", `${label} (${state.count} ${t("likesCount")})`);
  button.title = label;
  icon.className = `bi ${state.liked ? "bi-heart-fill" : "bi-heart"}`;
  count.textContent = state.count > 0 ? String(state.count) : "";
}

function renderLikeButtons(photoId: string) {
  document
    .querySelectorAll<HTMLButtonElement>(
      `.photo-like-button[data-photo-id="${photoId}"]`,
    )
    .forEach(renderLikeButton);
}

async function togglePhotoLike(photoId: string) {
  const user = await getUser();
  if (!user) {
    alert(t("loginRequiredLike"));
    return;
  }

  const state = getLikeState(photoId);
  if (state.pending) return;

  const entryId = currentGalleryEntryId;
  const wasLiked = state.liked;
  const delta = wasLiked ? -1 : 1;

  // sofort anzeigen, bei einem Fehler zurücknehmen
  state.pending = true;
  state.liked = !wasLiked;
  state.count = Math.max(0, state.count + delta);
  renderLikeButtons(photoId);
  if (entryId) adjustEntryLikes(entryId, delta);

  const { error } = wasLiked
    ? await supabase
        .from("photo_likes")
        .delete()
        .eq("photo_id", photoId)
        .eq("user_id", user.id)
    : await supabase
        .from("photo_likes")
        .insert({ photo_id: photoId, user_id: user.id });

  state.pending = false;

  if (error) {
    console.error("Error saving like:", error);
    state.liked = wasLiked;
    state.count = Math.max(0, state.count - delta);
    renderLikeButtons(photoId);
    if (entryId) adjustEntryLikes(entryId, -delta);
    alert(t("errorLike"));
  }
}

// Im Vollbild wird das Foto mit object-fit: contain eingepasst. Damit das Herz
// trotzdem unten rechts IM Bild sitzt (und nicht im schwarzen Rand), wird der
// Abstand des sichtbaren Bilds zum Slide-Rand als CSS-Variable gesetzt.
// In der normalen Galerie füllt das Bild den Slide (cover), dort bleibt 0.
// Die Breite kommt vom Swiper-Container (ein Slide pro Ansicht): Swiper passt
// die Slide-Breiten erst verzögert an, der Container stimmt dagegen sofort.
function updateLikeButtonInsets() {
  const container = document.querySelector<HTMLElement>(".my-swiper");
  document
    .querySelectorAll<HTMLElement>(".my-swiper .swiper-slide")
    .forEach((slide) => {
      const img = slide.querySelector("img");
      let insetX = 0;
      let insetY = 0;

      if (isImageFullscreen && img?.naturalWidth && img.naturalHeight) {
        const width = container?.clientWidth ?? slide.clientWidth;
        const height = slide.clientHeight;
        const scale = Math.min(
          width / img.naturalWidth,
          height / img.naturalHeight,
        );
        insetX = Math.max(0, (width - img.naturalWidth * scale) / 2);
        insetY = Math.max(0, (height - img.naturalHeight * scale) / 2);
      }

      slide.style.setProperty("--like-inset-x", `${insetX}px`);
      slide.style.setProperty("--like-inset-y", `${insetY}px`);
    });
}


// Setzt die Bildquelle und fängt Ladefehler (z.B. abgelaufene/fehlende
// signierte URL) ab, damit statt des rohen alt-Texts eine dezente
// Platzhalter-Markierung statt des Fotos erscheint.
function bindPhotoImage(
  img: HTMLImageElement,
  brokenStateContainer: HTMLElement,
  src: string | null,
  photoId: string,
) {
  if (!src) {
    console.warn(`No usable image URL for photo ${photoId}`);
    brokenStateContainer.classList.add("item-img-broken");
    return;
  }

  img.decoding = "async";
  img.addEventListener(
    "error",
    () => {
      console.warn(
        `Gallery image failed to load for photo ${photoId}:`,
        img.src,
      );
      brokenStateContainer.classList.add("item-img-broken");
    },
    { once: true },
  );

  img.src = src;
}

// Nur das aktuell sichtbare Karussell-Bild und einige Nachbarn (per
// DOM-Reihenfolge vorne bzw. hinten) tatsächlich laden.
// const CAROUSEL_PRELOAD_AHEAD = 4;
// const CAROUSEL_PRELOAD_BEHIND = 2;

// function loadCarouselWindow() {
//   const load = (item: HTMLElement | undefined) => {
//     const img = item?.querySelector("img") as HTMLImageElement | null;
//     if (img?.dataset.src) {
//       img.src = img.dataset.src;
//       delete img.dataset.src;
//     }
//   };

//   const loadWindow = (items: NodeListOf<HTMLElement>) => {
//     if (items.length === 0) return;

//     const ahead = Math.min(CAROUSEL_PRELOAD_AHEAD, items.length);
//     for (let i = 0; i < ahead; i++) load(items[i]);

//     const behind = Math.min(CAROUSEL_PRELOAD_BEHIND, items.length - ahead);
//     for (let i = 0; i < behind; i++) load(items[items.length - 1 - i]);
//   };

//   loadWindow(
//     document.querySelectorAll<HTMLElement>(
//       ".gallery-container .carousel-gallery .item",
//     ),
//   );
//   if (!getIsMobile()) {
//     loadWindow(
//       document.querySelectorAll<HTMLElement>(
//         ".gallery-container .thumbnail-gallery .item",
//       ),
//     );
//   }
// }

function getCommentAuthorName(user: GalleryUser) {
  const firstName = user?.user_metadata?.first_name?.trim() ?? "";
  const lastName = user?.user_metadata?.last_name?.trim() ?? "";
  const fullName = [firstName, lastName].filter(Boolean).join(" ");
  return fullName || user?.email || t("anonymousUser");
}

function getCommentDisplayName(
  comment: GalleryComment,
  currentUser: GalleryUser,
) {
  if (comment.author_name) return comment.author_name;
  if (currentUser?.id && comment.user_id === currentUser.id) {
    return getCommentAuthorName(currentUser);
  }
  return comment.author_email || t("commentAuthor");
}

function formatCommentDate(value: string) {
  return new Date(value).toLocaleString(getLanguageCode(getCurrentLanguage()), {
    dateStyle: "medium",
    timeStyle: "short",
  });
}

function canEditComment(comment: GalleryComment, currentUser: GalleryUser) {
  if (!currentUser) return false;
  return (
    activeCommentIsAdmin ||
    (!!currentUser?.id && comment.user_id === currentUser.id)
  );
}

function getActivePhotoIdFromGallery() {
  const activeSlide = swiper?.slides[swiper.activeIndex] as
    | HTMLElement
    | undefined;
  return activeSlide?.dataset.photoId ?? currentGalleryPhotoId ?? null;
  // const activeItem = document.querySelector(
  //   ".gallery-container .carousel-gallery .item[data-photo-id]",
  // ) as HTMLElement | null;

  // return activeItem?.dataset.photoId ?? currentGalleryPhotoId ?? null;
}

/* ==========================================================================
   Kommentare laden
   Beim Öffnen der Galerie werden die Kommentare (und deren Reaktionen) ALLER
   Fotos des Eintrags in einer Abfrage geladen, parallel zu Fotos und Likes.
   Beim Blättern wird nur noch aus diesem Zwischenspeicher gezeichnet:
   synchron, ohne Netzwerk-Wartezeit und ohne dass eine langsamere Antwort
   eines vorher angezeigten Fotos die aktuelle Liste überschreiben kann.
   Nachgeladen wird nur noch nach eigenen Änderungen (neu, gelöscht).
   ========================================================================== */

const COMMENT_COLUMNS_BASE =
  "id, photo_id, content, user_id, author_name, author_email, created_at";
const COMMENT_COLUMNS = `${COMMENT_COLUMNS_BASE}, content_lang, content_translated`;
// Fehlen die Übersetzungsspalten noch (SQL-Snippet nicht ausgeführt), wird
// ohne sie geladen, damit die Kommentare trotzdem funktionieren
let translationColumnsAvailable = true;
// Obergrenze für IDs in einem .in()-Filter (die Liste landet in der URL)
const IN_FILTER_CHUNK_SIZE = 100;

// Kommentare der Fotos der aktuell geöffneten Galerie (photo_id -> Kommentare,
// neueste zuerst)
const photoComments = new Map<string, GalleryComment[]>();
// Vorladen der Kommentare der aktuell geöffneten Galerie
let commentsPrefetch: Promise<void> | null = null;
// Wird bei jedem Öffnen einer Galerie erhöht; Antworten mit älterer Nummer
// gehören zu einer bereits verlassenen Galerie und werden verworfen.
let galleryLoadId = 0;
// Letzte Einzelanfrage je Foto (nur deren Antwort zählt)
const commentRequestIds = new Map<string, number>();
let commentRequestCounter = 0;

function chunk<T>(items: T[], size: number) {
  const chunks: T[][] = [];
  for (let i = 0; i < items.length; i += size) {
    chunks.push(items.slice(i, i + size));
  }
  return chunks;
}

function queryComments(photoIds: string[]) {
  const columns = translationColumnsAvailable
    ? COMMENT_COLUMNS
    : COMMENT_COLUMNS_BASE;
  return Promise.all(
    chunk(photoIds, IN_FILTER_CHUNK_SIZE).map((ids) =>
      supabase
        .from("comments")
        .select(columns)
        .in("photo_id", ids)
        .order("created_at", { ascending: false }),
    ),
  );
}

async function fetchCommentsWithReactions(photoIds: string[]) {
  let commentResults = await queryComments(photoIds);

  const missingColumn = commentResults.find(
    (result) =>
      result.error?.code === "42703" ||
      /content_(lang|translated)/.test(result.error?.message ?? ""),
  );
  if (missingColumn && translationColumnsAvailable) {
    console.warn(
      "Übersetzungsspalten fehlen (comment-translations.sql ausführen)",
    );
    translationColumnsAvailable = false;
    commentResults = await queryComments(photoIds);
  }

  const failed = commentResults.find((result) => result.error);
  if (failed) {
    console.error("Error loading comments:", failed.error);
    return null;
  }

  const comments = commentResults.flatMap(
    (result) => (result.data ?? []) as unknown as GalleryComment[],
  );
  const reactions = await fetchReactionsForComments(
    comments.map((comment) => String(comment.id)),
  );
  return { comments, reactions };
}

// Setzt die Galerie-Kommentare zurück; muss vor dem Laden einer neuen
// Galerie aufgerufen werden. Liefert die Nummer des neuen Ladevorgangs.
function resetGalleryComments() {
  galleryLoadId += 1;
  photoComments.clear();
  commentReactions.clear();
  commentRequestIds.clear();
  commentsPrefetch = null;
  currentGalleryPhotoId = null;

  // Keine Kommentare der vorher geöffneten Galerie stehen lassen
  if (activeCommentElements) {
    activeCommentElements.commentsList.replaceChildren();
    activeCommentElements.emptyState.hidden = true;
  }
  return galleryLoadId;
}

function prefetchCommentsForGallery(photoIds: string[], loadId: number) {
  commentsPrefetch = (async () => {
    if (photoIds.length === 0) return;
    const result = await fetchCommentsWithReactions(photoIds);
    if (!result || loadId !== galleryLoadId) return;

    const byPhoto = new Map<string, GalleryComment[]>(
      photoIds.map((id) => [id, []]),
    );
    result.comments.forEach((comment) => {
      byPhoto.get(String(comment.photo_id))?.push(comment);
    });

    byPhoto.forEach((comments, photoId) => {
      // Ein Foto, das inzwischen einzeln (neuer) geladen wurde, behalten
      if (commentRequestIds.has(photoId)) return;
      photoComments.set(photoId, comments);
      applyReactions(comments, result.reactions);
    });

    void translateMissingComments(result.comments, loadId);
  })();
  return commentsPrefetch;
}

// Kommentare ohne Übersetzung (neu, Übersetzung fehlgeschlagen, Altbestand)
// übersetzen lassen und die betroffenen Fotos danach neu laden
async function translateMissingComments(
  comments: GalleryComment[],
  loadId: number,
) {
  if (!translationColumnsAvailable || !activeCommentUser) return;
  const missing = comments.filter((comment) => !comment.content_lang);
  if (missing.length === 0) return;

  const translated = await requestCommentTranslations(
    missing.map((comment) => comment.id),
  );
  if (!translated || loadId !== galleryLoadId) return;

  const photoIds = new Set(missing.map((comment) => String(comment.photo_id)));
  for (const photoId of photoIds) {
    const loaded = await reloadCommentsForPhoto(photoId);
    if (loaded && getActivePhotoIdFromGallery() === photoId) {
      renderComments(photoComments.get(photoId)!);
    }
  }
}

// Lädt die Kommentare eines Fotos neu (z.B. nach Neu/Löschen). Liefert false,
// wenn die Antwort fehlerhaft oder inzwischen veraltet ist.
async function reloadCommentsForPhoto(photoId: string) {
  const loadId = galleryLoadId;
  const requestId = ++commentRequestCounter;
  commentRequestIds.set(photoId, requestId);

  const result = await fetchCommentsWithReactions([photoId]);
  if (
    !result ||
    loadId !== galleryLoadId ||
    commentRequestIds.get(photoId) !== requestId
  ) {
    return false;
  }

  photoComments.set(photoId, result.comments);
  applyReactions(result.comments, result.reactions);
  return true;
}

async function ensureCommentsLoaded(photoId: string) {
  if (commentsPrefetch) await commentsPrefetch;
  if (!photoComments.has(photoId)) await reloadCommentsForPhoto(photoId);
}

// Zeigt die Kommentare des aktiven Fotos. Liegen sie (wie nach dem Vorladen
// üblich) schon vor, geschieht das sofort; sonst wird die Liste geleert und
// nach dem Laden gezeichnet, sofern das Foto dann noch aktiv ist.
function showCommentsForActivePhoto() {
  const photoId = getActivePhotoIdFromGallery();
  if (!photoId || !activeCommentElements) return;

  currentGalleryPhotoId = photoId;
  const cached = photoComments.get(photoId);
  if (cached) {
    renderComments(cached);
    return;
  }

  activeCommentElements.commentsList.replaceChildren();
  activeCommentElements.emptyState.hidden = true;

  const loadId = galleryLoadId;
  void ensureCommentsLoaded(photoId).then(() => {
    if (loadId !== galleryLoadId) return;
    if (getActivePhotoIdFromGallery() !== photoId) return;
    const comments = photoComments.get(photoId);
    if (comments) renderComments(comments);
  });
}

async function refreshCommentsForActivePhoto() {
  const photoId = getActivePhotoIdFromGallery();
  if (!photoId) return;

  const loaded = await reloadCommentsForPhoto(photoId);
  if (!loaded || getActivePhotoIdFromGallery() !== photoId) return;
  renderComments(photoComments.get(photoId)!);
}

// Zeichnet die Kommentarliste neu (synchron, ersetzt den bisherigen Inhalt
// vollständig, kann also nichts doppelt anhängen).
function renderComments(comments: GalleryComment[]) {
  if (!activeCommentElements) return;
  const { commentsList, emptyState } = activeCommentElements;
  const currentUser = activeCommentUser;

  commentsList.replaceChildren();
  emptyState.hidden = comments.length > 0;
  if (comments.length === 0) return;

  // Administratoren/Superuser: angezeigte Kommentare gelten als gelesen
  if (activeCommentIsAdmin && currentUser) {
    void markCommentsRead(comments, currentUser.id);
  }

  comments.forEach((comment: GalleryComment) => {
    const item = document.createElement("li");
    item.className = "comment-item";
    if (currentUser?.id && comment.user_id === currentUser.id) {
      item.classList.add("comment-item--own");
    }

    const meta = document.createElement("div");
    meta.className = "comment-meta";
    const tail = document.createElement("div");
    tail.className = "comment-tail";
    const author = document.createElement("strong");
    const isEditable = canEditComment(comment, currentUser);
    author.textContent = getCommentDisplayName(comment, currentUser);
    const seperator = document.createElement("span");
    seperator.textContent = "-";
    const date = document.createElement("span");
    date.textContent = formatCommentDate(comment.created_at);
    meta.appendChild(tail);
    tail.appendChild(author);
    tail.appendChild(seperator);
    tail.appendChild(date);

    const contentContainer = document.createElement("div");
    contentContainer.className = "comment-content";
    const text = document.createElement("div");
    text.className = "comment-text";
    contentContainer.appendChild(text);
    const translationNote = renderCommentText(
      comment,
      text,
      !!currentUser?.id && comment.user_id === currentUser.id,
    );
    if (translationNote) contentContainer.appendChild(translationNote);

    let editableInput: HTMLInputElement | null = null;

    if (isEditable) {
      editableInput = renderEditComment(
        item,
        editableInput,
        comment,
        currentUser,
        text,
        contentContainer,
        meta,
      );
    }

    const footer = document.createElement("div");
    footer.className = "comment-footer";
    footer.appendChild(createReactionBadge(String(comment.id)));

    item.appendChild(meta);
    item.appendChild(contentContainer);
    item.appendChild(footer);
    commentsList.appendChild(item);
  });
}

/* ==========================================================================
   Übersetzte Kommentare
   Jeder sieht fremde Kommentare in seiner Sprache; übersetzte sind mit
   "Automatisch übersetzt · Original anzeigen" gekennzeichnet. Eigene
   Kommentare erscheinen im Original, mit "Übersetzung anzeigen".
   ========================================================================== */

// Kommentare, bei denen die Person umgeschaltet hat (bleibt beim Blättern)
const commentViewToggled = new Set<string>();

function readerLang(): "de" | "es" {
  return getCurrentLanguage() === "spanish" ? "es" : "de";
}

// Sprache der gespeicherten Übersetzung (siehe commentTargetLang in der
// Edge Function): Spanisches wird ins Deutsche übersetzt, alles andere ins
// Spanische
function commentTranslationLang(comment: GalleryComment) {
  return comment.content_lang === "es" ? "de" : "es";
}

// Setzt den angezeigten Text und liefert ggf. die Zeile mit dem Hinweis und
// dem Umschalter
function renderCommentText(
  comment: GalleryComment,
  text: HTMLElement,
  isOwn: boolean,
): HTMLElement | null {
  const translation = comment.content_translated?.trim();
  const reader = readerLang();
  const canSwitch =
    !!translation &&
    !!comment.content_lang &&
    (isOwn ||
      (comment.content_lang !== reader &&
        commentTranslationLang(comment) === reader));

  if (!canSwitch) {
    text.textContent = comment.content;
    return null;
  }

  const id = String(comment.id);
  const note = document.createElement("div");
  note.className = "comment-translation";

  const update = () => {
    // Fremde Kommentare standardmäßig übersetzt, eigene im Original
    const showTranslation = isOwn
      ? commentViewToggled.has(id)
      : !commentViewToggled.has(id);
    text.textContent = showTranslation ? translation! : comment.content;
    text.lang = showTranslation
      ? commentTranslationLang(comment)
      : (comment.content_lang ?? "");
    note.replaceChildren();

    const icon = document.createElement("i");
    icon.className = "bi bi-translate";
    icon.setAttribute("aria-hidden", "true");
    const label = document.createElement("span");
    label.textContent = showTranslation
      ? t("commentTranslated")
      : t("commentOriginalShown");
    const dot = document.createElement("span");
    dot.textContent = "·";
    dot.setAttribute("aria-hidden", "true");
    const toggle = document.createElement("button");
    toggle.type = "button";
    toggle.className = "comment-translation-toggle";
    toggle.textContent = showTranslation
      ? t("commentShowOriginal")
      : t("commentShowTranslation");
    toggle.addEventListener("click", () => {
      if (commentViewToggled.has(id)) commentViewToggled.delete(id);
      else commentViewToggled.add(id);
      update();
    });

    // Eigener Kommentar im Original: nur der Umschalter, ohne Hinweis
    if (isOwn && !showTranslation) {
      note.append(icon, toggle);
    } else {
      note.append(icon, label, dot, toggle);
    }
  };

  update();
  return note;
}

// Bereits in dieser Sitzung als gelesen gespeicherte Kommentare (spart
// wiederholte Anfragen beim Hin- und Herblättern)
const commentsMarkedRead = new Set<string>();

async function markCommentsRead(comments: GalleryComment[], userId: string) {
  const unread = comments.filter(
    (comment) =>
      comment.user_id !== userId && !commentsMarkedRead.has(String(comment.id)),
  );
  if (unread.length === 0) return;

  const { error } = await supabase.from("comment_reads").upsert(
    unread.map((comment) => ({ comment_id: comment.id, user_id: userId })),
    { onConflict: "comment_id,user_id", ignoreDuplicates: true },
  );

  if (error) {
    console.error("Error marking comments as read:", error);
    return;
  }

  unread.forEach((comment) => commentsMarkedRead.add(String(comment.id)));
  await refreshNewCommentCounts();
}

/* ==========================================================================
   Emoji-Reaktionen auf Kommentare
   ========================================================================== */

// Muss mit der Check-Constraint in supabase/snippets/comment-reactions.sql
// übereinstimmen (inkl. Variation Selector bei ❤️).
const REACTION_EMOJIS = ["👍", "❤️", "😂", "😮", "😢", "🔥"] as const;
type ReactionEmoji = (typeof REACTION_EMOJIS)[number];

type CommentReaction = {
  user_id: string;
  emoji: ReactionEmoji;
  author_name: string | null;
};
type CommentReactionState = { reactions: CommentReaction[]; pending: boolean };

// Reaktionen der aktuell angezeigten Kommentare (comment_id -> Zustand)
const commentReactions = new Map<string, CommentReactionState>();

function getReactionState(commentId: string): CommentReactionState {
  let state = commentReactions.get(commentId);
  if (!state) {
    state = { reactions: [], pending: false };
    commentReactions.set(commentId, state);
  }
  return state;
}

// Lädt die Reaktionen zu den Kommentaren (comment_id -> Reaktionen)
async function fetchReactionsForComments(commentIds: string[]) {
  const byComment = new Map<string, CommentReaction[]>(
    commentIds.map((id) => [id, []]),
  );
  if (commentIds.length === 0) return byComment;

  const results = await Promise.all(
    chunk(commentIds, IN_FILTER_CHUNK_SIZE).map((ids) =>
      supabase
        .from("comment_reactions")
        .select("comment_id, user_id, emoji, author_name, created_at")
        .in("comment_id", ids)
        .order("created_at", { ascending: true }),
    ),
  );

  results.forEach(({ data, error }) => {
    if (error) {
      console.error("Error loading comment reactions:", error);
      return;
    }
    data?.forEach((row: CommentReaction & { comment_id: string }) => {
      byComment.get(String(row.comment_id))?.push({
        user_id: row.user_id,
        emoji: row.emoji,
        author_name: row.author_name,
      });
    });
  });
  return byComment;
}

function applyReactions(
  comments: GalleryComment[],
  reactions: Map<string, CommentReaction[]>,
) {
  comments.forEach((comment) => {
    const state = getReactionState(String(comment.id));
    // Eine gerade gespeicherte eigene Reaktion nicht überschreiben
    if (state.pending) return;
    state.reactions = reactions.get(String(comment.id)) ?? [];
  });
}

// Emojis nach Häufigkeit (bei Gleichstand in der Reihenfolge der Auswahl)
function summarizeReactions(reactions: CommentReaction[]) {
  return REACTION_EMOJIS.map((emoji) => {
    const matching = reactions.filter((reaction) => reaction.emoji === emoji);
    return {
      emoji,
      count: matching.length,
      names: matching.map(
        (reaction) => reaction.author_name || t("commentAuthor"),
      ),
    };
  })
    .filter((entry) => entry.count > 0)
    .sort((a, b) => b.count - a.count);
}

function getOwnReaction(commentId: string) {
  const userId = activeCommentUser?.id;
  if (!userId) return null;
  return (
    getReactionState(commentId).reactions.find(
      (reaction) => reaction.user_id === userId,
    )?.emoji ?? null
  );
}

function createReactionBadge(commentId: string) {
  const wrap = document.createElement("div");
  wrap.className = "comment-reactions";
  wrap.dataset.commentId = commentId;

  const badge = document.createElement("button");
  badge.type = "button";
  badge.className = "comment-reaction-badge";
  badge.setAttribute("aria-haspopup", "dialog");

  const picker = document.createElement("div");
  picker.className = "reaction-picker";
  // "manual": Schließen (auch Tippen daneben / Esc) steuern wir selbst, damit
  // die Auswahl erst sichtbar ins Badge zurückschrumpft und dann verschwindet.
  // Bei "auto" verlässt sie sofort die oberste Ebene, und je nach Browser
  // fliegt sie beim Schließen an eine falsche Stelle (z.B. Bildschirmmitte).
  picker.popover = "manual";
  picker.setAttribute("role", "dialog");
  picker.setAttribute("aria-label", t("reactionPickerTitle"));
  badge.setAttribute("aria-expanded", "false");

  badge.addEventListener("click", () => {
    if (activeReactionPicker?.picker === picker) {
      closeReactionPicker();
      return;
    }
    openReactionPicker({ wrap, badge, picker, commentId });
  });

  wrap.append(badge, picker);
  renderReactionBadge(wrap);
  return wrap;
}

type ReactionPickerRef = {
  wrap: HTMLElement;
  badge: HTMLButtonElement;
  picker: HTMLElement;
  commentId: string;
};

let activeReactionPicker: ReactionPickerRef | null = null;
let reactionPickerCloseTimer: number | undefined;

// Das Badge "wächst" zur Auswahl: Sie startet in Größe, Position und Farbe
// des Badges (@starting-style) und zieht sich dann auf.
function openReactionPicker(ref: ReactionPickerRef) {
  closeReactionPicker(true);
  renderReactionPicker(ref.picker, ref.commentId);
  positionReactionPicker(ref.picker, ref.badge);
  // Start in Badge-Form (is-closing = zusammengefaltet), dann aufziehen.
  // Bewusst per Klasse statt @starting-style, damit es in jedem Browser
  // animiert.
  ref.picker.classList.add("is-closing");
  ref.picker.showPopover();
  void ref.picker.offsetWidth; // Startzustand übernehmen
  requestAnimationFrame(() => {
    if (activeReactionPicker === ref) ref.picker.classList.remove("is-closing");
  });
  ref.wrap.classList.add("is-open");
  ref.badge.setAttribute("aria-expanded", "true");
  activeReactionPicker = ref;
}

// Schrumpft die offene Auswahl ins Badge zurück und schließt sie danach.
// immediate: ohne Animation (z.B. wenn gleich eine andere geöffnet wird).
function closeReactionPicker(immediate = false) {
  const ref = activeReactionPicker;
  if (!ref) return;
  activeReactionPicker = null;
  window.clearTimeout(reactionPickerCloseTimer);

  const finish = () => {
    if (ref.picker.matches(":popover-open")) ref.picker.hidePopover();
    ref.picker.classList.remove("is-closing");
    ref.wrap.classList.remove("is-open");
    ref.badge.setAttribute("aria-expanded", "false");
  };

  if (immediate || !ref.picker.isConnected) {
    finish();
    return;
  }

  // aktuelle Badge-Position übernehmen (die Liste kann gescrollt worden sein)
  positionReactionPicker(ref.picker, ref.badge);
  ref.picker.classList.add("is-closing");
  reactionPickerCloseTimer = window.setTimeout(finish, PICKER_ANIMATION_MS);
}

// Tippen/Klicken außerhalb schließt die Auswahl (der Badge selbst schaltet
// über seinen eigenen Klick-Handler um)
document.addEventListener(
  "pointerdown",
  (event) => {
    const ref = activeReactionPicker;
    if (!ref) return;
    const target = event.target as Node | null;
    if (target && (ref.picker.contains(target) || ref.badge.contains(target)))
      return;
    closeReactionPicker();
  },
  true,
);

// Esc schließt nur die Auswahl, nicht die ganze Galerie
document.addEventListener(
  "keydown",
  (event) => {
    if (event.key !== "Escape" || !activeReactionPicker) return;
    event.stopPropagation();
    event.preventDefault();
    const badge = activeReactionPicker.badge;
    closeReactionPicker();
    badge.focus();
  },
  true,
);

function renderReactionBadge(wrap: HTMLElement) {
  const commentId = wrap.dataset.commentId!;
  const badge = wrap.querySelector<HTMLButtonElement>(
    ".comment-reaction-badge",
  )!;
  const state = getReactionState(commentId);
  const summary = summarizeReactions(state.reactions);
  const own = getOwnReaction(commentId);
  const total = state.reactions.length;

  badge.replaceChildren();
  badge.classList.toggle("is-empty", total === 0);
  badge.classList.toggle("is-own", !!own);

  if (total === 0) {
    const icon = document.createElement("i");
    icon.className = "bi bi-emoji-smile";
    icon.setAttribute("aria-hidden", "true");
    const plus = document.createElement("span");
    plus.className = "comment-reaction-plus";
    plus.textContent = "+";
    plus.setAttribute("aria-hidden", "true");
    badge.append(icon, plus);
  } else {
    const emojis = document.createElement("span");
    emojis.className = "comment-reaction-emojis";
    emojis.setAttribute("aria-hidden", "true");
    summary.slice(0, 3).forEach(({ emoji }) => {
      const span = document.createElement("span");
      span.textContent = emoji;
      emojis.appendChild(span);
    });
    const count = document.createElement("span");
    count.className = "comment-reaction-count";
    count.textContent = String(total);
    count.setAttribute("aria-hidden", "true");
    badge.append(emojis, count);
  }

  const detail = summary.map(({ emoji, count }) => `${emoji} ${count}`).join(", ");
  const label = own ? t("reactionChange") : t("reactionAdd");
  badge.setAttribute("aria-label", detail ? `${label} (${detail})` : label);
  // Tooltip (Desktop): wer wie reagiert hat
  badge.title = [
    label,
    ...summary.map(({ emoji, names }) => `${emoji} ${names.join(", ")}`),
  ].join("\n");
}

// Maße der Auswahl (müssen zu .reaction-picker / .reaction-option passen)
const PICKER_ANIMATION_MS = 240;
const PICKER_GAP = 2;
const PICKER_PADDING = 3;
const PICKER_BORDER = 1;
const mobilePicker = window.matchMedia("(max-width: 640px)");

function positionReactionPicker(picker: HTMLElement, badge: HTMLElement) {
  const optionSize = mobilePicker.matches ? 34 : 40;
  const width =
    REACTION_EMOJIS.length * optionSize +
    (REACTION_EMOJIS.length - 1) * PICKER_GAP +
    2 * (PICKER_PADDING + PICKER_BORDER);
  const height = optionSize + 2 * (PICKER_PADDING + PICKER_BORDER);

  const rect = badge.getBoundingClientRect();
  // links und unten bündig mit dem Badge: wächst nach rechts und oben
  const left = Math.min(Math.max(8, rect.left), window.innerWidth - width - 8);
  const top = rect.bottom - height;
  const badgeStyle = getComputedStyle(badge);

  const vars: Record<string, string> = {
    "--badge-left": `${rect.left}px`,
    "--badge-top": `${rect.top}px`,
    "--badge-width": `${rect.width}px`,
    "--badge-height": `${rect.height}px`,
    "--badge-bg": badgeStyle.backgroundColor,
    "--badge-border": badgeStyle.borderTopColor,
    "--picker-left": `${left}px`,
    "--picker-top": `${top}px`,
    "--picker-width": `${width}px`,
    "--picker-height": `${height}px`,
    "--option-size": `${optionSize}px`,
  };
  Object.entries(vars).forEach(([key, value]) =>
    picker.style.setProperty(key, value),
  );
}

function renderReactionPicker(picker: HTMLElement, commentId: string) {
  const own = getOwnReaction(commentId);

  picker.replaceChildren();
  REACTION_EMOJIS.forEach((emoji, index) => {
    const option = document.createElement("button");
    option.type = "button";
    option.className = "reaction-option";
    option.style.setProperty("--i", String(index));
    const selected = own === emoji;
    option.classList.toggle("is-selected", selected);
    option.setAttribute("aria-pressed", String(selected));
    option.setAttribute("aria-label", selected ? `${emoji} – ${t("reactionRemove")}` : emoji);
    option.title = selected ? t("reactionRemove") : emoji;
    option.textContent = emoji;

    // erneutes Antippen des markierten Emojis entfernt die Reaktion
    option.addEventListener("click", () => {
      closeReactionPicker();
      void setCommentReaction(commentId, selected ? null : emoji);
    });
    picker.appendChild(option);
  });
}

function renderReactionBadges(commentId: string) {
  document
    .querySelectorAll<HTMLElement>(
      `.comment-reactions[data-comment-id="${commentId}"]`,
    )
    .forEach(renderReactionBadge);
}

// emoji = null nimmt die eigene Reaktion zurück
async function setCommentReaction(
  commentId: string,
  emoji: ReactionEmoji | null,
) {
  const user = activeCommentUser ?? (await getUser());
  if (!user) {
    alert(t("loginRequiredReaction"));
    return;
  }

  const state = getReactionState(commentId);
  if (state.pending) return;

  const previous = state.reactions.slice();
  const others = state.reactions.filter((r) => r.user_id !== user.id);
  const authorName = getCommentAuthorName(user);

  // sofort anzeigen, bei einem Fehler zurücknehmen
  state.pending = true;
  state.reactions = emoji
    ? [...others, { user_id: user.id, emoji, author_name: authorName }]
    : others;
  renderReactionBadges(commentId);

  const { error } = emoji
    ? await supabase.from("comment_reactions").upsert(
        {
          comment_id: commentId,
          user_id: user.id,
          emoji,
          author_name: authorName,
        },
        { onConflict: "comment_id,user_id" },
      )
    : await supabase
        .from("comment_reactions")
        .delete()
        .eq("comment_id", commentId)
        .eq("user_id", user.id);

  state.pending = false;

  if (error) {
    console.error("Error saving comment reaction:", error);
    state.reactions = previous;
    renderReactionBadges(commentId);
    alert(t("errorReaction"));
  }
}

function renderEditComment(
  item: HTMLLIElement,
  editableInput: HTMLInputElement | null,
  comment: GalleryComment,
  currentUser: User | null,
  text: HTMLDivElement,
  contentContainer: HTMLDivElement,
  meta: HTMLDivElement,
) {
  const actionGroup = document.createElement("div");
  actionGroup.className = "comment-actions";
  const actionMenu = document.createElement("button");
  actionMenu.className = "comment-button comment-menu-button";
  actionMenu.type = "button";
  actionMenu.innerHTML = '<i class="bi bi-three-dots-vertical"></i>';
  actionMenu.setAttribute("aria-label", t("commentsActions"));
  actionMenu.title = t("commentsActions");
  const commentMenu = document.createElement("div");
  commentMenu.id = "comment-menu";
  commentMenu.className = "comment-menu";
  commentMenu.popover = "auto";
  actionMenu.popoverTargetElement = commentMenu;
  actionMenu.popoverTargetAction = "toggle";
  const commentMenuShell = document.createElement("div");
  commentMenuShell.className = "comment-menu-shell";

  const resetCommentEditingState = () => {
    item.dataset.editing = "false";
    editableInput?.remove();
    editableInput = null;
    text.hidden = false;
    cancelButton.hidden = true;
    deleteButton.hidden = false;
    editButton.innerHTML =
      '<i class="bi bi-pencil-square"></i> ' + t("editHint");
  };

  commentMenu.addEventListener("toggle", () => {
    if (!commentMenu.matches(":popover-open")) {
      resetCommentEditingState();
    }
  });

  const editButton = document.createElement("button");
  editButton.className = "comment-button comment-edit-button";
  editButton.type = "button";
  editButton.innerHTML = '<i class="bi bi-pencil-square"></i> ' + t("editHint");
  editButton.addEventListener("click", async () => {
    const isEditing = item.dataset.editing === "true";
    if (isEditing) {
      const nextValue = editableInput?.value.trim();
      if (!nextValue) return;

      let updateQuery = supabase
        .from("comments")
        .update({ content: nextValue })
        .eq("id", comment.id);

      if (!activeCommentIsAdmin && currentUser?.id) {
        updateQuery = updateQuery.eq("user_id", currentUser.id);
      }

      const { error } = await updateQuery;
      if (error) {
        console.error("Error updating comment:", error);
        alert(t("errorEditingComment"));
        return;
      }

      const changed = comment.content !== nextValue;
      // Objekt stammt aus dem Zwischenspeicher: beim Zurückblättern bleibt
      // der geänderte Text erhalten
      comment.content = nextValue;
      if (changed) {
        // Die Datenbank verwirft die alte Übersetzung (Trigger)
        comment.content_lang = null;
        comment.content_translated = null;
        item.querySelector(".comment-translation")?.remove();
      }
      text.textContent = nextValue;
      resetCommentEditingState();
      if (changed && translationColumnsAvailable) {
        forgetCommentTranslation(comment.id);
        void requestCommentTranslations([comment.id]).then((translated) => {
          if (translated) void refreshCommentsForActivePhoto();
        });
      }
      return;
    }

    item.dataset.editing = "true";
    editableInput = document.createElement("input");
    editableInput.className = "comment-edit-input";
    editableInput.type = "text";
    // Bearbeitet wird immer das Original, nicht die Übersetzung
    editableInput.value = comment.content ?? "";
    contentContainer.insertBefore(editableInput, text);
    text.hidden = true;
    editButton.innerHTML = '<i class="bi bi-check"></i> ' + t("save");
    deleteButton.hidden = true;
    cancelButton.hidden = false;
    editableInput.focus();
  });

  const cancelButton = document.createElement("button");
  cancelButton.className = "comment-button comment-cancel-button";
  cancelButton.type = "button";
  cancelButton.innerHTML = '<i class="bi bi-x"></i> ' + t("cancel");
  cancelButton.hidden = true;
  cancelButton.addEventListener("click", () => {
    resetCommentEditingState();
  });

  const deleteButton = document.createElement("button");
  deleteButton.className = "comment-button comment-delete-button";
  deleteButton.type = "button";
  deleteButton.innerHTML = '<i class="bi bi-trash"></i> ' + t("delete");
  deleteButton.addEventListener("click", async () => {
    if (!confirm(t("confirmDeleteComment"))) return;
    let deleteQuery = supabase.from("comments").delete().eq("id", comment.id);
    if (!activeCommentIsAdmin && currentUser?.id) {
      deleteQuery = deleteQuery.eq("user_id", currentUser.id);
    }

    const { error } = await deleteQuery;
    if (error) {
      console.error("Error deleting comment:", error);
      alert(t("errorDeletingComment"));
      return;
    }

    item.remove();
    const cached = photoComments.get(String(comment.photo_id));
    if (cached) {
      photoComments.set(
        String(comment.photo_id),
        cached.filter((entry) => entry.id !== comment.id),
      );
    }
    await refreshCommentsForActivePhoto();
  });

  actionGroup.appendChild(commentMenu);
  commentMenu.appendChild(commentMenuShell);
  commentMenuShell.appendChild(editButton);
  commentMenuShell.appendChild(deleteButton);
  commentMenuShell.appendChild(cancelButton);
  meta.appendChild(actionGroup);
  meta.appendChild(actionMenu);
  return editableInput;
}


// Foto, das beim nächsten Öffnen der Galerie zuerst gezeigt wird (Links aus
// Benachrichtigungen)
let pendingStartPhotoId: string | null = null;

export function showPhotoGallery(entryId: string, startPhotoId?: string | null) {
  currentGalleryEntryId = entryId;
  pendingStartPhotoId = startPhotoId ?? null;
  void loadPhotosOfMarker(entryId);
}

// Bei einem Sprachwechsel die bereits geöffnete Galerie mit den Texten der
// neuen Sprache neu laden.
export function refreshGalleryLanguage() {
  const gallery = document.getElementById("photo-gallery");
  if (gallery?.classList.contains("active") && currentGalleryEntryId) {
    void loadPhotosOfMarker(currentGalleryEntryId);
  }
}

// Lange Gültigkeit, damit dieselbe signierte URL über mehrere Sitzungen hinweg
// wiederverwendet werden kann. Nur bei stabiler URL (gleicher Token) greifen
// Browser-Cache und Supabase Smart-CDN - sonst ist jeder Aufruf ein neuer
// Download (kein "cached egress").
const SIGNED_URL_TTL_SECONDS = 30 * 24 * 60 * 60; // 30 Tage
const SIGNED_URL_CACHE_KEY = "travel-images-signed-urls-v1";
// So lange vor Ablauf wird bereits neu signiert, damit keine URL "kurz vor
// Toresschluss" an ein <img> gehängt wird.
const SIGNED_URL_RENEW_MARGIN_MS = 24 * 60 * 60 * 1000; // 1 Tag

type SignedUrlCacheEntry = { url: string; expiresAt: number };
type SignedUrlCache = Record<string, SignedUrlCacheEntry>;

function readSignedUrlCache(): SignedUrlCache {
  try {
    const raw = localStorage.getItem(SIGNED_URL_CACHE_KEY);
    const parsed = raw ? (JSON.parse(raw) as SignedUrlCache) : {};
    return parsed && typeof parsed === "object" ? parsed : {};
  } catch {
    return {};
  }
}

function writeSignedUrlCache(cache: SignedUrlCache) {
  try {
    localStorage.setItem(SIGNED_URL_CACHE_KEY, JSON.stringify(cache));
  } catch {
    // z.B. Speicher-Quota voll - der Cache ist nur eine Optimierung.
  }
}

// image_url/thumbnail_url speichern seit Umstellung auf einen privaten Bucket
// nur noch die Storage-Pfade; hier werden daraus zeitlich befristete URLs.
// Vor der Umstellung angelegte Zeilen enthalten noch vollständige (alte)
// Public-URLs statt eines Storage-Pfads - die lassen sich nicht signieren
// und werden deshalb unverändert weitergereicht statt an createSignedUrls
// geschickt zu werden (was dort immer "object does not exist" ergäbe).
function isStoragePath(value: unknown): value is string {
  return (
    typeof value === "string" && value !== "" && !/^https?:\/\//i.test(value)
  );
}

async function withSignedPhotoUrls(photos: any[]): Promise<any[]> {
  const paths = Array.from(
    new Set(
      photos
        .flatMap((photo) => [photo.image_url, photo.thumbnail_url])
        .filter(isStoragePath),
    ),
  );

  if (paths.length === 0) return photos;

  const now = Date.now();
  const cache = readSignedUrlCache();
  const signedUrlByPath = new Map<string, string>();
  const missingPaths: string[] = [];

  // Bereits vorhandene, noch ausreichend lange gültige URLs wiederverwenden.
  for (const path of paths) {
    const cached = cache[path];
    if (cached && cached.expiresAt - SIGNED_URL_RENEW_MARGIN_MS > now) {
      signedUrlByPath.set(path, cached.url);
    } else {
      missingPaths.push(path);
    }
  }

  if (missingPaths.length > 0) {
    const { data, error } = await supabase.storage
      .from("travel-images")
      .createSignedUrls(missingPaths, SIGNED_URL_TTL_SECONDS);

    if (error) {
      console.error("Error creating signed URLs:", error);
    } else {
      const expiresAt = now + SIGNED_URL_TTL_SECONDS * 1000;
      for (const entry of data) {
        if (entry.error || !entry.signedUrl || !entry.path) {
          console.warn(
            `Could not create signed URL for storage path "${entry.path}":`,
            entry.error,
          );
          continue;
        }
        signedUrlByPath.set(entry.path, entry.signedUrl);
        cache[entry.path] = { url: entry.signedUrl, expiresAt };
      }

      // Abgelaufene Einträge aufräumen, damit der Cache nicht unbegrenzt wächst.
      for (const key of Object.keys(cache)) {
        if (cache[key].expiresAt <= now) delete cache[key];
      }
      writeSignedUrlCache(cache);
    }
  }

  const resolve = (value: unknown) => {
    if (!isStoragePath(value)) return value ?? null; // bereits vollständige URL (Legacy) oder leer
    // Ohne gültige signierte URL ist ein Storage-Pfad in einem privaten
    // Bucket nicht ladbar - lieber explizit null statt eines <img src>,
    // das garantiert fehlschlägt (siehe createPhoto/createThumbnail
    // Fallback-UI).
    return signedUrlByPath.get(value) ?? null;
  };

  return photos.map((photo) => ({
    ...photo,
    image_url: resolve(photo.image_url),
    thumbnail_url: resolve(photo.thumbnail_url),
  }));
}

export async function loadPhotosOfMarker(entryId: string) {
  if (!entryId) return;
  const loadId = resetGalleryComments();

  // Titel/Beschreibung werden hier frisch geladen, damit die Galerie beim
  // Sprachwechsel ohne Reload auf die passende Sprache umschalten kann.
  // Eintrag und Fotos werden parallel geladen.
  const [
    { data: entry, error: entryError },
    { data, error },
  ] = await Promise.all([
    supabase
      .from("entries")
      .select("title, description, title_es, description_es, created_at")
      .eq("id", entryId)
      .single(),
    supabase
      .from("photos")
      .select("id, user_id, taken_at, created_at, image_url, thumbnail_url")
      .eq("entry_id", entryId)
      .order("taken_at", { ascending: true }),
  ]);

  // Inzwischen wurde eine andere Galerie geöffnet
  if (loadId !== galleryLoadId) return;

  if (entryError) {
    console.error(entryError);
  }

  if (error) {
    console.error(error);
    return;
  }

  const photoIds = data.map((photo) => String(photo.id));
  // Kommentare sofort (parallel zu signierten URLs und Likes) vorladen
  void prefetchCommentsForGallery(photoIds, loadId);

  const title = localizeEntryField(entry, "title");
  const description = localizeEntryField(entry, "description");
  const date = new Date(entry!.created_at).toLocaleDateString(
    getLanguageCode(getCurrentLanguage()),
    {
      day: "2-digit",
      month: "2-digit",
      year: "numeric",
    },
  );
  currentGalleryTitle = title;
  currentGalleryDescription = description;

  setGalleryFields(
    getCountryName(currentCountry!, getCurrentLanguage()),
    title,
    description,
    date,
  );

  const user = await getUser();
  const [photos] = await Promise.all([
    withSignedPhotoUrls(data),
    loadLikesForPhotos(photoIds, user?.id ?? null),
  ]);

  if (loadId !== galleryLoadId) return;
  await renderPhotos(photos, description);
}

async function renderPhotos(photos: any[], description: string) {
  const swiper = ensureSwiper();
  if (!swiper) return;

  const gallery = document.getElementById("photo-gallery") as HTMLDivElement;
  // const galleryHeader = document.getElementById(
  //   "gallery-title",
  // ) as HTMLDivElement;
  const editButton = document.getElementById("edit-gallery") as HTMLDivElement;
  const user = await getUser();
  const role = user?.app_metadata?.role || "user";
  const showEditButton = role === "administrator" || role === "superuser";
  const currentUser = user;

  // galleryHeader.innerHTML = `<h2>${getCountryName(
  //   currentCountry!,
  //   getCurrentLanguage(),
  // )}</h2>`;

  if (!showEditButton) {
    editButton.style.display = "none";
  }

  const closeButton = document.getElementById(
    "close-button",
  ) as HTMLButtonElement;
  closeButton.onclick = () => {
    if (!isEditMode) {
      closeGallery();
    }
  };
  document.body.onkeydown = (event) => {
    if (!isEditMode && event.key === "Escape") {
      const target = event.target as HTMLElement | null;
      if (
        target?.closest("input, textarea, select, [contenteditable='true']")
      ) {
        target.blur(); // erster Esc verlässt nur das Feld
        return;
      }

      if (isImageFullscreen) {
        toggleImageFullscreen(false);
      } else {
        closeGallery();
      }
    }
  };

  // const carouselGallery = document.getElementById(
  //   "carousel-gallery",
  // ) as HTMLDivElement;
  const thumbnailGallery = document.getElementById(
    "thumbnail-gallery",
  ) as HTMLDivElement;
  const commentsPanel = document.getElementById(
    "comments-panel",
  ) as HTMLElement;
  const commentsHeader = document.getElementById(
    "comments-toggle-label",
  ) as HTMLDivElement;
  const commentsToggle = document.querySelector(
    ".comment-button .comments-toggle",
  ) as HTMLButtonElement;
  // const commentsCount = document.querySelector(
  //   ".comment-button .comments-toggle-number",
  // ) as HTMLSpanElement;
  const commentsList = commentsPanel.querySelector(
    ".comments-list",
  ) as HTMLUListElement;
  const emptyState = commentsPanel.querySelector(
    ".comments-empty",
  ) as HTMLDivElement;
  const commentInput = commentsPanel.querySelector(
    ".comment-input",
  ) as HTMLTextAreaElement;
  const submitCommentButton = commentsPanel.querySelector(
    ".comments-submit",
  ) as HTMLButtonElement;

  // const itemDate = document.getElementById("item-date") as HTMLDivElement;
  // let itemDescription = document.getElementById("item-description") as HTMLTextAreaElement;

  thumbnailGallery.innerHTML = ""; // Clear previous thumbnails
  // carouselGallery.innerHTML = ""; // Clear previous photos
  const swiperWrapper = document.getElementById("swiper-wrapper");
  if (swiperWrapper) swiperWrapper.innerHTML = "";

  const firstPhoto = photos[0];
  // const total = photos.length;
  gallery.classList.add("active");
  commentsHeader.innerHTML = t("comments");
  commentInput.placeholder = t("commentPlaceholder");
  // submitCommentButton.textContent = t("addComment");
  emptyState.textContent = t("noCommentsYet");

  activeCommentElements = {
    commentsList,
    emptyState,
    // countBadge: commentsCount,
    commentInput,
    submitCommentButton,
    commentsToggle,
  };
  activeCommentUser = currentUser;
  activeCommentIsAdmin =
    !!user && (role === "administrator" || role === "superuser");
  currentGalleryPhotoId = firstPhoto ? String(firstPhoto.id) : null;

  // commentsToggle.title = t("commentsToggle");

  // commentsToggle.onclick = () => {
  //   let isCommentOpen = gallerySplit.getSizes()[0] >= 2;
  //   setCommentsPanelState(!isCommentOpen);

  //   if (isCommentOpen) {
  //     void refreshCommentsForActivePhoto();
  //   }
  // };

  submitCommentButton.onclick = async () => {
    const commentText = commentInput.value.trim();
    // Doppeltipp/-klick darf den Kommentar nicht zweimal speichern
    if (!commentText || submitCommentButton.disabled) return;

    if (!currentUser) {
      alert(t("loginRequiredComment"));
      return;
    }

    const activePhotoId = getActivePhotoIdFromGallery();
    if (!activePhotoId) {
      alert(t("errorSavingComment"));
      return;
    }

    submitCommentButton.disabled = true;
    const { data: inserted, error } = await supabase
      .from("comments")
      .insert({
        photo_id: activePhotoId,
        user_id: currentUser.id,
        content: commentText,
        author_name: getCommentAuthorName(currentUser),
        author_email: currentUser.email,
      })
      .select("id")
      .single();
    submitCommentButton.disabled = false;

    if (error) {
      console.error("Error saving comment:", error);
      alert(t("errorSavingComment"));
      return;
    }

    commentInput.value = "";
    await refreshCommentsForActivePhoto();

    // Übersetzung im Hintergrund speichern (die anderen sehen den Kommentar
    // dann in ihrer Sprache)
    if (inserted?.id != null && translationColumnsAvailable) {
      void requestCommentTranslations([inserted.id]).then((translated) => {
        if (translated) void refreshCommentsForActivePhoto();
      });
    }
  };

  commentInput.oninput = () => autoResizeCommentInput(commentInput);
  // autoResizeCommentInput();

  const canEditDescription =
    isEditMode && (role === "administrator" || role === "superuser");
  const canDeletePhotos = isEditMode && role === "administrator";

  setupDescriptionEditing(description, canEditDescription);

  // const skipThumbnails = getIsMobile();

  // photos.forEach((photo) => {
  //   createPhoto(photo);
  //   if (!skipThumbnails) createThumbnail(photo);
  // });

  photos.forEach((photo) => {
    createPhoto(photo);
    createThumbnail(photo);
  });

  swiper.update();
  thumbsSwiper?.update();
  const startIndex = pendingStartPhotoId
    ? photos.findIndex((photo) => String(photo.id) === pendingStartPhotoId)
    : -1;
  pendingStartPhotoId = null;
  swiper.slideTo(Math.max(0, startIndex), 0);
  showCommentsForActivePhoto();
  updateItemNo();

  // Erst jetzt (alle .item im DOM) die Bildquellen für das sichtbare Fenster
  // setzen; der Rest folgt beim Durchblättern.
  // loadCarouselWindow();

  function createPhoto(photo: any) {
    const swiperWrapper = document.getElementById("swiper-wrapper");
    const swiperSlide = document.createElement("div");
    swiperSlide.className = "swiper-slide";
    swiperSlide.dataset.photoId = photo.id;

    const swiperSlideImg = document.createElement("img");
    swiperSlideImg.loading = "lazy";
    bindPhotoImage(swiperSlideImg, swiperSlide, photo.image_url, photo.id);

    // swiperSlide.appendChild(swiperSlideImg);
    // swiperWrapper?.appendChild(swiperSlide);

    const zoomContainer = document.createElement("div");
    zoomContainer.className = "swiper-zoom-container";
    zoomContainer.appendChild(swiperSlideImg);
    swiperSlide.appendChild(zoomContainer);
    swiperSlide.appendChild(createLikeButton(String(photo.id)));
    // Easteregg: Dreifachklick/-tippen aufs Foto startet ein Puzzle. Die
    // vorherigen Klicks haben schon die Vollbild-Ansicht umgeschaltet; bei
    // ungerader Anzahl wird das zurückgenommen, damit die Galerie nach dem
    // Puzzle aussieht wie vorher.
    attachPuzzleTapTrigger(zoomContainer, () => swiperSlideImg, () => {
      const now = performance.now();
      const recent = fullscreenToggleTimes.filter((time) => now - time < 2000);
      fullscreenToggleTimes = [];
      if (recent.length % 2 === 1) toggleImageFullscreen();
    });
    swiperSlideImg.addEventListener("load", () => {
      if (isImageFullscreen) updateLikeButtonInsets();
    });
    swiperWrapper?.appendChild(swiperSlide);

    if (canDeletePhotos) {
      const deleteButton = document.createElement("button");
      deleteButton.className = "image-delete-button";
      deleteButton.innerHTML = '<i class="bi bi-trash"></i>';
      deleteButton.addEventListener("click", (event) => {
        event.stopPropagation();
        void deletePhotoAndRefresh(photo.id);
      });
      swiperSlide.appendChild(deleteButton);
    }
  }

  function createThumbnail(photo: any) {
    const thumbItem = document.createElement("div");
    thumbItem.className = "swiper-slide item";
    thumbItem.dataset.photoId = photo.id;

    const thumbImg = document.createElement("img");
    thumbImg.loading = "lazy";
    thumbImg.alt = "";
    bindPhotoImage(thumbImg, thumbItem, photo.thumbnail_url, photo.id);
    thumbItem.appendChild(thumbImg);

    if (canDeletePhotos) {
      const deleteButton = document.createElement("button");
      deleteButton.className = "thumbnail-delete-button";
      deleteButton.innerHTML = '<i class="bi bi-trash"></i>';
      deleteButton.addEventListener("click", (event) => {
        event.stopPropagation();
        void deletePhotoAndRefresh(photo.id);
      });
      thumbItem.appendChild(deleteButton);
    }

    thumbnailGallery.appendChild(thumbItem);
  }

  function closeGallery() {
    const gallery = document.getElementById("photo-gallery") as HTMLDivElement;

    toggleImageFullscreen(false);
    gallery.classList.remove("active");

    // Foto-/Thumbnail-Elemente entfernen. Sonst bleibt u.a. ein (leeres)
    // .item-content/.item-description mit pointer-events:auto über der Karte
    // liegen und blockiert dort die Interaktion, obwohl die Galerie
    // geschlossen (und unsichtbar) ist.
    // const carousel = document.getElementById("carousel-gallery");
    const thumbnails = document.getElementById("thumbnail-gallery");
    // if (carousel) carousel.innerHTML = "";
    if (thumbnails) thumbnails.innerHTML = "";

    const swiperWrapper = document.getElementById("swiper-wrapper");
    if (swiperWrapper) swiperWrapper.innerHTML = "";
  }

  async function deletePhotoAndRefresh(photoId: string) {
    if (!confirm(t("confirmDeletePhoto"))) return;

    const { error } = await supabase.from("photos").delete().eq("id", photoId);
    if (error) {
      console.error("Error deleting photo:", error);
      alert(t("errorDeletingPhoto"));
      return;
    }

    document
      .getElementById("swiper-wrapper")
      ?.querySelector(`.swiper-slide[data-photo-id="${photoId}"]`)
      ?.remove();
    thumbnailGallery
      .querySelector(`.item[data-photo-id="${photoId}"]`)
      ?.remove();

    swiper?.update();
    thumbsSwiper?.update();

    if (
      !document.getElementById("swiper-wrapper")?.querySelector(".swiper-slide")
    ) {
      closeGallery();
    }
  }
}

function autoResizeCommentInput(el: HTMLTextAreaElement) {
  el.style.height = "auto";
  el.style.height = el.scrollHeight + "px";
}
function setGalleryFields(
  country: string,
  title: string,
  description: string,
  date: string,
) {
  const galleryCountry = document.getElementById(
    "gallery-country",
  ) as HTMLDivElement;
  const galleryTitle = document.getElementById(
    "gallery-title",
  ) as HTMLDivElement;
  const itemDescription = document.getElementById(
    "item-description",
  ) as HTMLDivElement;
  const itemDate = document.getElementById("item-date") as HTMLDivElement;

  galleryCountry.textContent = country;
  galleryTitle.textContent = title;
  itemDescription.textContent = description;
  itemDate.textContent = date;
}

function ensureSwiper() {
  if (swiper) return swiper;

  const container = document.querySelector(".my-swiper");
  if (!container) {
    console.error("Swiper-Container .my-swiper nicht im DOM gefunden");
    return null;
  }

  const thumbsContainer = document.querySelector(".thumbs-swiper");
  if (thumbsContainer) {
    // thumbsSwiper = new Swiper(".thumbs-swiper", {
    //   slidesPerView: "auto",
    //   spaceBetween: 10,
    //   freeMode: true,
    //   watchSlidesProgress: true,
    // });
    thumbsSwiper = new Swiper(".thumbs-swiper", {
      slidesPerView: 4,
      spaceBetween: 8,
      watchSlidesProgress: true,
      breakpoints: {
        480: { slidesPerView: 5 },
        640: { slidesPerView: 6 },
        768: { slidesPerView: 7 },
        // ab hier Desktop-Layout: die Bildspalte ist schmaler
        1024: { slidesPerView: 5, spaceBetween: 10 },
        1280: { slidesPerView: 7 },
        1440: { slidesPerView: 8 },
        1920: { slidesPerView: 10 },
      },
    });
  }

  swiper = new Swiper(".my-swiper", {
    modules: [Navigation, Pagination, Thumbs, Zoom],
    zoom: { maxRatio: 3, toggle: false },
    slidesPerView: 1,
    spaceBetween: 12,
    grabCursor: true,
    navigation: {
      nextEl: ".my-swiper .swiper-button-next",
      prevEl: ".my-swiper .swiper-button-prev",
    },
    pagination: {
      el: ".my-swiper .swiper-pagination",
      type: "bullets",
      clickable: true,
    },
    thumbs: thumbsSwiper ? { swiper: thumbsSwiper } : undefined,
  });

  swiper.on("click", (_swiperInstance, event) => {
    const target = event.target as HTMLElement;
    if (target.closest(".image-delete-button, .photo-like-button")) return;
    if (swiper && swiper.zoom.scale > 1) return;
    // letzter Klick der Serie, die das Puzzle geöffnet hat
    if (isPuzzleOpen()) return;
    fullscreenToggleTimes = [...fullscreenToggleTimes.slice(-4), performance.now()];
    toggleImageFullscreen();
  });

  swiper.on("slideChange", () => {
    showCommentsForActivePhoto();
    updateItemNo();
  });

  // Größenänderung (Fenster, Drehen, Vollbild): Herz neu im Foto platzieren
  swiper.on("resize", () => {
    if (isImageFullscreen) updateLikeButtonInsets();
  });

  return swiper;
}

function updateItemNo() {
  const itemNo = document.getElementById("item-no") as HTMLDivElement | null;
  if (!itemNo || !swiper) return;
  itemNo.textContent = `${t("photoNumber")} ${swiper.activeIndex + 1} ${t("of")} ${swiper.slides.length}`;
}

function setupDescriptionEditing(
  description: string,
  canEditDescription: boolean,
) {
  document.getElementById("item-description-save")?.remove();

  let field = document.querySelector(
    "#gallery-description .item-description",
  ) as HTMLElement | null;
  if (!field) return;

  if (canEditDescription) {
    if (field.tagName !== "TEXTAREA") {
      const textarea = document.createElement("textarea");
      textarea.id = "item-description";
      textarea.className = "item-description item-description-input";
      textarea.rows = 4;
      textarea.placeholder = t("editDescriptionPlaceholder");
      field.replaceWith(textarea);
      field = textarea;
    }
    (field as HTMLTextAreaElement).value = description || "";

    const saveButton = document.createElement("button");
    saveButton.id = "item-description-save";
    saveButton.className = "nav-button lg-button item-save-button";
    saveButton.innerHTML = `<i class="bi bi-check"></i> ${t("save")}`;
    saveButton.addEventListener("click", async () => {
      const newDescription = (field as HTMLTextAreaElement).value.trim();
      if (!currentGalleryEntryId) return;

      const { error } = await supabase
        .from("entries")
        .update({ [localizedEntryColumn("description")]: newDescription })
        .eq("id", currentGalleryEntryId);

      if (error) {
        console.error("Error updating description:", error);
        alert(t("errorSavingDescription"));
        return;
      }

      currentGalleryDescription = newDescription;
      alert(t("descriptionSaved"));
    });
    field.insertAdjacentElement("afterend", saveButton);
  } else {
    if (field.tagName === "TEXTAREA") {
      const div = document.createElement("div");
      div.id = "item-description";
      div.className = "item-description";
      field.replaceWith(div);
      field = div;
    }
    field.textContent = description || "";
  }
}
