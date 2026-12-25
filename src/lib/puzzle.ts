// Foto-Puzzle (Easteregg)
//
// Dreifachklick bzw. dreifaches Tippen auf ein Foto in der Galerie startet
// ein Puzzle: Das Bild wird im Browser per Canvas in Teile mit echter
// Puzzle-Form (Nasen und Buchten) zerlegt, die per Maus oder Touch (Pointer
// Events) zurück an ihren Platz gezogen werden. Ein Teil rastet ein, sobald
// es nah genug an seiner richtigen Position losgelassen wird. Passende
// Nachbarteile verbinden sich auch außerhalb des Bretts zu Gruppen, die dann
// gemeinsam bewegt werden.
// Es wird nichts gespeichert, die Datenbank ist nicht beteiligt.

import { t } from "./i18n";
import "../puzzle.css";

/** Raster des Puzzles. 8 × 8 = 64 Teile; hier einfach anpassen. */
export const PUZZLE_COLS = 8;
export const PUZZLE_ROWS = 8;

/** So oft muss aufs Foto geklickt/getippt werden (3 = Dreifachklick). */
export const PUZZLE_TAP_COUNT = 3;

/** Höchstabstand zwischen zwei aufeinanderfolgenden Klicks/Tippern (ms). */
export const PUZZLE_TAP_INTERVAL_MS = 350;

// Ein Tipper darf so weit wandern und so lange dauern, sonst ist es Wischen
const TAP_MOVE_TOLERANCE = 10;
const TAP_MAX_MS = 300;
// so nah müssen alle Tipper einer Serie am ersten liegen (px)
const MULTI_TAP_DISTANCE = 30;
// Größe einer Nase relativ zur kürzeren Seite eines Teils
const TAB_SIZE = 0.24;
// Rand im Teil-Canvas für überstehende Nasen (relativ zur kürzeren Seite)
const PAD = 0.32;
// Einrast-Abstand relativ zur kürzeren Seite eines Teils
const SNAP_DISTANCE = 0.38;

type Point = { x: number; y: number };
// Eine Kante als Folge kubischer Bézier-Kurven: [P0, c1, c2, P1, c1, c2, P2, ...]
type EdgePath = Point[];

type Piece = {
  row: number;
  col: number;
  el: HTMLCanvasElement;
  // Umriss in Brett-Koordinaten (für die Trefferprüfung)
  path: Path2D;
  // Position relativ zum Brett, in Brettbreiten (damit Größenänderungen
  // einfach mitskaliert werden können)
  relX: number;
  relY: number;
  locked: boolean;
  // Teile, die schon miteinander verbunden sind (inkl. diesem). Alle Teile
  // einer Gruppe teilen sich dasselbe Array und werden gemeinsam bewegt.
  group: Piece[];
};

type Drag = {
  pointerId: number;
  group: Piece[];
  start: Point;
  startRel: Point[];
};

type Layout = {
  boardX: number;
  boardY: number;
  boardW: number;
  boardH: number;
  areaW: number;
  areaH: number;
  // Streubereich, in dem die losen Teile anfangs liegen
  scatter: { x: number; y: number; w: number; h: number };
};

let active: PuzzleGame | null = null;

export function isPuzzleOpen() {
  return active !== null;
}

/**
 * Hängt den Mehrfachklick-/Mehrfachtipp-Auslöser (PUZZLE_TAP_COUNT, z. B.
 * dreifach) an ein Foto. `onStarted` wird gerufen, sobald das Puzzle aufgeht
 * (z. B. um die Wirkung der vorherigen Klicks rückgängig zu machen).
 *
 * Erkannt wird das selbst über Pointer Events statt über `dblclick` bzw.
 * `event.detail`, weil mobile Browser das bei Touch nicht zuverlässig liefern.
 */
