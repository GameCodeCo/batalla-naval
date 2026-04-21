/* ================================================================
   BATALLA NAVAL — Logica del juego
   Stack: JavaScript vanilla (ES2022+)
   Sin dependencias externas.
   ================================================================
   Estructura:
   1. Constantes y tipos
   2. Estado global (modelo unico)
   3. Helpers puros (coordenadas, validaciones, RNG)
   4. Persistencia localStorage
   5. Logica de colocacion
   6. Logica de batalla (jugador + IA)
   7. Render del DOM (grids, HUD, dock, log)
   8. Event listeners (mouse + keyboard)
   9. Inicializacion
   ================================================================ */

(() => {
  "use strict";

  /* ---------------------------------------------------------------
     1) CONSTANTES
     --------------------------------------------------------------- */
  const BOARD_SIZE = 10;
  const COL_LABELS = ["A", "B", "C", "D", "E", "F", "G", "H", "I", "J"];

  // Definicion de la flota — mismo orden = orden en el dock
  const FLEET_TEMPLATE = [
    { id: "carrier", name: "Portaaviones", size: 5 },
    { id: "battleship", name: "Acorazado", size: 4 },
    { id: "cruiser", name: "Crucero", size: 3 },
    { id: "submarine", name: "Submarino", size: 3 },
    { id: "destroyer", name: "Destructor", size: 2 },
  ];

  const TOTAL_SHIP_CELLS = FLEET_TEMPLATE.reduce((acc, s) => acc + s.size, 0); // 17

  const STORAGE_KEY = "batalla-naval:v1";
  const THEME_KEY = "batalla-naval:theme";

  const AI_DELAY_MS = 550; // pausa antes del disparo enemigo (legibilidad)

  const PHASE = {
    PLACEMENT: "placement",
    BATTLE: "battle",
    OVER: "over",
  };

  const TURN = {
    PLAYER: "player",
    ENEMY: "enemy",
  };

  /* ---------------------------------------------------------------
     2) ESTADO
     --------------------------------------------------------------- */
  // Un solo objeto de estado — la UI se re-renderiza desde aca
  const state = {
    phase: PHASE.PLACEMENT,
    turn: TURN.PLAYER,
    orientation: "h", // "h" (horizontal) | "v" (vertical)
    activeShipIndex: 0, // indice del barco seleccionado para colocar
    player: {
      ships: [], // [{ id, name, size, cells: [{r,c}], hits: number, sunk: boolean }]
      shots: {}, // key "r,c" -> "hit" | "miss"
    },
    enemy: {
      ships: [],
      shots: {},
    },
    // Selector teclado (jugador dispara; durante colocacion usa propio grid)
    cursor: { board: "enemy", r: 0, c: 0 },
    // Log entries, maximo 30
    log: [],
    // Stats finales
    startedAt: Date.now(),
    turnsPlayed: 0,
  };

  /* ---------------------------------------------------------------
     3) HELPERS
     --------------------------------------------------------------- */
  const coordKey = (r, c) => `${r},${c}`;
  const coordLabel = (r, c) => `${COL_LABELS[c]}${r + 1}`;
  const clamp = (n, min, max) => Math.max(min, Math.min(max, n));

  function randomInt(max) {
    return Math.floor(Math.random() * max);
  }

  /**
   * Calcula las celdas que ocuparia un barco en una posicion/orientacion.
   * Devuelve null si queda fuera del tablero.
   */
  function computeShipCells(r, c, size, orientation) {
    const cells = [];
    for (let i = 0; i < size; i++) {
      const rr = orientation === "v" ? r + i : r;
      const cc = orientation === "h" ? c + i : c;
      if (rr < 0 || rr >= BOARD_SIZE || cc < 0 || cc >= BOARD_SIZE) return null;
      cells.push({ r: rr, c: cc });
    }
    return cells;
  }

  /**
   * Valida que un barco no se solape con otros ya colocados.
   * Se podria agregar "no tocar otro barco" pero las reglas clasicas lo permiten,
   * asi que mantenemos solo no-overlap.
   */
  function isPlacementValid(cells, existingShips) {
    if (!cells) return false;
    const occupied = new Set();
    for (const ship of existingShips) {
      for (const cell of ship.cells) occupied.add(coordKey(cell.r, cell.c));
    }
    return cells.every((c) => !occupied.has(coordKey(c.r, c.c)));
  }

  /** Coloca aleatoriamente toda la flota en un tablero vacio. */
  function randomizeFleet() {
    const ships = [];
    let attempts = 0;

    for (const template of FLEET_TEMPLATE) {
      let placed = false;
      while (!placed && attempts < 1000) {
        attempts++;
        const orientation = Math.random() < 0.5 ? "h" : "v";
        const r = randomInt(BOARD_SIZE);
        const c = randomInt(BOARD_SIZE);
        const cells = computeShipCells(r, c, template.size, orientation);
        if (isPlacementValid(cells, ships)) {
          ships.push({
            id: template.id,
            name: template.name,
            size: template.size,
            cells,
            hits: 0,
            sunk: false,
            orientation,
          });
          placed = true;
        }
      }
      if (!placed) return null; // improbable, pero no quedamos en loop
    }
    return ships;
  }

  /* ---------------------------------------------------------------
     4) PERSISTENCIA
     --------------------------------------------------------------- */
  function saveState() {
    try {
      const snapshot = {
        phase: state.phase,
        turn: state.turn,
        orientation: state.orientation,
        activeShipIndex: state.activeShipIndex,
        player: state.player,
        enemy: state.enemy,
        log: state.log,
        startedAt: state.startedAt,
        turnsPlayed: state.turnsPlayed,
      };
      localStorage.setItem(STORAGE_KEY, JSON.stringify(snapshot));
    } catch {
      // localStorage desactivado / cuota llena — continuamos sin persistir
    }
  }

  function loadState() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return false;
      const data = JSON.parse(raw);
      if (!data || !data.phase) return false;
      Object.assign(state, data);
      return true;
    } catch {
      return false;
    }
  }

  function clearState() {
    try {
      localStorage.removeItem(STORAGE_KEY);
    } catch {
      /* noop */
    }
  }

  /* ---------------------------------------------------------------
     5) DISPARO + IA
     --------------------------------------------------------------- */
  /**
   * Ejecuta un disparo de `attacker` contra `defender`.
   * Devuelve { result: "hit"|"miss"|"already", sunkShip: ship|null }
   */
  function resolveShot(defender, attackerShots, r, c) {
    const key = coordKey(r, c);
    if (attackerShots[key]) return { result: "already", sunkShip: null };

    const shipHit = defender.ships.find((s) =>
      s.cells.some((cell) => cell.r === r && cell.c === c),
    );

    if (shipHit) {
      shipHit.hits++;
      attackerShots[key] = "hit";
      if (shipHit.hits >= shipHit.size) {
        shipHit.sunk = true;
        return { result: "hit", sunkShip: shipHit };
      }
      return { result: "hit", sunkShip: null };
    }

    attackerShots[key] = "miss";
    return { result: "miss", sunkShip: null };
  }

  /** IA aleatoria que evita repetir celdas. */
  function enemyChooseShot() {
    const available = [];
    for (let r = 0; r < BOARD_SIZE; r++) {
      for (let c = 0; c < BOARD_SIZE; c++) {
        if (!state.enemy.shots[coordKey(r, c)]) available.push({ r, c });
      }
    }
    if (available.length === 0) return null;
    return available[randomInt(available.length)];
  }

  function checkVictory(defender) {
    return defender.ships.length > 0 && defender.ships.every((s) => s.sunk);
  }

  /* ---------------------------------------------------------------
     6) TRANSICIONES DE FASE
     --------------------------------------------------------------- */
  function startBattle() {
    state.phase = PHASE.BATTLE;
    state.turn = TURN.PLAYER;
    state.cursor = { board: "enemy", r: 0, c: 0 };
    addLog({ who: "system", text: "Comienza la batalla. ¡Tu turno!" });
    saveState();
    render();
  }

  function endGame(winner) {
    state.phase = PHASE.OVER;
    saveState();
    render();
    showResultModal(winner);
  }

  function resetGame({ keepPlayerShips = false } = {}) {
    // Preservamos o reseteamos la flota del jugador
    const preservedShips = keepPlayerShips ? state.player.ships : [];

    state.phase = PHASE.PLACEMENT;
    state.turn = TURN.PLAYER;
    state.orientation = "h";
    state.activeShipIndex = 0;
    state.player = { ships: preservedShips, shots: {} };
    state.enemy = { ships: [], shots: {} };
    state.cursor = { board: "player", r: 0, c: 0 };
    state.log = [];
    state.startedAt = Date.now();
    state.turnsPlayed = 0;

    clearState();
    hideModal(dom.resultModal);
    render();
  }

  /* ---------------------------------------------------------------
     7) DOM REFS
     --------------------------------------------------------------- */
  const dom = {
    themeToggle: document.getElementById("themeToggle"),
    helpToggle: document.getElementById("helpToggle"),
    helpModal: document.getElementById("helpModal"),
    helpClose: document.getElementById("helpClose"),

    phaseChip: document.getElementById("phaseChip"),
    phaseLabel: document.getElementById("phaseLabel"),
    turnChip: document.getElementById("turnChip"),
    turnLabel: document.getElementById("turnLabel"),
    scorePlayer: document.getElementById("scorePlayer"),
    scoreEnemy: document.getElementById("scoreEnemy"),
    scoreTotalPlayer: document.getElementById("scoreTotalPlayer"),
    scoreTotalEnemy: document.getElementById("scoreTotalEnemy"),
    resetBtn: document.getElementById("resetBtn"),

    placementDock: document.getElementById("placementDock"),
    fleetList: document.getElementById("fleetList"),
    rotateBtn: document.getElementById("rotateBtn"),
    randomBtn: document.getElementById("randomBtn"),
    readyBtn: document.getElementById("readyBtn"),
    orientationLabel: document.getElementById("orientationLabel"),
    dockHint: document.getElementById("dockHint"),

    playerGrid: document.getElementById("playerGrid"),
    enemyGrid: document.getElementById("enemyGrid"),
    playerMeta: document.getElementById("playerMeta"),
    enemyMeta: document.getElementById("enemyMeta"),

    logList: document.getElementById("logList"),

    toast: document.getElementById("toast"),
    toastText: document.getElementById("toastText"),

    resultModal: document.getElementById("resultModal"),
    modalTitle: document.getElementById("modalTitle"),
    modalBody: document.getElementById("modalBody"),
    modalArt: document.getElementById("modalArt"),
    modalStats: document.getElementById("modalStats"),
    modalPlayAgain: document.getElementById("modalPlayAgain"),
  };

  // Inicializamos las grillas (labels + 100 celdas) una sola vez
  function buildGrid(gridEl, boardName) {
    gridEl.innerHTML = "";

    // Corner
    const corner = document.createElement("div");
    corner.className = "board__corner";
    gridEl.appendChild(corner);

    // Column labels (A-J)
    for (let c = 0; c < BOARD_SIZE; c++) {
      const label = document.createElement("div");
      label.className = "board__label";
      label.textContent = COL_LABELS[c];
      gridEl.appendChild(label);
    }

    // Rows
    for (let r = 0; r < BOARD_SIZE; r++) {
      // Row label
      const rowLabel = document.createElement("div");
      rowLabel.className = "board__label";
      rowLabel.textContent = String(r + 1);
      gridEl.appendChild(rowLabel);

      for (let c = 0; c < BOARD_SIZE; c++) {
        const cell = document.createElement("button");
        cell.type = "button";
        cell.className = "cell";
        cell.dataset.r = String(r);
        cell.dataset.c = String(c);
        cell.dataset.board = boardName;
        cell.setAttribute("role", "gridcell");
        cell.setAttribute("aria-label", `${coordLabel(r, c)}, agua`);
        gridEl.appendChild(cell);
      }
    }
  }

  /* ---------------------------------------------------------------
     8) RENDER
     --------------------------------------------------------------- */
  function render() {
    renderPhase();
    renderFleetDock();
    renderBoard("player");
    renderBoard("enemy");
    renderScores();
    renderLog();
    renderCursor();
    renderMeta();
  }

  function renderPhase() {
    dom.phaseChip.dataset.phase = state.phase;

    const labels = {
      [PHASE.PLACEMENT]: "Colocacion",
      [PHASE.BATTLE]: "Batalla",
      [PHASE.OVER]: "Terminado",
    };
    dom.phaseLabel.textContent = labels[state.phase];

    // Turn chip visible solo en batalla
    if (state.phase === PHASE.BATTLE) {
      dom.turnChip.hidden = false;
      dom.turnChip.dataset.turn = state.turn;
      dom.turnLabel.textContent = state.turn === TURN.PLAYER ? "Tu turno" : "Turno del enemigo";
    } else {
      dom.turnChip.hidden = true;
    }

    // Board highlights activos
    dom.playerGrid.parentElement.classList.toggle(
      "board--active",
      state.phase === PHASE.BATTLE && state.turn === TURN.ENEMY,
    );
    dom.enemyGrid.parentElement.classList.toggle(
      "board--active",
      state.phase === PHASE.BATTLE && state.turn === TURN.PLAYER,
    );

    // Dock visibility
    dom.placementDock.hidden = state.phase !== PHASE.PLACEMENT;

    // Enemy grid activo solo en batalla y turno jugador
    dom.enemyGrid.classList.toggle(
      "board__grid--disabled",
      state.phase !== PHASE.BATTLE || state.turn !== TURN.PLAYER,
    );

    // Player grid solo permite clicks en placement
    dom.playerGrid.classList.toggle("board__grid--disabled", state.phase !== PHASE.PLACEMENT);
  }

  function renderFleetDock() {
    if (state.phase !== PHASE.PLACEMENT) return;

    dom.orientationLabel.textContent = state.orientation === "h" ? "horizontal" : "vertical";

    dom.fleetList.innerHTML = "";

    FLEET_TEMPLATE.forEach((template, idx) => {
      const placed = state.player.ships.some((s) => s.id === template.id);
      const isActive = idx === state.activeShipIndex && !placed;

      const li = document.createElement("li");

      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "fleet__item";
      if (isActive) btn.classList.add("fleet__item--active");
      if (placed) btn.classList.add("fleet__item--placed");
      btn.disabled = placed;
      btn.dataset.shipIndex = String(idx);
      btn.setAttribute("aria-pressed", String(isActive));

      // Icon: mini barco
      const icon = document.createElement("span");
      icon.className = "fleet__icon";
      icon.setAttribute("aria-hidden", "true");
      for (let i = 0; i < template.size; i++) {
        const cell = document.createElement("span");
        cell.className = "fleet__cell";
        icon.appendChild(cell);
      }

      const meta = document.createElement("span");
      meta.className = "fleet__meta";
      const name = document.createElement("span");
      name.className = "fleet__name";
      name.textContent = template.name;
      const size = document.createElement("span");
      size.className = "fleet__size";
      size.textContent = `${template.size} casillas`;
      meta.appendChild(name);
      meta.appendChild(size);

      // Check icon (colocado)
      const check = document.createElement("span");
      check.className = "fleet__check";
      check.innerHTML =
        '<svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><path d="M5 12l5 5L20 7" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"/></svg>';

      btn.appendChild(icon);
      btn.appendChild(meta);
      btn.appendChild(check);
      li.appendChild(btn);
      dom.fleetList.appendChild(li);
    });

    // Estado del boton Listo
    const allPlaced = state.player.ships.length === FLEET_TEMPLATE.length;
    dom.readyBtn.disabled = !allPlaced;

    if (allPlaced) {
      dom.dockHint.textContent = "¡Tu flota esta lista! Presioná 'Listo' para zarpar.";
    } else {
      dom.dockHint.textContent =
        "Tocá una casilla para colocar el barco. Presioná R o el boton para rotar.";
    }
  }

  function renderBoard(boardName) {
    const gridEl = boardName === "player" ? dom.playerGrid : dom.enemyGrid;
    const ships = boardName === "player" ? state.player.ships : state.enemy.ships;
    const shotsAgainst =
      boardName === "player" ? state.enemy.shots : state.player.shots; /* disparos que recibe */

    // Mapa r,c -> ship para lookup rapido
    const cellToShip = new Map();
    for (const ship of ships) {
      for (const { r, c } of ship.cells) cellToShip.set(coordKey(r, c), ship);
    }

    const cells = gridEl.querySelectorAll(".cell");
    for (const cell of cells) {
      const r = Number(cell.dataset.r);
      const c = Number(cell.dataset.c);
      const key = coordKey(r, c);
      const ship = cellToShip.get(key);
      const shot = shotsAgainst[key];

      // Limpia clases que dependen de estado
      cell.classList.remove(
        "cell--ship",
        "cell--hit",
        "cell--miss",
        "cell--sunk",
        "cell--preview-valid",
        "cell--preview-invalid",
      );

      let ariaLabel = coordLabel(r, c);

      if (ship && (boardName === "player" || ship.sunk)) {
        cell.classList.add("cell--ship");
        if (boardName === "player") ariaLabel += `, ${ship.name}`;
      }

      if (shot === "hit") {
        cell.classList.add("cell--hit");
        ariaLabel += ", tocado";
        if (ship && ship.sunk) {
          cell.classList.add("cell--sunk");
          ariaLabel = `${coordLabel(r, c)}, ${ship.name} hundido`;
        }
      } else if (shot === "miss") {
        cell.classList.add("cell--miss");
        ariaLabel += ", agua";
      } else if (!shot && boardName === "player" && !ship) {
        ariaLabel += ", agua";
      } else if (!shot && boardName === "enemy") {
        ariaLabel += ", sin explorar";
      }

      cell.setAttribute("aria-label", ariaLabel);
    }
  }

  function renderScores() {
    // Impactos = disparos del jugador marcados como hit
    const playerHits = Object.values(state.player.shots).filter((v) => v === "hit").length;
    const enemyHits = Object.values(state.enemy.shots).filter((v) => v === "hit").length;
    dom.scorePlayer.textContent = String(playerHits);
    dom.scoreEnemy.textContent = String(enemyHits);
    dom.scoreTotalPlayer.textContent = String(TOTAL_SHIP_CELLS);
    dom.scoreTotalEnemy.textContent = String(TOTAL_SHIP_CELLS);
  }

  function renderMeta() {
    // Barcos restantes en cada tablero
    const playerAlive = state.player.ships.filter((s) => !s.sunk).length;
    const enemyAlive = state.enemy.ships.filter((s) => !s.sunk).length;

    if (state.phase === PHASE.PLACEMENT) {
      dom.playerMeta.textContent = `${state.player.ships.length}/5 colocados`;
      dom.enemyMeta.textContent = "Esperando colocacion...";
    } else {
      dom.playerMeta.textContent = `${playerAlive} ${
        playerAlive === 1 ? "barco" : "barcos"
      } restantes`;
      dom.enemyMeta.textContent = `${enemyAlive} ${
        enemyAlive === 1 ? "barco" : "barcos"
      } restantes`;
    }
  }

  function renderLog() {
    dom.logList.innerHTML = "";
    if (state.log.length === 0) {
      const li = document.createElement("li");
      li.className = "log__empty";
      li.textContent =
        state.phase === PHASE.PLACEMENT
          ? "La batalla aun no empieza."
          : "Nada por aca... todavia.";
      dom.logList.appendChild(li);
      return;
    }

    // Mostramos ultimos 20 en orden cronologico inverso (mas reciente arriba)
    const recent = state.log.slice(-20).reverse();
    for (const entry of recent) {
      const li = document.createElement("li");
      li.className = `log__item log__item--${entry.who}`;
      if (entry.result) li.classList.add(`log__item--${entry.result}`);

      const marker = document.createElement("span");
      marker.className = "log__marker";
      li.appendChild(marker);

      if (entry.coord) {
        const coord = document.createElement("span");
        coord.className = "log__coord";
        coord.textContent = entry.coord;
        li.appendChild(coord);
      }

      const text = document.createElement("span");
      text.textContent = entry.text;
      li.appendChild(text);

      dom.logList.appendChild(li);
    }
  }

  function renderCursor() {
    // Limpia selector viejo
    document.querySelectorAll(".cell--selected").forEach((el) => {
      el.classList.remove("cell--selected");
    });

    const { board, r, c } = state.cursor;
    // Solo mostramos cursor si el grid target esta activo
    const isPlayerCursor = board === "player" && state.phase === PHASE.PLACEMENT;
    const isEnemyCursor =
      board === "enemy" && state.phase === PHASE.BATTLE && state.turn === TURN.PLAYER;
    if (!isPlayerCursor && !isEnemyCursor) return;

    const grid = board === "player" ? dom.playerGrid : dom.enemyGrid;
    const cell = grid.querySelector(`.cell[data-r="${r}"][data-c="${c}"]`);
    if (cell) cell.classList.add("cell--selected");
  }

  /* ---------------------------------------------------------------
     9) PLACEMENT HELPERS (UI)
     --------------------------------------------------------------- */
  function getActiveTemplate() {
    // Busca el primer barco NO colocado a partir de activeShipIndex
    for (let i = state.activeShipIndex; i < FLEET_TEMPLATE.length; i++) {
      if (!state.player.ships.some((s) => s.id === FLEET_TEMPLATE[i].id)) {
        state.activeShipIndex = i;
        return FLEET_TEMPLATE[i];
      }
    }
    // Si no hay mas desde activeShipIndex, buscamos desde 0
    for (let i = 0; i < FLEET_TEMPLATE.length; i++) {
      if (!state.player.ships.some((s) => s.id === FLEET_TEMPLATE[i].id)) {
        state.activeShipIndex = i;
        return FLEET_TEMPLATE[i];
      }
    }
    return null;
  }

  function clearPreview() {
    dom.playerGrid.querySelectorAll(".cell").forEach((el) => {
      el.classList.remove("cell--preview-valid", "cell--preview-invalid");
    });
  }

  function showPreview(r, c) {
    if (state.phase !== PHASE.PLACEMENT) return;
    clearPreview();
    const template = getActiveTemplate();
    if (!template) return;
    const cells = computeShipCells(r, c, template.size, state.orientation);
    const valid = isPlacementValid(cells, state.player.ships);

    const targets = cells || [{ r, c }];
    const cls = valid ? "cell--preview-valid" : "cell--preview-invalid";
    for (const { r: rr, c: cc } of targets) {
      const cell = dom.playerGrid.querySelector(`.cell[data-r="${rr}"][data-c="${cc}"]`);
      if (cell) cell.classList.add(cls);
    }
  }

  function placeActiveShipAt(r, c) {
    const template = getActiveTemplate();
    if (!template) return false;
    const cells = computeShipCells(r, c, template.size, state.orientation);
    if (!isPlacementValid(cells, state.player.ships)) {
      flashInvalid();
      return false;
    }

    state.player.ships.push({
      id: template.id,
      name: template.name,
      size: template.size,
      cells,
      hits: 0,
      sunk: false,
      orientation: state.orientation,
    });

    // Aplicamos animacion just-placed
    requestAnimationFrame(() => {
      for (const { r: rr, c: cc } of cells) {
        const cell = dom.playerGrid.querySelector(`.cell[data-r="${rr}"][data-c="${cc}"]`);
        if (cell) {
          cell.classList.add("cell--just-placed");
          setTimeout(() => cell.classList.remove("cell--just-placed"), 320);
        }
      }
    });

    // Siguiente barco automaticamente
    getActiveTemplate();

    clearPreview();
    saveState();
    render();
    return true;
  }

  function flashInvalid() {
    showToast("Posicion invalida");
  }

  /* ---------------------------------------------------------------
     10) TOAST
     --------------------------------------------------------------- */
  let toastTimer = null;
  function showToast(text, duration = 2200) {
    dom.toastText.textContent = text;
    dom.toast.hidden = false;
    // Forzar reflow para que la transicion se active en cold start
    void dom.toast.offsetWidth;
    dom.toast.classList.add("toast--visible");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => {
      dom.toast.classList.remove("toast--visible");
      setTimeout(() => {
        dom.toast.hidden = true;
      }, 300);
    }, duration);
  }

  /* ---------------------------------------------------------------
     11) MODALES
     --------------------------------------------------------------- */
  function showModal(modalEl) {
    modalEl.hidden = false;
    // Focus al boton principal
    const focusTarget = modalEl.querySelector(".btn--accent");
    if (focusTarget) setTimeout(() => focusTarget.focus(), 50);
  }

  function hideModal(modalEl) {
    modalEl.hidden = true;
  }

  function showResultModal(winner) {
    const isWin = winner === "player";
    dom.modalTitle.textContent = isWin ? "¡Victoria!" : "Derrota";
    dom.modalBody.textContent = isWin
      ? "Hundiste toda la flota enemiga. Una comandante nacida del mar."
      : "El enemigo hundio tu ultima nave. Otra partida para vengar la honra.";

    dom.modalArt.className = "modal__art" + (isWin ? "" : " modal__art--loss");
    dom.modalArt.textContent = isWin ? "★" : "✕";

    // Stats
    const playerHits = Object.values(state.player.shots).filter((v) => v === "hit").length;
    const playerShots = Object.keys(state.player.shots).length;
    const accuracy = playerShots ? Math.round((playerHits / playerShots) * 100) : 0;

    dom.modalStats.innerHTML = "";
    const stats = [
      { label: "Turnos", value: state.turnsPlayed },
      { label: "Aciertos", value: playerHits },
      { label: "Precision", value: `${accuracy}%` },
    ];
    for (const s of stats) {
      const el = document.createElement("div");
      el.className = "modal__stat";
      el.innerHTML = `<strong>${s.value}</strong><span>${s.label}</span>`;
      dom.modalStats.appendChild(el);
    }

    if (isWin) launchConfetti();
    showModal(dom.resultModal);
  }

  /* ---------------------------------------------------------------
     12) CONFETTI (CSS pure, ligero)
     --------------------------------------------------------------- */
  function launchConfetti() {
    // Respeta reduced-motion
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;

    const container = document.createElement("div");
    container.className = "confetti";
    document.body.appendChild(container);

    const colors = ["#45d1ff", "#7ce3ff", "#34d399", "#fbbf24", "#f87171"];
    for (let i = 0; i < 60; i++) {
      const piece = document.createElement("div");
      piece.className = "confetti__piece";
      piece.style.left = `${Math.random() * 100}%`;
      piece.style.background = colors[randomInt(colors.length)];
      piece.style.animationDelay = `${Math.random() * 600}ms`;
      piece.style.animationDuration = `${1800 + Math.random() * 1200}ms`;
      piece.style.transform = `rotate(${Math.random() * 360}deg)`;
      container.appendChild(piece);
    }

    setTimeout(() => container.remove(), 3500);
  }

  /* ---------------------------------------------------------------
     13) LOG
     --------------------------------------------------------------- */
  function addLog(entry) {
    state.log.push(entry);
    if (state.log.length > 60) state.log = state.log.slice(-60);
  }

  /* ---------------------------------------------------------------
     14) TURNOS
     --------------------------------------------------------------- */
  function playerShootAt(r, c) {
    if (state.phase !== PHASE.BATTLE || state.turn !== TURN.PLAYER) return;
    const key = coordKey(r, c);
    if (state.player.shots[key]) {
      showToast("Ya disparaste ahi");
      return;
    }

    const { result, sunkShip } = resolveShot(state.enemy, state.player.shots, r, c);
    state.turnsPlayed++;

    const coord = coordLabel(r, c);
    const targetCell = dom.enemyGrid.querySelector(`.cell[data-r="${r}"][data-c="${c}"]`);

    if (result === "hit") {
      if (sunkShip) {
        addLog({
          who: "player",
          result: "sunk",
          coord,
          text: `¡Hundiste el ${sunkShip.name}!`,
        });
        showToast(`¡Hundiste el ${sunkShip.name}!`, 2600);
      } else {
        addLog({ who: "player", result: "hit", coord, text: "Tocado." });
      }
      if (targetCell) {
        targetCell.classList.add("cell--just-hit");
        setTimeout(() => targetCell.classList.remove("cell--just-hit"), 450);
      }
    } else {
      addLog({ who: "player", result: "miss", coord, text: "Agua." });
      if (targetCell) {
        targetCell.classList.add("cell--just-miss");
        setTimeout(() => targetCell.classList.remove("cell--just-miss"), 750);
      }
    }

    render();
    saveState();

    if (checkVictory(state.enemy)) {
      setTimeout(() => endGame("player"), 500);
      return;
    }

    // Pasa turno al enemigo con delay
    state.turn = TURN.ENEMY;
    render();
    setTimeout(enemyTurn, AI_DELAY_MS);
  }

  function enemyTurn() {
    if (state.phase !== PHASE.BATTLE || state.turn !== TURN.ENEMY) return;

    const target = enemyChooseShot();
    if (!target) return;

    const { r, c } = target;
    const { result, sunkShip } = resolveShot(state.player, state.enemy.shots, r, c);
    state.turnsPlayed++;

    const coord = coordLabel(r, c);
    const targetCell = dom.playerGrid.querySelector(`.cell[data-r="${r}"][data-c="${c}"]`);

    if (result === "hit") {
      if (sunkShip) {
        addLog({
          who: "enemy",
          result: "sunk",
          coord,
          text: `Hundieron tu ${sunkShip.name}.`,
        });
        showToast(`Hundieron tu ${sunkShip.name}`, 2600);
      } else {
        addLog({ who: "enemy", result: "hit", coord, text: "Te tocaron." });
      }
      if (targetCell) {
        targetCell.classList.add("cell--just-hit");
        setTimeout(() => targetCell.classList.remove("cell--just-hit"), 450);
      }
    } else {
      addLog({ who: "enemy", result: "miss", coord, text: "Fallaron." });
      if (targetCell) {
        targetCell.classList.add("cell--just-miss");
        setTimeout(() => targetCell.classList.remove("cell--just-miss"), 750);
      }
    }

    render();
    saveState();

    if (checkVictory(state.player)) {
      setTimeout(() => endGame("enemy"), 500);
      return;
    }

    // Turno al jugador
    state.turn = TURN.PLAYER;
    render();
  }

  /* ---------------------------------------------------------------
     15) EVENT LISTENERS
     --------------------------------------------------------------- */
  function bindEvents() {
    // Player grid — colocacion
    dom.playerGrid.addEventListener("click", (e) => {
      const cell = e.target.closest(".cell");
      if (!cell) return;
      if (state.phase !== PHASE.PLACEMENT) return;
      const r = Number(cell.dataset.r);
      const c = Number(cell.dataset.c);
      placeActiveShipAt(r, c);
    });

    dom.playerGrid.addEventListener("mousemove", (e) => {
      const cell = e.target.closest(".cell");
      if (!cell || state.phase !== PHASE.PLACEMENT) return;
      const r = Number(cell.dataset.r);
      const c = Number(cell.dataset.c);
      showPreview(r, c);
    });

    dom.playerGrid.addEventListener("mouseleave", clearPreview);

    // Enemy grid — disparar
    dom.enemyGrid.addEventListener("click", (e) => {
      const cell = e.target.closest(".cell");
      if (!cell) return;
      if (state.phase !== PHASE.BATTLE || state.turn !== TURN.PLAYER) return;
      const r = Number(cell.dataset.r);
      const c = Number(cell.dataset.c);
      playerShootAt(r, c);
    });

    // Fleet dock — seleccionar barco activo
    dom.fleetList.addEventListener("click", (e) => {
      const btn = e.target.closest(".fleet__item");
      if (!btn || btn.disabled) return;
      state.activeShipIndex = Number(btn.dataset.shipIndex);
      renderFleetDock();
    });

    // Rotate
    dom.rotateBtn.addEventListener("click", () => {
      state.orientation = state.orientation === "h" ? "v" : "h";
      renderFleetDock();
      clearPreview();
    });

    // Random placement
    dom.randomBtn.addEventListener("click", () => {
      const ships = randomizeFleet();
      if (ships) {
        state.player.ships = ships;
        state.activeShipIndex = FLEET_TEMPLATE.length;
        saveState();
        render();
        showToast("Flota colocada al azar");
      }
    });

    // Listo — iniciar batalla
    dom.readyBtn.addEventListener("click", () => {
      if (state.player.ships.length !== FLEET_TEMPLATE.length) return;
      // Generamos flota enemiga
      const enemyShips = randomizeFleet();
      if (!enemyShips) return;
      state.enemy.ships = enemyShips;
      startBattle();
    });

    // Reset
    dom.resetBtn.addEventListener("click", () => resetGame());

    // Theme toggle
    dom.themeToggle.addEventListener("click", toggleTheme);

    // Help
    dom.helpToggle.addEventListener("click", () => showModal(dom.helpModal));
    dom.helpClose.addEventListener("click", () => hideModal(dom.helpModal));
    dom.helpModal.addEventListener("click", (e) => {
      if (e.target.dataset.close !== undefined) hideModal(dom.helpModal);
    });

    // Modal result
    dom.modalPlayAgain.addEventListener("click", () => resetGame());
    dom.resultModal.addEventListener("click", (e) => {
      if (e.target.dataset.close !== undefined) hideModal(dom.resultModal);
    });

    // Keyboard global
    document.addEventListener("keydown", handleKeydown);

    // Keyboard cursor en grids
    dom.playerGrid.addEventListener("focus", () => {
      state.cursor.board = "player";
      renderCursor();
    });
    dom.enemyGrid.addEventListener("focus", () => {
      state.cursor.board = "enemy";
      renderCursor();
    });
  }

  function handleKeydown(e) {
    // Ignora si el modal de ayuda esta abierto (excepto Escape)
    const helpOpen = !dom.helpModal.hidden;
    const resultOpen = !dom.resultModal.hidden;

    if (e.key === "Escape") {
      if (helpOpen) hideModal(dom.helpModal);
      return;
    }

    if (helpOpen || resultOpen) return;

    // Ignora cuando el usuario esta en un input/textarea
    const target = e.target;
    if (target && (target.tagName === "INPUT" || target.tagName === "TEXTAREA")) return;

    const key = e.key.toLowerCase();

    if (key === "r" && state.phase === PHASE.PLACEMENT) {
      e.preventDefault();
      state.orientation = state.orientation === "h" ? "v" : "h";
      renderFleetDock();
      // Re-preview si ya habia cursor
      if (state.cursor.board === "player") {
        showPreview(state.cursor.r, state.cursor.c);
      }
      return;
    }

    if (key === "n") {
      e.preventDefault();
      resetGame();
      return;
    }

    // Navegacion con flechas
    const movements = {
      arrowup: [-1, 0],
      arrowdown: [1, 0],
      arrowleft: [0, -1],
      arrowright: [0, 1],
    };

    if (movements[key]) {
      const activeGrid =
        state.phase === PHASE.PLACEMENT
          ? "player"
          : state.phase === PHASE.BATTLE && state.turn === TURN.PLAYER
            ? "enemy"
            : null;
      if (!activeGrid) return;

      e.preventDefault();
      state.cursor.board = activeGrid;
      const [dr, dc] = movements[key];
      state.cursor.r = clamp(state.cursor.r + dr, 0, BOARD_SIZE - 1);
      state.cursor.c = clamp(state.cursor.c + dc, 0, BOARD_SIZE - 1);

      // En placement mostramos preview
      if (state.phase === PHASE.PLACEMENT) {
        showPreview(state.cursor.r, state.cursor.c);
      }

      renderCursor();
      return;
    }

    if (key === "enter" || key === " ") {
      if (state.phase === PHASE.PLACEMENT && state.cursor.board === "player") {
        e.preventDefault();
        placeActiveShipAt(state.cursor.r, state.cursor.c);
      } else if (
        state.phase === PHASE.BATTLE &&
        state.turn === TURN.PLAYER &&
        state.cursor.board === "enemy"
      ) {
        e.preventDefault();
        playerShootAt(state.cursor.r, state.cursor.c);
      }
    }
  }

  /* ---------------------------------------------------------------
     16) THEME
     --------------------------------------------------------------- */
  function toggleTheme() {
    const current = document.documentElement.dataset.theme || "dark";
    const next = current === "dark" ? "light" : "dark";
    document.documentElement.dataset.theme = next;
    try {
      localStorage.setItem(THEME_KEY, next);
    } catch {
      /* noop */
    }
  }

  function loadTheme() {
    try {
      const saved = localStorage.getItem(THEME_KEY);
      if (saved === "light" || saved === "dark") {
        document.documentElement.dataset.theme = saved;
      }
    } catch {
      /* noop */
    }
  }

  /* ---------------------------------------------------------------
     17) INIT
     --------------------------------------------------------------- */
  function init() {
    loadTheme();
    buildGrid(dom.playerGrid, "player");
    buildGrid(dom.enemyGrid, "enemy");

    const restored = loadState();
    if (!restored) {
      // Estado limpio = arranque normal
    } else if (state.phase === PHASE.OVER) {
      // Si el juego estaba terminado, limpiamos y empezamos de nuevo
      resetGame();
      return;
    } else if (state.phase === PHASE.BATTLE && state.turn === TURN.ENEMY) {
      // Si refresh en medio del turno enemigo, cedemos al jugador
      state.turn = TURN.PLAYER;
    }

    bindEvents();
    render();
  }

  // Arranque cuando el DOM ya este listo
  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init);
  } else {
    init();
  }
})();