export function attachPuzzleTapTrigger(
  target: HTMLElement,
  getImage: () => HTMLImageElement | null,
  onStarted?: () => void,
) {
  let down: { x: number; y: number; time: number; id: number } | null = null;
  // bisherige Tipper der laufenden Serie
  let taps: { x: number; y: number; time: number }[] = [];
  let activePointers = 0;

  target.addEventListener("pointerdown", (event) => {
    activePointers++;
    // Zwei Finger = Zoom-Geste, rechte Maustaste = Kontextmenü
    if (activePointers > 1 || event.button !== 0) {
      down = null;
      taps = [];
      return;
    }
    down = {
      x: event.clientX,
      y: event.clientY,
      time: event.timeStamp,
      id: event.pointerId,
    };
  });

  const release = () => {
    activePointers = Math.max(0, activePointers - 1);
  };
  target.addEventListener("pointercancel", () => {
    release();
    down = null;
  });

  target.addEventListener("pointerup", (event) => {
    release();
    const start = down;
    down = null;
    if (!start || start.id !== event.pointerId || active) return;
    if ((event.target as HTMLElement).closest("button")) return;

    // nur kurze Tipper ohne Wischen zählen
    const moved = Math.hypot(event.clientX - start.x, event.clientY - start.y);
    if (moved > TAP_MOVE_TOLERANCE || event.timeStamp - start.time > TAP_MAX_MS) {
      taps = [];
      return;
    }

    const tap = { x: event.clientX, y: event.clientY, time: event.timeStamp };
    const previous = taps[taps.length - 1];
    const continuesSeries =
      previous !== undefined &&
      tap.time - previous.time <= PUZZLE_TAP_INTERVAL_MS &&
      Math.hypot(tap.x - taps[0].x, tap.y - taps[0].y) <= MULTI_TAP_DISTANCE;
    taps = continuesSeries ? [...taps, tap] : [tap];
    if (taps.length < PUZZLE_TAP_COUNT) return;
    taps = [];

    const img = getImage();
    if (!img || !img.complete || !img.naturalWidth) return;
    onStarted?.();
    openPuzzle(img);
  });
}

export function openPuzzle(img: HTMLImageElement) {
  if (active) return;
  active = new PuzzleGame(img);
}

/* ==========================================================================
   Formen
   ========================================================================== */

// Erzeugt die Kante von a nach b. bump: +1 Nase zur linken Seite der
// Laufrichtung (in Bildschirmkoordinaten "außen" bei Lauf im Uhrzeigersinn
// für das Teil, das die Kante von a nach b abläuft), -1 andere Seite, 0 gerade.
function makeEdge(
  a: Point,
  b: Point,
  bump: number,
  size: number,
  jitter: number,
): EdgePath {
  if (bump === 0) return [a, lerp(a, b, 1 / 3), lerp(a, b, 2 / 3), b];

  const len = Math.hypot(b.x - a.x, b.y - a.y);
  const ux = (b.x - a.x) / len;
  const uy = (b.y - a.y) / len;
  // Normale nach "außen" für ein im Uhrzeigersinn umlaufenes Teil
  const nx = uy;
  const ny = -ux;
  const j = jitter;
  const p = (u: number, v: number): Point => ({
    x: a.x + ux * len * (u + j) + nx * size * v * bump,
    y: a.y + uy * len * (u + j) + ny * size * v * bump,
  });
  const start = a;
  const end = b;

  // u: Anteil entlang der Kante, v: Höhe der Nase (1 = TAB_SIZE)
  return [
    start,
    p(0.18 - j, 0),
    p(0.3, 0.02),
    p(0.38, 0),
    p(0.44, -0.04),
    p(0.43, 0.25),
    p(0.39, 0.5),
    p(0.35, 0.8),
    p(0.41, 1.08),
    p(0.5, 1.08),
    p(0.59, 1.08),
    p(0.65, 0.8),
    p(0.61, 0.5),
    p(0.57, 0.25),
    p(0.56, -0.04),
    p(0.62, 0),
    p(0.7, 0.02),
    p(0.82 - j, 0),
    end,
  ];
}

function lerp(a: Point, b: Point, f: number): Point {
  return { x: a.x + (b.x - a.x) * f, y: a.y + (b.y - a.y) * f };
}

function reverseEdge(edge: EdgePath): EdgePath {
  return [...edge].reverse();
}

// Baut alle gemeinsamen Kanten einmal, damit Nase und Bucht exakt passen.
// Koordinaten in Brett-Einheiten (Brett = boardW × boardH).
function buildEdges(boardW: number, boardH: number) {
  const cw = boardW / PUZZLE_COLS;
  const ch = boardH / PUZZLE_ROWS;
  const size = Math.min(cw, ch) * TAB_SIZE;
  const rnd = () => (Math.random() < 0.5 ? -1 : 1);
  const jit = () => (Math.random() - 0.5) * 0.08;
  const pt = (c: number, r: number): Point => ({ x: c * cw, y: r * ch });

  // horizontal[r][c]: Kante zwischen Zeile r-1 und r, von links nach rechts
  const horizontal: EdgePath[][] = [];
  for (let r = 0; r <= PUZZLE_ROWS; r++) {
    horizontal[r] = [];
    for (let c = 0; c < PUZZLE_COLS; c++) {
      const outer = r === 0 || r === PUZZLE_ROWS;
      horizontal[r][c] = makeEdge(
        pt(c, r),
        pt(c + 1, r),
        outer ? 0 : rnd(),
        size,
        outer ? 0 : jit(),
      );
    }
  }
  // vertical[r][c]: Kante zwischen Spalte c-1 und c, von oben nach unten
  const vertical: EdgePath[][] = [];
  for (let r = 0; r < PUZZLE_ROWS; r++) {
    vertical[r] = [];
    for (let c = 0; c <= PUZZLE_COLS; c++) {
      const outer = c === 0 || c === PUZZLE_COLS;
      vertical[r][c] = makeEdge(
        pt(c, r),
        pt(c, r + 1),
        outer ? 0 : rnd(),
        size,
        outer ? 0 : jit(),
      );
    }
  }
  return { horizontal, vertical };
}

// Umriss eines Teils im Uhrzeigersinn: oben →, rechts ↓, unten ←, links ↑
function piecePath(
  edges: ReturnType<typeof buildEdges>,
  row: number,
  col: number,
): Path2D {
  const parts = [
    edges.horizontal[row][col],
    edges.vertical[row][col + 1],
    reverseEdge(edges.horizontal[row + 1][col]),
    reverseEdge(edges.vertical[row][col]),
  ];
  const path = new Path2D();
  path.moveTo(parts[0][0].x, parts[0][0].y);
  for (const edge of parts) {
    for (let i = 1; i + 2 < edge.length; i += 3) {
      path.bezierCurveTo(
        edge[i].x,
        edge[i].y,
        edge[i + 1].x,
        edge[i + 1].y,
        edge[i + 2].x,
        edge[i + 2].y,
      );
    }
  }
  path.closePath();
  return path;
}

/* ==========================================================================
   Spiel
   ========================================================================== */

class PuzzleGame {
  private img: HTMLImageElement;
  private root: HTMLDivElement;
  private area: HTMLDivElement;
  private board: HTMLDivElement;
  private ghost: HTMLDivElement;
  private progress: HTMLSpanElement;
  private timerEl: HTMLSpanElement;
  private pieces: Piece[] = [];
  private drags = new Map<number, Drag>();
  private pieceByElement = new Map<Element, Piece>();
  private layout!: Layout;
  private zTop = 10;
  private startedAt = 0;
  private timerHandle = 0;
  private finished = false;
  private previousFocus: Element | null;
  private resizeObserver: ResizeObserver;

  constructor(img: HTMLImageElement) {
    this.img = img;
    this.previousFocus = document.activeElement;

    this.root = document.createElement("div");
    this.root.className = "puzzle-overlay";
    this.root.setAttribute("role", "dialog");
    this.root.setAttribute("aria-modal", "true");
    this.root.setAttribute("aria-label", t("puzzleTitle"));

    const header = document.createElement("div");
    header.className = "puzzle-header";

    const title = document.createElement("div");
    title.className = "puzzle-title";
    title.innerHTML = `<i class="bi bi-puzzle"></i>`;
    title.append(t("puzzleTitle"));

    const stats = document.createElement("div");
    stats.className = "puzzle-stats";
    this.progress = document.createElement("span");
    this.progress.className = "puzzle-pill";
    this.timerEl = document.createElement("span");
    this.timerEl.className = "puzzle-pill";
    stats.append(this.progress, this.timerEl);

    const actions = document.createElement("div");
    actions.className = "puzzle-actions";
    const ghostButton = document.createElement("button");
    ghostButton.type = "button";
    ghostButton.className = "puzzle-icon-button";
    ghostButton.title = t("puzzleToggleHint");
    ghostButton.setAttribute("aria-label", t("puzzleToggleHint"));
    ghostButton.setAttribute("aria-pressed", "false");
    ghostButton.innerHTML = '<i class="bi bi-eye"></i>';
    ghostButton.addEventListener("click", () => {
      const on = this.root.classList.toggle("show-ghost");
      ghostButton.setAttribute("aria-pressed", String(on));
      ghostButton.innerHTML = on
        ? '<i class="bi bi-eye-slash"></i>'
        : '<i class="bi bi-eye"></i>';
    });
    const closeButton = document.createElement("button");
    closeButton.type = "button";
    closeButton.className = "puzzle-icon-button";
    closeButton.title = t("puzzleClose");
    closeButton.setAttribute("aria-label", t("puzzleClose"));
    closeButton.innerHTML = '<i class="bi bi-x-lg"></i>';
    closeButton.addEventListener("click", () => this.close());
    actions.append(ghostButton, closeButton);

    header.append(title, stats, actions);

    this.area = document.createElement("div");
    this.area.className = "puzzle-area";
    this.board = document.createElement("div");
    this.board.className = "puzzle-board";
    this.ghost = document.createElement("div");
    this.ghost.className = "puzzle-ghost";
    this.ghost.style.backgroundImage = `url("${img.currentSrc || img.src}")`;
    this.board.appendChild(this.ghost);
    this.area.appendChild(this.board);
    this.area.addEventListener("pointerdown", this.onAreaPointerDown);

    this.root.append(header, this.area);
    document.body.appendChild(this.root);
    document.documentElement.classList.add("puzzle-open");

    window.addEventListener("keydown", this.onKeyDown, true);
    this.resizeObserver = new ResizeObserver(() => this.relayout());

    requestAnimationFrame(() => {
      this.root.classList.add("is-visible");
      this.build();
      this.resizeObserver.observe(this.area);
      closeButton.focus({ preventScroll: true });
    });
  }

  private onKeyDown = (event: KeyboardEvent) => {
    // Galerie-Tasten (Pfeile, Esc) blockieren, solange das Puzzle offen ist
    event.stopPropagation();
    if (event.key === "Escape") {
      event.preventDefault();
      this.close();
    }
  };

  private computeLayout(): Layout {
    const areaW = this.area.clientWidth;
    const areaH = this.area.clientHeight;
    const aspect = this.img.naturalWidth / this.img.naturalHeight;
    const landscape = areaW >= areaH;
    const gap = 16;

    // Brett bekommt rund 58 % der langen Seite, der Rest ist Ablage
    let maxW: number;
    let maxH: number;
    if (landscape) {
      maxW = areaW * 0.58 - gap;
      maxH = areaH - gap * 2;
    } else {
      maxW = areaW - gap * 2;
      maxH = areaH * 0.5 - gap;
    }
    let boardW = maxW;
    let boardH = boardW / aspect;
    if (boardH > maxH) {
      boardH = maxH;
      boardW = boardH * aspect;
    }

    let boardX: number;
    let boardY: number;
    let scatter: Layout["scatter"];
    const cell = Math.min(boardW / PUZZLE_COLS, boardH / PUZZLE_ROWS);
    const pad = cell * PAD;
    const pw = boardW / PUZZLE_COLS + pad * 2;
    const ph = boardH / PUZZLE_ROWS + pad * 2;
    if (landscape) {
      boardX = gap;
      boardY = (areaH - boardH) / 2;
      const sx = boardX + boardW + gap;
      scatter = { x: sx, y: gap, w: areaW - sx - gap - pw, h: areaH - gap * 2 - ph };
    } else {
      boardX = (areaW - boardW) / 2;
      boardY = gap;
      const sy = boardY + boardH + gap;
      scatter = { x: gap, y: sy, w: areaW - gap * 2 - pw, h: areaH - sy - gap - ph };
    }
    scatter.w = Math.max(0, scatter.w);
    scatter.h = Math.max(0, scatter.h);
    return { boardX, boardY, boardW, boardH, areaW, areaH, scatter };
  }

  private build() {
    this.layout = this.computeLayout();
    const { boardW, boardH } = this.layout;
    this.positionBoard();

    const edges = buildEdges(boardW, boardH);
    const cw = boardW / PUZZLE_COLS;
    const ch = boardH / PUZZLE_ROWS;
    const pad = Math.min(cw, ch) * PAD;
    const dpr = Math.min(window.devicePixelRatio || 1, 3);

    const order: Piece[] = [];
    for (let row = 0; row < PUZZLE_ROWS; row++) {
      for (let col = 0; col < PUZZLE_COLS; col++) {
        const canvas = document.createElement("canvas");
        canvas.className = "puzzle-piece";
        canvas.dataset.row = String(row);
        canvas.dataset.col = String(col);
        const w = cw + pad * 2;
        const h = ch + pad * 2;
        canvas.width = Math.ceil(w * dpr);
        canvas.height = Math.ceil(h * dpr);

        const ctx = canvas.getContext("2d")!;
        ctx.scale(dpr, dpr);
        ctx.translate(pad - col * cw, pad - row * ch);
        const path = piecePath(edges, row, col);
        ctx.save();
        ctx.clip(path);
        drawCover(ctx, this.img, boardW, boardH);
        ctx.restore();
        // feine Kontur, damit die Form auf hellen wie dunklen Bildern sichtbar ist
        ctx.lineJoin = "round";
        ctx.lineWidth = 1.5;
        ctx.strokeStyle = "rgba(255, 255, 255, 0.7)";
        ctx.stroke(path);
        ctx.lineWidth = 0.6;
        ctx.strokeStyle = "rgba(0, 0, 0, 0.35)";
        ctx.stroke(path);

        const piece: Piece = {
          row,
          col,
          el: canvas,
          path,
          relX: 0,
          relY: 0,
          locked: false,
          group: [],
        };
        piece.group.push(piece);
        this.scatterPiece(piece);
        this.bindDrag(piece);
        order.push(piece);
      }
    }

    // in zufälliger Reihenfolge ins DOM (= Stapelreihenfolge)
    shuffle(order).forEach((piece) => {
      piece.el.style.zIndex = String(++this.zTop);
      this.area.appendChild(piece.el);
    });
    this.pieces = order;
    this.applyPositions();
    this.startedAt = performance.now();
    this.updateStats();
    this.timerHandle = window.setInterval(() => this.updateStats(), 1000);
  }

  private positionBoard() {
    const { boardX, boardY, boardW, boardH } = this.layout;
    Object.assign(this.board.style, {
      left: `${boardX}px`,
      top: `${boardY}px`,
      width: `${boardW}px`,
      height: `${boardH}px`,
    });
  }

  private scatterPiece(piece: Piece) {
    const { scatter, boardX, boardY, boardW } = this.layout;
    const x = scatter.x + Math.random() * scatter.w;
    const y = scatter.y + Math.random() * scatter.h;
    piece.relX = (x - boardX) / boardW;
    piece.relY = (y - boardY) / boardW;
  }

  private pieceMetrics() {
    const { boardW, boardH } = this.layout;
    const cw = boardW / PUZZLE_COLS;
    const ch = boardH / PUZZLE_ROWS;
    const pad = Math.min(cw, ch) * PAD;
    return { cw, ch, pad, w: cw + pad * 2, h: ch + pad * 2 };
  }

  private targetRel(piece: Piece) {
    const { cw, ch, pad } = this.pieceMetrics();
    const { boardW } = this.layout;
    return {
      x: (piece.col * cw - pad) / boardW,
      y: (piece.row * ch - pad) / boardW,
    };
  }

  private applyPositions(pieces: Piece[] = this.pieces) {
    const { w, h } = this.pieceMetrics();
    const { boardX, boardY, boardW } = this.layout;
    for (const piece of pieces) {
      piece.el.style.width = `${w}px`;
      piece.el.style.height = `${h}px`;
      const x = boardX + piece.relX * boardW;
      const y = boardY + piece.relY * boardW;
      piece.el.style.transform = `translate(${x}px, ${y}px)`;
    }
  }

  private relayout() {
    if (!this.pieces.length) return;
    this.layout = this.computeLayout();
    this.positionBoard();
    // lose Teile, die nach dem Drehen außerhalb liegen, wieder hereinholen
    const { w, h } = this.pieceMetrics();
    const { boardX, boardY, boardW, areaW, areaH } = this.layout;
    // gruppenweise, damit verbundene Teile zusammenbleiben
    for (const group of new Set(this.pieces.map((p) => p.group))) {
      if (group[0].locked) continue;
      let dx = 0;
      let dy = 0;
      for (const piece of group) {
        const x = boardX + piece.relX * boardW;
        const y = boardY + piece.relY * boardW;
        dx = Math.max(dx, -w * 0.3 - x);
        dx = Math.min(dx, areaW - w * 0.7 - x);
        dy = Math.max(dy, -h * 0.3 - y);
        dy = Math.min(dy, areaH - h * 0.7 - y);
      }
      this.moveGroup(group, dx / boardW, dy / boardW);
    }
    this.applyPositions();
  }

  // Ein Zeiger auf der Spielfläche greift das oberste lose Teil, dessen
  // Umriss (nicht nur der rechteckige Canvas mit seinem durchsichtigen Rand)
  // unter dem Zeiger liegt, samt aller damit verbundenen Teile.
  private onAreaPointerDown = (event: PointerEvent) => {
    if (this.finished) return;
    for (const el of document.elementsFromPoint(event.clientX, event.clientY)) {
      if (!(el instanceof HTMLCanvasElement)) continue;
      const piece = this.pieceByElement.get(el);
      if (!piece || piece.locked || this.isDragged(piece.group)) continue;
      if (!this.hitsPiece(piece, event)) continue;
      event.preventDefault();
      this.startDrag(piece, event);
      return;
    }
  };

  private isDragged(group: Piece[]) {
    for (const drag of this.drags.values()) if (drag.group === group) return true;
    return false;
  }

  private startDrag(piece: Piece, event: PointerEvent) {
    try {
      piece.el.setPointerCapture(event.pointerId);
    } catch {
      // Zeiger schon beendet
    }
    const group = piece.group;
    for (const member of group) {
      member.el.classList.add("is-dragging");
      member.el.style.zIndex = String(++this.zTop);
    }
    this.drags.set(event.pointerId, {
      pointerId: event.pointerId,
      group,
      start: { x: event.clientX, y: event.clientY },
      startRel: group.map((p) => ({ x: p.relX, y: p.relY })),
    });
  }

  private bindDrag(piece: Piece) {
    const el = piece.el;
    this.pieceByElement.set(el, piece);

    el.addEventListener("pointermove", (event) => {
      const drag = this.drags.get(event.pointerId);
      if (!drag) return;
      const { boardW } = this.layout;
      const dx = (event.clientX - drag.start.x) / boardW;
      const dy = (event.clientY - drag.start.y) / boardW;
      drag.group.forEach((member, i) => {
        member.relX = drag.startRel[i].x + dx;
        member.relY = drag.startRel[i].y + dy;
      });
      this.applyPositions(drag.group);
    });

    const end = (event: PointerEvent) => {
      const drag = this.drags.get(event.pointerId);
      if (!drag) return;
      this.drags.delete(event.pointerId);
      drag.group.forEach((member) => member.el.classList.remove("is-dragging"));
      this.afterDrop(drag.group);
    };
    el.addEventListener("pointerup", end);
    el.addEventListener("pointercancel", end);
    el.addEventListener("lostpointercapture", end);
  }

  // Prüft per Umriss, ob der Punkt wirklich auf dem Teil liegt. Der Kontext
  // des Teils hat noch die Zeichen-Transformation, daher passt der Pfad.
  private hitsPiece(piece: Piece, event: PointerEvent) {
    const rect = piece.el.getBoundingClientRect();
    const x = ((event.clientX - rect.left) / rect.width) * piece.el.width;
    const y = ((event.clientY - rect.top) / rect.height) * piece.el.height;
    return piece.el.getContext("2d")!.isPointInPath(piece.path, x, y);
  }

  private moveGroup(group: Piece[], dx: number, dy: number) {
    for (const piece of group) {
      piece.relX += dx;
      piece.relY += dy;
    }
  }

  private snapDistance() {
    const { cw, ch } = this.pieceMetrics();
    return (Math.min(cw, ch) * SNAP_DISTANCE) / this.layout.boardW;
  }

  // Nach dem Loslassen: erst mit passenden Nachbarn verbinden (überall auf
  // der Fläche), dann prüfen, ob die Gruppe auf dem Brett einrastet.
  private afterDrop(group: Piece[]) {
    let connected = false;
    // mehrmals, weil eine größere Gruppe neue Nachbarn erreichen kann
    for (let round = 0; round < 4; round++) {
      const merged = this.connectNeighbours(group);
      if (!merged) break;
      group = merged;
      connected = true;
    }

    if (this.trySnapToBoard(group)) return;

    this.applyPositions(group);
    if (connected) {
      group.forEach((p) => flash(p.el));
      if (navigator.vibrate) navigator.vibrate(10);
    }
  }

  // Sucht ein loses Nachbarteil, das passend neben der Gruppe liegt, schiebt
  // die Gruppe exakt daran und vereint beide Gruppen.
  private connectNeighbours(group: Piece[]): Piece[] | null {
    const { cw, ch } = this.pieceMetrics();
    const { boardW } = this.layout;
    const limit = this.snapDistance();
    const byCell = new Map(this.pieces.map((p) => [`${p.row}:${p.col}`, p]));

    for (const piece of group) {
      for (const [dr, dc] of [[-1, 0], [1, 0], [0, -1], [0, 1]]) {
        const other = byCell.get(`${piece.row + dr}:${piece.col + dc}`);
        if (!other || other.locked || other.group === group) continue;
        if (this.isDragged(other.group)) continue;
        // wo das Nachbarteil relativ zu diesem Teil liegen müsste
        const wantX = piece.relX + (dc * cw) / boardW;
        const wantY = piece.relY + (dr * ch) / boardW;
        const offX = other.relX - wantX;
        const offY = other.relY - wantY;
        if (Math.hypot(offX, offY) > limit) continue;

        this.moveGroup(group, offX, offY);
        const merged = [...other.group, ...group];
        for (const member of merged) {
          member.group = merged;
          member.el.style.zIndex = String(++this.zTop);
        }
        return merged;
      }
    }
    return null;
  }

  private trySnapToBoard(group: Piece[]) {
    const limit = this.snapDistance();
    const piece = group[0];
    const target = this.targetRel(piece);
    const offX = target.x - piece.relX;
    const offY = target.y - piece.relY;
    if (Math.hypot(offX, offY) > limit) return false;

    this.moveGroup(group, offX, offY);
    for (const member of group) {
      member.locked = true;
      member.el.classList.add("is-locked");
      // eingerastete Teile unter die losen legen
      member.el.style.zIndex = "1";
    }
    this.applyPositions(group);
    this.updateStats();
    if (navigator.vibrate) navigator.vibrate(12);

    if (this.pieces.every((p) => p.locked)) this.finish();
    return true;
  }

  private updateStats() {
    const done = this.pieces.filter((p) => p.locked).length;
    this.progress.textContent = `${done} / ${this.pieces.length}`;
    this.timerEl.textContent = formatTime(performance.now() - this.startedAt);
  }

  private finish() {
    this.finished = true;
    window.clearInterval(this.timerHandle);
    this.updateStats();
    this.root.classList.add("is-solved");

    const card = document.createElement("div");
    card.className = "puzzle-done";
    const icon = document.createElement("div");
    icon.className = "puzzle-done-icon";
    icon.innerHTML = '<i class="bi bi-trophy"></i>';
    const heading = document.createElement("h2");
    heading.textContent = t("puzzleSolved");
    const text = document.createElement("p");
    text.textContent = t("puzzleSolvedTime").replace(
      "{time}",
      formatTime(performance.now() - this.startedAt),
    );
    const buttons = document.createElement("div");
    buttons.className = "puzzle-done-buttons";
    const again = document.createElement("button");
    again.type = "button";
    again.className = "puzzle-button puzzle-button--primary";
    again.innerHTML = '<i class="bi bi-arrow-repeat"></i>';
    again.append(t("puzzleAgain"));
    again.addEventListener("click", () => this.restart());
    const close = document.createElement("button");
    close.type = "button";
    close.className = "puzzle-button";
    close.textContent = t("puzzleClose");
    close.addEventListener("click", () => this.close());
    buttons.append(again, close);
    card.append(icon, heading, text, buttons);

    // Kurz das fertige Bild zeigen, dann die Karte
    window.setTimeout(() => {
      if (!this.root.isConnected) return;
      this.root.appendChild(card);
      again.focus({ preventScroll: true });
    }, 700);
  }

  private restart() {
    this.root.querySelector(".puzzle-done")?.remove();
    this.root.classList.remove("is-solved");
    this.pieces.forEach((p) => p.el.remove());
    this.pieces = [];
    this.pieceByElement.clear();
    this.drags.clear();
    this.finished = false;
    window.clearInterval(this.timerHandle);
    this.build();
  }

  close() {
    window.clearInterval(this.timerHandle);
    window.removeEventListener("keydown", this.onKeyDown, true);
    this.resizeObserver.disconnect();
    document.documentElement.classList.remove("puzzle-open");
    this.root.classList.remove("is-visible");
    window.setTimeout(() => this.root.remove(), 200);
    active = null;
    if (this.previousFocus instanceof HTMLElement) {
      this.previousFocus.focus({ preventScroll: true });
    }
  }
}

// Bild wie object-fit: cover auf die Brettfläche zeichnen. Das Brett hat das
// Seitenverhältnis des Fotos, daher wird praktisch nichts abgeschnitten.
function drawCover(
  ctx: CanvasRenderingContext2D,
  img: HTMLImageElement,
  w: number,
  h: number,
) {
  const scale = Math.max(w / img.naturalWidth, h / img.naturalHeight);
  const dw = img.naturalWidth * scale;
  const dh = img.naturalHeight * scale;
  ctx.drawImage(img, (w - dw) / 2, (h - dh) / 2, dw, dh);
}

// kurzes Aufleuchten, wenn Teile zusammengefügt wurden
function flash(el: HTMLElement) {
  el.classList.remove("is-joined");
  void el.offsetWidth;
  el.classList.add("is-joined");
  window.setTimeout(() => el.classList.remove("is-joined"), 400);
}

function shuffle<T>(items: T[]): T[] {
  for (let i = items.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [items[i], items[j]] = [items[j], items[i]];
  }
  return items;
}

function formatTime(ms: number) {
  const total = Math.floor(ms / 1000);
  const minutes = Math.floor(total / 60);
  const seconds = total % 60;
  return `${minutes}:${String(seconds).padStart(2, "0")}`;
}
