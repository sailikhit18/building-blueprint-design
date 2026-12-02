/* Blueprint Designer – floor plan editor */
(() => {
  "use strict";
  const BP = window.BP, C = window.BPCatalog, K = window.BPCore, AI = window.BPAI;
  if (!BP || !document.querySelector("#floorplan-canvas")) return;
  const { $, $$, read, write, toast, escapeHTML, clamp, plural, STORAGE } = BP;
  const FT = K.FT, Files = window.BPPlanFiles;
  const SIDE_WORD = { top: "North", bottom: "South", left: "West", right: "East" };

  /* ---------- load the project ---------- */
  let projects = BP.loadProjects();
  let project = projects.find((p) => p.id === read(STORAGE.current, null)) || projects[0];
  const params = new URLSearchParams(location.search);
  if (!project) {
    const req = BP.sanitizeReq(read(STORAGE.requirements, null));
    const now = new Date().toISOString();
    const wantAI = params.has("ai");
    project = { id: BP.uid(), title: wantAI ? "My AI design" : "My blank plan", template: "blank", version: 3, requirements: req, rooms: [], furniture: [], created: now, updated: now };
    projects.unshift(project);
    BP.saveProjects(projects);
  }
  write(STORAGE.current, project.id);
  project.requirements = BP.sanitizeReq(project.requirements);
  project.plot = K.plotDefaults(project.plot);
  project.rooms = (project.rooms || []).map(K.normalizeRoom);
  project.furniture = Array.isArray(project.furniture) ? project.furniture : [];
  if (!project.version || project.version < 2) { // plans from the first version: add an entrance, windows and connecting doors
    if (project.rooms.length) { K.ensureEntrance(project.rooms, project.plot); K.addMissingWindows(project.rooms); K.connectUnreachable(project.rooms); }
  }
  project.version = 3; // v3: six design checks, wall editing – no data changes needed

  const cols = () => Math.floor(project.requirements.width / FT);
  const rows = () => Math.floor(project.requirements.length / FT);
  const plotRect = () => ({ x: 0, y: 0, w: cols(), h: rows() });
  const build = () => K.buildableRect(project.plot, cols(), rows());

  /* ---------- state ---------- */
  let sel = { rooms: [], furniture: null };
  let zoom = 100;
  let showFurniture = true, blueprint = false, showClearance = false, openingTool = "", panEnabled = false;
  let snapFeet = .5;
  const snap = (n) => Math.round(n / snapFeet) * snapFeet;
  const snapCells = (n) => snap(n * FT) / FT;
  let history = [];
  let historyIndex = -1;
  let drag = null;
  let lastRoomId = null;
  let activeTab = "room";
  const canvas = $("#floorplan-canvas");
  const roomsLayer = $("[data-rooms-layer]");
  const openingsLayer = $("[data-openings-layer]");
  const furnitureLayer = $("[data-furniture-layer]");
  const guidesLayer = $("[data-guides-layer]");
  const titleEl = $("[data-project-title]");
  titleEl.textContent = project.title;
  document.title = `${project.title} — Blueprint Designer`;

  const cellPx = () => (22 * zoom) / 100;
  const ftPx = () => cellPx() / FT;
  const roomById = (id) => project.rooms.find((r) => r.id === id) || null;
  const selectedRooms = () => sel.rooms.map(roomById).filter(Boolean);
  const selectedFurniture = () => project.furniture.find((f) => f.id === sel.furniture) || null;
  const nameOf = (room) => room.name.toLowerCase();

  /* ---------- history & saving ---------- */
  const snapshot = () => JSON.stringify({ requirements: project.requirements, plot: project.plot, rooms: project.rooms, furniture: project.furniture });
  function saveHistory() {
    const snap = snapshot();
    if (history[historyIndex] === snap) return;
    history = history.slice(0, historyIndex + 1);
    history.push(snap);
    if (history.length > 120) history.shift();
    historyIndex = history.length - 1;
  }
  function restore(index) {
    historyIndex = index;
    Object.assign(project, JSON.parse(history[index]));
    sel.rooms = sel.rooms.filter((id) => roomById(id));
    if (sel.furniture && !selectedFurniture()) sel.furniture = null;
    persist();
    renderAll();
  }
  function commit(message) {
    saveHistory();
    persist();
    renderAll();
    if (message) toast(message);
  }
  const designChecks = () => [...K.validate(project), ...Files.secondOpinion(project)];
  function persist() {
    const rules = designChecks();
    const passes = rules.filter((r) => r.status === "pass").length;
    projects = BP.loadProjects();
    project.title = titleEl.textContent.trim() || "My home design";
    project.updated = new Date().toISOString();
    project.score = passes;
    project.checks = rules.length;
    project.valid = passes === rules.length && project.rooms.length > 0;
    const plain = JSON.parse(JSON.stringify(project));
    const index = projects.findIndex((p) => p.id === project.id);
    if (index >= 0) projects[index] = plain; else projects.unshift(plain);
    const ok = BP.saveProjects(projects);
    if (!ok) $("[data-save-state]").textContent = "Not saved";
    else if (!(window.BPBackend?.enabled && BP.loggedIn)) $("[data-save-state]").textContent = BP.loggedIn ? "Saved in this browser" : "Saved in this browser (guest)";
    return ok;
  }

  /* ---------- room operations (also used by the AI) ---------- */
  function uniqueName(label) {
    const same = project.rooms.filter((r) => r.name === label || r.name.startsWith(`${label} `));
    return same.length ? `${label} ${same.length + 1}` : label;
  }
  function spotNear(w, h, near, ignoreId) {
    const others = project.rooms.filter((r) => r.id !== ignoreId);
    const areas = [build(), plotRect()];
    for (const area of areas) {
      const spots = [];
      for (let y = area.y; y <= area.y + area.h - h; y++) {
        for (let x = area.x; x <= area.x + area.w - w; x++) {
          const c = { x, y, w, h };
          if (others.every((r) => !K.overlaps(c, r))) spots.push(c);
        }
      }
      if (!spots.length) continue;
      // Never park a new room in front of the main entrance or a garage door
      const doorsOut = project.rooms.filter((r) => r.id !== ignoreId).flatMap((r) => r.openings.filter((o) => o.kind === "entrance" || o.kind === "garage-door").map((o) => K.openingSegment(r, o)));
      const blocks = (c) => doorsOut.some((sg) => {
        const R = K.ftRect(c);
        if (sg.orient === "h") return (R.y === sg.line || R.y + R.h === sg.line) && R.x < sg.b && R.x + R.w > sg.a;
        return (R.x === sg.line || R.x + R.w === sg.line) && R.y < sg.b && R.y + R.h > sg.a;
      });
      const clear = spots.filter((c) => !blocks(c));
      if (clear.length) spots.splice(0, spots.length, ...clear);
      // Prefer spots that share a door-sized wall with the requested room, then with any shared room
      // you can already walk to (hall, living…), so the new room can get a door and pass checks D and F.
      const open = project.rooms.filter((r) => r.id !== ignoreId && K.reachability(project.rooms).open.has(r.id));
      const doorable = (c, r) => (K.sharedSpan({ ...c, id: "_" }, r)?.len || 0) >= 3.5;
      const tier = (c) => (near && doorable(c, near) && !K.isPrivate(near) ? 0 : near && doorable(c, near) ? 1 : open.some((r) => doorable(c, r)) ? 2 : 3);
      const ref = near || open[0] || null;
      const dist = (c) => (ref ? Math.hypot(c.x + w / 2 - (ref.x + ref.w / 2), c.y + h / 2 - (ref.y + ref.h / 2)) : c.y * 1000 + c.x);
      spots.sort((a, b) => tier(a) - tier(b) || dist(a) - dist(b));
      return spots[0];
    }
    return null;
  }
  function addRoom(subId, near = null, silent = false) {
    const sub = C.SUBTYPES[subId];
    if (!sub) return null;
    const w = Math.min(sub.size[0], cols()), h = Math.min(sub.size[1], rows());
    const spot = spotNear(w, h, near);
    if (!spot && silent) return null;
    const room = K.makeRoom(subId, spot ? spot.x : 0, spot ? spot.y : 0, w, h, uniqueName(sub.label));
    project.rooms.push(room);
    if (!project.rooms.some((r) => r.openings.some((o) => o.kind === "entrance"))) K.ensureEntrance(project.rooms, project.plot);
    K.connectUnreachable(project.rooms, { only: [room.id] });
    K.addMissingWindows(project.rooms, { only: [room.id] });
    sel = { rooms: [room.id], furniture: null };
    lastRoomId = room.id;
    if (!silent) commit(spot ? `${room.name} added.` : `${room.name} added – there was no free space, so it overlaps another room.`);
    return room;
  }
  function removeRoom(room) {
    project.furniture = project.furniture.filter((f) => K.roomContaining([room], f) === null);
    project.rooms = project.rooms.filter((r) => r.id !== room.id);
    sel.rooms = sel.rooms.filter((id) => id !== room.id);
  }
  const fits = (rect, ignoreIds) => rect.x >= 0 && rect.y >= 0 && rect.x + rect.w <= cols() && rect.y + rect.h <= rows() && project.rooms.every((r) => ignoreIds.includes(r.id) || !K.overlaps(rect, r));
  function setRect(room, rect) {
    const dx = (rect.x - room.x) * FT, dy = (rect.y - room.y) * FT;
    project.furniture.forEach((f) => { if (K.roomContaining([room], f)) { f.x += dx; f.y += dy; } });
    Object.assign(room, rect);
    room.openings.forEach((o) => K.fitOpening(room, o));
  }
  function resizeRoom(room, how, c) {
    const r = { x: room.x, y: room.y, w: room.w, h: room.h };
    const tries = [];
    const grow = (dw, dh) => { tries.push({ ...r, w: r.w + dw, h: r.h + dh }); tries.push({ ...r, x: r.x - dw, w: r.w + dw, h: r.h + dh }); tries.push({ ...r, y: r.y - dh, w: r.w + dw, h: r.h + dh }); tries.push({ x: r.x - dw, y: r.y - dh, w: r.w + dw, h: r.h + dh }); };
    if (how === "bigger" || how === "larger") { grow(c, c); grow(c, 0); grow(0, c); }
    else if (how === "wider") grow(c, 0);
    else if (how === "longer" || how === "deeper") grow(0, c);
    else if (how === "smaller") { if (r.w >= r.h) tries.push({ ...r, w: r.w - c }); tries.push({ ...r, h: r.h - c }); tries.push({ ...r, w: r.w - c }); }
    else if (how === "narrower") tries.push({ ...r, w: r.w - c });
    else if (how === "shorter") tries.push({ ...r, h: r.h - c });
    const ok = tries.find((t) => t.w >= 2 && t.h >= 2 && fits(t, [room.id]));
    if (!ok) return false;
    setRect(room, ok);
    return true;
  }
  function moveRoomBy(room, dx, dy) {
    const x = clamp(room.x + dx, 0, cols() - room.w), y = clamp(room.y + dy, 0, rows() - room.h);
    K.moveRoom(project, room, x, y);
  }
  function placeNear(room, target) {
    const spot = spotNear(room.w, room.h, target, room.id) || spotNear(room.h, room.w, target, room.id);
    if (!spot) return false;
    if (spot.w !== room.w) rotateRoom(room);
    K.moveRoom(project, room, spot.x, spot.y);
    K.connectUnreachable(project.rooms, { only: [room.id] });
    return true;
  }
  function swapRooms(a, b) {
    const ra = { x: a.x, y: a.y, w: a.w, h: a.h }, rb = { x: b.x, y: b.y, w: b.w, h: b.h };
    const fa = project.furniture.filter((f) => K.roomContaining([a], f));
    const fb = project.furniture.filter((f) => K.roomContaining([b], f));
    project.furniture = project.furniture.filter((f) => !fa.includes(f) && !fb.includes(f));
    Object.assign(a, rb); Object.assign(b, ra);
    a.openings = a.openings.filter((o) => K.isWindow(o.kind)).map((o) => K.fitOpening(a, o));
    b.openings = b.openings.filter((o) => K.isWindow(o.kind)).map((o) => K.fitOpening(b, o));
    if (!project.rooms.some((r) => r.openings.some((o) => o.kind === "entrance"))) K.ensureEntrance(project.rooms, project.plot);
    K.connectUnreachable(project.rooms);
    K.addMissingWindows(project.rooms, { only: [a.id, b.id] });
    if (fa.length) project.furniture.push(...K.furnishRoom(a, project.rooms));
    if (fb.length) project.furniture.push(...K.furnishRoom(b, project.rooms));
  }
  function rotateRoom(room) {
    const R = K.ftRect(room);
    const rcx = R.x + R.w / 2, rcy = R.y + R.h / 2;
    const inside = project.furniture.filter((f) => K.roomContaining([room], f));
    const nw = room.h, nh = room.w;
    const nx = clamp(snapCells(room.x + room.w / 2 - nw / 2), 0, Math.max(0, cols() - nw));
    const ny = clamp(snapCells(room.y + room.h / 2 - nh / 2), 0, Math.max(0, rows() - nh));
    // Vertical edges reverse their start point when turning clockwise.
    room.openings.forEach((o) => {
      const len = K.wallLength(room, o.side);
      if (o.side === "right" || o.side === "left") {
        o.offset = len - o.offset - o.width;
        if (o.kind === "door" || o.kind === "entrance") o.swing = o.swing === "right" ? "left" : "right";
      }
      o.side = K.rotateSideCW(o.side);
    });
    room.w = nw; room.h = nh; room.x = nx; room.y = ny;
    room.openings.forEach((o) => K.fitOpening(room, o));
    const N = K.ftRect(room);
    const ncx = N.x + N.w / 2, ncy = N.y + N.h / 2;
    inside.forEach((f) => {
      const fx = f.x + f.w / 2 - rcx, fy = f.y + f.h / 2 - rcy;
      const {w,h} = f;
      f.angle = ((f.angle || 0) + 90) % 360;
      f.x = K.round1(ncx - fy - w / 2);
      f.y = K.round1(ncy + fx - h / 2);
    });
  }
  function duplicateRooms(list) {
    const ids = [];
    list.forEach((room) => {
      const spot = spotNear(room.w, room.h, room);
      if (!spot) return;
      const copy = JSON.parse(JSON.stringify(room));
      copy.id = K.newId(room.type);
      copy.name = uniqueName(C.subtypeOf(room).label);
      copy.x = spot.x; copy.y = spot.y; copy.locked = false;
      copy.openings = copy.openings.filter((o) => o.kind !== "entrance").map((o) => ({ ...o, id: K.newId("op") }));
      project.furniture.filter((f) => K.roomContaining([room], f)).forEach((f) => project.furniture.push({ ...f, id: K.newId("fu"), x: f.x + (spot.x - room.x) * FT, y: f.y + (spot.y - room.y) * FT }));
      project.rooms.push(copy);
      K.connectUnreachable(project.rooms, { only: [copy.id] });
      ids.push(copy.id);
    });
    return ids;
  }
  function furnish(room) {
    const targets = room ? [room] : project.rooms;
    targets.forEach((r) => {
      project.furniture = project.furniture.filter((f) => K.roomContaining([r], f) === null);
      project.furniture.push(...K.furnishRoom(r, project.rooms));
    });
  }

  /* ---------- rendering ---------- */
  function renderAll() {
    renderCanvas();
    renderInspector();
    renderChecks();
    renderPlotPanel();
    updateHistoryButtons();
  }
  function updateHistoryButtons() {
    $("[data-undo]").disabled = historyIndex <= 0;
    $("[data-redo]").disabled = historyIndex >= history.length - 1;
    $("[data-delete-selection]").disabled = !sel.rooms.length && !sel.furniture;
  }

  function renderCanvas() {
    canvas.style.setProperty("--cols", cols());
    canvas.style.setProperty("--rows", rows());
    canvas.style.setProperty("--cell", `${cellPx()}px`);
    $("[data-plot-width]").textContent = project.requirements.width;
    $("[data-plot-length]").textContent = project.requirements.length;
    canvas.style.setProperty("--snap", ftPx() * snapFeet + "px");
    renderSetbacks();
    renderRooms();
    renderOverlays();
    $("[data-canvas-room-count]").textContent = plural(project.rooms.length, "room");
    $(".canvas-empty-hint").hidden = project.rooms.length > 0;
  }

  function renderSetbacks() {
    const s = K.setbackCells(project.plot);
    const layer = $("[data-setback-layer]");
    layer.innerHTML = K.SIDES.filter((side) => s[side] > 0).map((side) => {
      const style = { top: `left:0;right:0;top:0;height:calc(var(--cell) * ${s.top})`, bottom: `left:0;right:0;bottom:0;height:calc(var(--cell) * ${s.bottom})`,
        left: `top:0;bottom:0;left:0;width:calc(var(--cell) * ${s.left})`, right: `top:0;bottom:0;right:0;width:calc(var(--cell) * ${s.right})` }[side];
      return `<div class="setback-band" style="${style}"></div>`;
    }).join("");
  }

  function renderRooms() {
    roomsLayer.innerHTML = "";
    const single = sel.rooms.length === 1 ? sel.rooms[0] : null;
    const flagged = new Set(designChecks().filter((r) => r.status === "fail").flatMap((r) => r.offenders));
    project.rooms.forEach((room) => {
      const el = document.createElement("div");
      const cat = C.categoryOf(room);
      el.className = `canvas-room room-${cat}-block${sel.rooms.includes(room.id) ? " selected" : ""}${room.locked ? " locked" : ""}${flagged.has(room.id) ? " has-issue" : ""}`;
      el.dataset.roomId = room.id;
      el.tabIndex = 0;
      el.setAttribute("role", "button");
      el.setAttribute("aria-label", `${room.name}, ${room.w * FT} by ${room.h * FT} feet${room.locked ? ", locked" : ""}`);
      el.style.cssText = `--x:${room.x};--y:${room.y};--w:${room.w};--h:${room.h}`;
      el.innerHTML = `<span class="room-name"></span><span class="room-size">${room.w * FT}' × ${room.h * FT}'</span>${room.locked ? '<span class="room-lock" aria-hidden="true">🔒</span>' : ""}`;
      $(".room-name", el).textContent = room.name;
      if (single === room.id && !room.locked) {
        ["n", "e", "s", "w", "nw", "ne", "sw", "se"].forEach((dir) => {
          const h = document.createElement("span");
          h.className = `rz rz-${dir}`;
          h.dataset.resize = dir;
          h.setAttribute("aria-hidden", "true");
          el.append(h);
        });
      }
      roomsLayer.append(el);
    });
  }

  function renderOverlays() {
    const px = ftPx();
    // doors, windows and archways
    openingsLayer.innerHTML = project.rooms.flatMap((room) => room.openings.map((o) => {
      const s = K.openingSegment(room, o);
      const len = o.width * px;
      const kind = o.kind;
      const handle = `data-op-id="${o.id}" data-op-room="${room.id}" title="${C.OPENING_TYPES[kind].label} – drag along the wall to move it"`;
      const active = drag?.type === "opening" && drag.o.id === o.id ? " op-active" : "";
      const vertical = s.orient === "v";
      const left = (vertical ? s.line : s.a) * px - (vertical ? 6 : 0), top = (vertical ? s.a : s.line) * px - (vertical ? 0 : 6);
      let html = '<span class="op op-hit' + active + '" ' + handle + ' style="left:' + left + 'px;top:' + top + 'px;width:' + (vertical ? 12 : len) + 'px;height:' + (vertical ? len : 12) + 'px"></span>';
      if (kind === "entrance") html += `<span class="entry-tag" style="left:${(s.orient === "h" ? (s.a + s.b) / 2 : s.line) * px}px;top:${(s.orient === "h" ? s.line : (s.a + s.b) / 2) * px}px">Entry</span>`;
      return html;
    })).join("");

    const colors = Files.theme(blueprint);
    openingsLayer.insertAdjacentHTML("afterbegin", '<svg class="architectural-symbols" viewBox="0 0 ' + cols()*FT + " " + rows()*FT + '" aria-hidden="true">' + project.rooms.flatMap((room) => room.openings.map((o) => Files.openingGraphics(room, o, colors))).join("") + "</svg>");
    // room names float above the furniture
    openingsLayer.insertAdjacentHTML("beforeend", project.rooms.map((room) => {
      const R = K.ftRect(room);
      const w = R.w * px;
      if (w < 34 || R.h * px < 26) return "";
      return `<span class="room-label${sel.rooms.includes(room.id) ? " is-selected" : ""}" style="left:${(R.x + R.w / 2) * px}px;top:${R.y * px + 5}px;max-width:${w - 8}px">${escapeHTML(room.name)}<small>${room.w * FT}′ × ${room.h * FT}′ · ${room.w * room.h * FT * FT} sq ft</small></span>`;
    }).join(""));

    // furniture
    furnitureLayer.hidden = !showFurniture;
    furnitureLayer.innerHTML = "";
    const clashes = new Set(Files.secondOpinion(project)[0].items.map((item) => item.fixture));
    project.furniture.forEach((f) => {
      const def = C.FURNITURE_BY_ID[f.kind] || { label: f.kind, group: "Living" };
      const el = document.createElement("div");
      el.className = `furn furn-${def.group.toLowerCase()} back-${f.back || "top"}${sel.furniture === f.id ? " selected" : ""}`;
      el.dataset.furnitureId = f.id;
      el.tabIndex = 0;
      el.setAttribute("role", "button");
      el.setAttribute("aria-label", `${def.label}. Drag or use arrow keys to move, R to rotate.`);
      el.title = def.label;
      el.style.cssText = `left:${f.x * px}px;top:${f.y * px}px;width:${f.w * px}px;height:${f.h * px}px`;
      el.style.transform = "rotate(" + (f.angle || 0) + "deg)";
      el.style.setProperty("--clearance", 3 * px + "px");
      el.classList.toggle("show-clearance", showClearance && /bed$|^dining-|^sofa$|^sectional$/.test(f.kind));
      el.classList.toggle("fixture-conflict", clashes.has(f.id));
      el.classList.toggle("fixture-locked", Boolean(f.locked));
      el.insertAdjacentHTML("afterbegin", Files.furnitureShape(f, colors.fixture, colors.ink));
      if (f.w * px > 34 && f.h * px > 14) el.innerHTML += `<span>${escapeHTML(def.label)}</span>`;
      furnitureLayer.append(el);
    });
  }

  function showGuides(rooms) {
    if (!rooms.length) { guidesLayer.innerHTML = ""; return; }
    const ids = rooms.map((r) => r.id);
    const xs = new Set(), ys = new Set();
    rooms.forEach((r) => project.rooms.forEach((o) => {
      if (ids.includes(o.id)) return;
      [o.x, o.x + o.w].forEach((v) => { if (v === r.x || v === r.x + r.w) xs.add(v); });
      [o.y, o.y + o.h].forEach((v) => { if (v === r.y || v === r.y + r.h) ys.add(v); });
    }));
    const c = cellPx();
    guidesLayer.innerHTML = [...xs].map((x) => `<span class="guide guide-v" style="left:${x * c}px"></span>`).join("") + [...ys].map((y) => `<span class="guide guide-h" style="top:${y * c}px"></span>`).join("");
  }

  /* ---------- inspector: selection ---------- */
  const panel = $('[data-inspector="room"]');
  function subtypeOptions(current) {
    return C.ROOM_CATEGORIES.map((cat) => `<optgroup label="${cat.label}">${cat.subtypes.map((s) => `<option value="${s.id}"${s.id === current ? " selected" : ""}>${s.label}</option>`).join("")}</optgroup>`).join("");
  }
  /* ---------- walls, doors & windows ---------- */
  // Walls are room edges. Each wall is split into sections by what lies across it (a room or the outside).
  const openWalls = new Set(); // "<roomId>:<side>" – wall cards kept open between redraws
  const fmtFt = (v) => `${Number.isInteger(v) ? v : v.toFixed(1)} ft`;
  const DIR_WORD = { top: "north", bottom: "south", left: "west", right: "east" };
  const segText = (seg) => `${fmtFt(seg.len)} → ${seg.to ? `${seg.to.name}${seg.outside ? " (outdoor)" : ""}` : "outside"}`;
  function leadText(room, o) {
    const p = K.openingPlacement(project.rooms, room, o);
    if (!p.within) return { text: "Crosses two wall sections – move it fully onto one.", warn: true };
    if ((K.isWindow(o.kind) || o.kind === "entrance" || o.kind === "garage-door") && !p.outside) return { text: `Leads into the ${p.to.name.toLowerCase()} – this needs an outside wall.`, warn: true };
    return { text: p.to ? `Leads to the ${p.to.name.toLowerCase()}${p.outside ? " (outdoor)" : ""}` : "Leads outside", warn: false };
  }
  function openingRow(room, o) {
    const len = K.wallLength(room, o.side);
    const lead = leadText(room, o);
    const label = C.OPENING_TYPES[o.kind].label;
    const from = o.side === "top" || o.side === "bottom" ? "west" : "north";
    return `<div class="opening-row${lead.warn ? " has-warn" : ""}" data-opening="${o.id}">
      <div class="opening-top">
        <select data-op-field="kind" aria-label="${label}: type">${Object.entries(C.OPENING_TYPES).map(([k, v]) => `<option value="${k}"${k === o.kind ? " selected" : ""}>${v.label}</option>`).join("")}</select>
        <select data-op-field="side" aria-label="${label}: wall">${K.SIDES.map((sd) => { const ok = sd === o.side || K.validSegments(project.rooms, room, sd, o.kind).some((seg) => seg.len >= 2); return `<option value="${sd}"${sd === o.side ? " selected" : ""}${ok ? "" : " disabled"}>${SIDE_WORD[sd]} wall${ok ? "" : " – no valid section"}</option>`; }).join("")}</select>
        <button type="button" class="op-delete" data-op-delete aria-label="Remove this ${label.toLowerCase()}">✕</button>
      </div>
      ${Files.doorLeaves(o).length ? '<button type="button" class="chip-button" data-flip-swing>Flip swing</button>' : ""}<p class="opening-lead">${lead.warn ? "⚠ " : "↳ "}${escapeHTML(lead.text)}</p>
      <div class="opening-bottom">
        <label>Position (ft from ${from} end) <input type="range" data-op-field="offset" min="0" max="${Math.max(0, len - o.width)}" step="0.5" value="${o.offset}" aria-valuetext="${o.offset} feet from the ${from} end"></label>
        <label>Width <div class="unit-input"><input type="number" data-op-field="width" min="1.5" max="${len}" step="0.5" value="${o.width}"><span>ft</span></div></label>
      </div>
    </div>`;
  }
  function wallCard(room, side) {
    const segs = K.wallSegments(project.rooms, room, side);
    const ops = room.openings.filter((o) => o.side === side);
    const partner = K.partnerAcross(project.rooms, room, side);
    const hasOutside = segs.some((sg) => sg.outside && sg.len >= 2);
    const out = DIR_WORD[side], back = DIR_WORD[K.OPPOSITE[side]];
    const locked = room.locked ? " disabled" : "";
    return `<details class="wall-card" data-wall="${side}"${openWalls.has(`${room.id}:${side}`) ? " open" : ""}>
      <summary><span class="wall-name">${SIDE_WORD[side]} wall</span><span class="wall-len">${fmtFt(K.wallLength(room, side))}</span><span class="wall-ops">${ops.length ? ops.map((o) => `<i class="op-dot op-dot-${o.kind}" title="${C.OPENING_TYPES[o.kind].label}"></i>`).join("") : "<small>no openings</small>"}</span></summary>
      <div class="wall-segs" aria-label="Wall sections">${segs.map((sg) => `<span class="wall-seg${sg.outside ? " seg-outside" : ""}">${escapeHTML(segText(sg))}</span>`).join("")}</div>
      ${ops.map((o) => openingRow(room, o)).join("")}
      <div class="wall-actions" role="group" aria-label="Add to the ${out} wall">
        <button type="button" class="chip-button" data-wall-add="door">+ Door</button>
        <button type="button" class="chip-button" data-wall-add="window"${hasOutside ? "" : ' disabled title="No outside section on this wall"'}>+ Window</button>
        <button type="button" class="chip-button" data-wall-add="opening">+ Archway</button>
        ${hasOutside ? '<button type="button" class="chip-button" data-wall-add="entrance">+ Main entrance</button>' : ""}
      </div>
      <div class="wall-actions" role="group" aria-label="Move the ${out} wall">
        <button type="button" class="chip-button" data-wall-move="1"${locked}>Move ${out} 2 ft</button>
        <button type="button" class="chip-button" data-wall-move="-1"${locked}>Move ${back} 2 ft</button>
        ${partner ? `<button type="button" class="chip-button danger" data-wall-remove${locked}>Remove wall</button>` : ""}
      </div>
      <p class="panel-note">${partner ? `Shared along its whole length with the ${escapeHTML(partner.name.toLowerCase())}: moving it makes one room bigger and the other smaller, and removing it merges the two rooms.`
        : segs.some((sg) => sg.to) ? "This wall touches other rooms, so it can only move where there’s free space. A wall can be removed only between two rooms that line up exactly, so the merged room stays a rectangle."
        : "An outside wall: move it to grow or shrink the room."}</p>
    </details>`;
  }
  function splitForm(room) {
    const half = Math.max(2, Math.floor(room.w / 2)) * FT;
    return `<details class="wall-card split-card" data-split-box${openWalls.has(`${room.id}:split`) ? " open" : ""}>
      <summary><span class="wall-name">＋ Add a wall</span><span class="wall-ops"><small>split this room in two</small></span></summary>
      <div class="split-fields">
        <label>New wall runs<select data-split-orient><option value="v">north–south</option><option value="h">east–west</option></select></label>
        <label>Distance from the west wall (north–south) or north wall (east–west)<div class="unit-input"><input type="number" data-split-at min="4" step="0.5" value="${half}"><span>ft</span></div></label>
        <label>The new part becomes a<select data-split-type>${subtypeOptions("storage")}</select></label>
        <button type="button" class="btn btn-dark btn-sm btn-full" data-split${room.locked ? " disabled" : ""}>Add wall</button>
      </div>
      <p class="panel-note">A door goes into the new wall so both parts stay reachable – remove it if you don’t want it. Both parts must be at least 4 ft wide.</p>
    </details>`;
  }
  function wallsEditor(room) {
    return `<div class="walls-editor">
      <div class="widget-heading"><div><span class="eyebrow">WALLS, DOORS &amp; WINDOWS</span><h3>${plural(room.openings.length, "opening")}</h3></div></div>
      <p class="panel-note">Open a wall to see what’s on the other side. Doors and windows sit on one wall section; windows and the main entrance need an outside section. You can also drag a door or window along its wall on the plan.</p>
      ${K.SIDES.map((sd) => wallCard(room, sd)).join("")}
      ${splitForm(room)}
    </div>`;
  }

  function renderInspector() {
    const rooms = selectedRooms();
    const f = selectedFurniture();
    if (f) {
      const def = C.FURNITURE_BY_ID[f.kind] || { label: "Furniture" };
      const room = K.roomContaining(project.rooms, f);
      panel.innerHTML = `
        <div class="inspector-heading"><div><span class="eyebrow">SELECTED FURNITURE</span><h2>${escapeHTML(def.label)}</h2></div><button type="button" class="icon-button" data-action="delete" aria-label="Delete">⌫</button></div>
        <p class="panel-note">${f.w}' × ${f.h}' · ${room ? `in the ${escapeHTML(nameOf(room))}` : "not inside a room"}</p>
        <div class="action-row"><button type="button" class="chip-button" data-action="rotate-furniture"${f.locked ? " disabled" : ""}>Rotate 90°</button><button type="button" class="chip-button" data-action="rotate-fine"${f.locked ? " disabled" : ""}>Rotate 15°</button><button type="button" class="chip-button" data-action="lock-fixture" aria-pressed="${Boolean(f.locked)}">${f.locked ? "Unlock" : "Lock position"}</button><button type="button" class="chip-button" data-action="layer-front">Bring to front</button><button type="button" class="chip-button" data-action="layer-back">Send to back</button><button type="button" class="chip-button" data-action="duplicate-furniture">⧉ Duplicate</button><button type="button" class="chip-button" data-action="delete">✕ Remove</button></div>
        <p class="panel-note">Tip: drag it, nudge with the arrow keys, press R to rotate.</p>`;
      return;
    }
    if (rooms.length > 1) {
      panel.innerHTML = `
        <div class="inspector-heading"><div><span class="eyebrow">SELECTION</span><h2>${rooms.length} rooms selected</h2></div></div>
        <p class="panel-note">${escapeHTML(rooms.map((r) => r.name).join(", "))}</p>
        <span class="field-label">Align</span>
        <div class="action-row"><button type="button" class="chip-button" data-align="left">⇤ Left</button><button type="button" class="chip-button" data-align="right">⇥ Right</button><button type="button" class="chip-button" data-align="top">⤒ Top</button><button type="button" class="chip-button" data-align="bottom">⤓ Bottom</button></div>
        <span class="field-label">Actions</span>
        <div class="action-row"><button type="button" class="chip-button" data-action="duplicate">⧉ Duplicate</button><button type="button" class="chip-button" data-action="furnish">⌂ Furnish</button><button type="button" class="chip-button" data-action="lock-all">🔒 Lock</button><button type="button" class="chip-button danger" data-action="delete">✕ Delete</button></div>`;
      return;
    }
    if (rooms.length === 1) {
      const room = rooms[0];
      const sub = C.subtypeOf(room);
      const area = room.w * room.h * FT * FT;
      panel.innerHTML = `
        <div class="inspector-heading"><div><span class="eyebrow">SELECTED ROOM</span><h2>${escapeHTML(room.name)}</h2></div><button type="button" class="icon-button" data-action="lock" aria-pressed="${room.locked}" aria-label="${room.locked ? "Unlock room" : "Lock room"}" title="${room.locked ? "Unlock" : "Lock"}">${room.locked ? "🔒" : "🔓"}</button></div>
        <div class="property-fields">
          <label>Room name<input type="text" data-field="name" value="${escapeHTML(room.name)}" maxlength="40"></label>
          <label>Room type<select data-field="subtype">${subtypeOptions(room.subtype)}</select></label>
          <div class="property-row">
            <label>Width <div class="unit-input"><input type="number" data-field="w" min="4" step="0.5" value="${room.w * FT}"${room.locked ? " disabled" : ""}><span>ft</span></div></label>
            <label>Length <div class="unit-input"><input type="number" data-field="h" min="4" step="0.5" value="${room.h * FT}"${room.locked ? " disabled" : ""}><span>ft</span></div></label>
          </div>
          <div class="area-readout"><span>Room area</span><strong>${room.w} × ${room.h} cells × ${K.CELL_AREA} = ${area} sq ft</strong></div>
          <p class="panel-note ${(sub.minArea && area < sub.minArea) || Math.min(room.w, room.h) * FT < sub.minWidth ? "warn-note" : ""}">${sub.minArea || sub.minWidth ? `Minimum for a ${escapeHTML(sub.label.toLowerCase())}: ${sub.minArea} sq ft and ${sub.minWidth} ft wide – ${escapeHTML(sub.minLabel)}. This room: ${area} sq ft, ${Math.min(room.w, room.h) * FT} ft wide – ${area >= sub.minArea && Math.min(room.w, room.h) * FT >= sub.minWidth ? "met" : "not met yet"}.` : `No minimum size is set for a ${escapeHTML(sub.label.toLowerCase())}.`}</p>
          <div class="action-row"><button type="button" class="chip-button" data-action="rotate"${room.locked ? " disabled" : ""}>⟳ Rotate</button><button type="button" class="chip-button" data-action="duplicate">⧉ Duplicate</button><button type="button" class="chip-button" data-action="furnish">⌂ Furnish</button><button type="button" class="chip-button danger" data-action="delete">✕ Delete</button></div>
        </div>
        <div class="inspector-divider"></div>
        ${wallsEditor(room)}`;
      return;
    }
    const a = K.areas(project);
    panel.innerHTML = `
      <div class="inspector-heading"><div><span class="eyebrow">YOUR PLAN</span><h2>${escapeHTML(project.title)}</h2></div></div>
      <div class="stat-list">
        <div><span>Rooms</span><strong>${project.rooms.length}</strong></div>
        <div><span>Built-up area</span><strong>${a.builtUp.toLocaleString()} sq ft</strong></div>
        <div><span>Furniture items</span><strong>${project.furniture.length}</strong></div>
      </div>
      <p class="panel-note">Click a room to edit it, or a piece of furniture to move it. Shift-click to select several rooms.</p>
      <div class="action-row"><button type="button" class="chip-button" data-action="furnish-all">⌂ Furnish every room</button><button type="button" class="chip-button" data-action="select-all">▣ Select all rooms</button></div>`;
  }

  panel.addEventListener("click", (event) => {
    const btn = event.target.closest("button");
    if (!btn) return;
    const rooms = selectedRooms();
    const room = rooms[0];
    const f = selectedFurniture();
    if (btn.dataset.align) {
      const key = btn.dataset.align;
      const movable = rooms.filter((r) => !r.locked);
      const target = key === "left" ? Math.min(...rooms.map((r) => r.x)) : key === "top" ? Math.min(...rooms.map((r) => r.y)) : key === "right" ? Math.max(...rooms.map((r) => r.x + r.w)) : Math.max(...rooms.map((r) => r.y + r.h));
      movable.forEach((r) => K.moveRoom(project, r, key === "left" ? target : key === "right" ? target - r.w : r.x, key === "top" ? target : key === "bottom" ? target - r.h : r.y));
      commit(`Aligned ${rooms.length} rooms.`);
      return;
    }
    const wallEl = btn.closest("[data-wall]");
    if (btn.dataset.wallAdd && room && !room.locked && wallEl) {
      const kind = btn.dataset.wallAdd, side = wallEl.dataset.wall;
      const o = K.placeOpening(project.rooms, room, kind, side);
      if (!o) { toast(K.isWindow(kind) || kind === "entrance" ? "There’s no outside section on this wall long enough for that." : "This wall is too short for that."); return; }
      if (kind === "entrance") project.rooms.forEach((r) => { r.openings = r.openings.filter((x) => x.kind !== "entrance" || x === o); });
      openWalls.add(`${room.id}:${side}`);
      commit(`${C.OPENING_TYPES[kind].label} added to the ${DIR_WORD[side]} wall – ${leadText(room, o).text.toLowerCase()}.`);
      return;
    }
    if (btn.dataset.wallMove && room && wallEl) {
      const side = wallEl.dataset.wall, cells = Number(btn.dataset.wallMove);
      const partner = K.partnerAcross(project.rooms, room, side);
      const res = partner ? K.shiftSharedWall(project, room, side, cells) : K.moveWall(project, room, side, cells);
      if (!res.ok) { toast(res.reason); return; }
      const dir = cells > 0 ? DIR_WORD[side] : DIR_WORD[K.OPPOSITE[side]];
      commit(partner ? `Moved the wall between the ${room.name.toLowerCase()} and the ${partner.name.toLowerCase()} ${dir} by 2 ft.` : `Moved the ${DIR_WORD[side]} wall ${dir} by 2 ft – ${room.name} is now ${room.w * FT}' × ${room.h * FT}'.`);
      return;
    }
    if (btn.hasAttribute("data-wall-remove") && room && wallEl) {
      const res = K.removeWall(project, room, wallEl.dataset.wall);
      if (!res.ok) { toast(res.reason); return; }
      sel = { rooms: [res.kept.id], furniture: null };
      commit(`Wall removed – the ${res.removed.name.toLowerCase()} is now part of the ${res.kept.name.toLowerCase()} (${res.kept.w * FT}' × ${res.kept.h * FT}'). Undo brings it back.`);
      return;
    }
    if (btn.hasAttribute("data-split") && room) {
      const box = btn.closest("[data-split-box]");
      const orient = box.querySelector("[data-split-orient]").value;
      const at = Math.round(Number(box.querySelector("[data-split-at]").value) / FT);
      const subId = box.querySelector("[data-split-type]").value;
      const res = K.splitRoom(project, room, orient, at, subId, uniqueName(C.SUBTYPES[subId].label));
      if (!res.ok) { toast(res.reason); return; }
      sel = { rooms: [res.room.id], furniture: null };
      commit(`New wall added – ${room.name} is now ${room.w * FT}' × ${room.h * FT}' and the ${res.room.name.toLowerCase()} is ${res.room.w * FT}' × ${res.room.h * FT}'${res.door ? ", with a door between them" : ""}.`);
      return;
    }
    if (btn.hasAttribute("data-flip-swing") && room && !room.locked) {
      const opening = room.openings.find((o) => o.id === btn.closest("[data-opening]").dataset.opening);
      opening.swing = opening.swing === "right" ? "left" : "right";
      commit("Door swing flipped.");
      return;
    }
    if (btn.hasAttribute("data-op-delete") && room) {
      const id = btn.closest("[data-opening]").dataset.opening;
      room.openings = room.openings.filter((o) => o.id !== id);
      commit("Opening removed.");
      return;
    }
    switch (btn.dataset.action) {
      case "lock": room.locked = !room.locked; commit(room.locked ? "Room locked – it won’t move by accident." : "Room unlocked."); break;
      case "lock-all": rooms.forEach((r) => { r.locked = true; }); commit("Rooms locked."); break;
      case "rotate": rotateRoom(room); commit(`${room.name} rotated.`); break;
      case "duplicate": { const ids = duplicateRooms(rooms); if (ids.length) { sel.rooms = ids; commit(`${plural(ids.length, "room")} duplicated.`); } else toast("No free space for a copy."); break; }
      case "furnish": rooms.forEach(furnish); commit("Furnished."); break;
      case "furnish-all": furnish(null); commit("Every room is furnished."); break;
      case "select-all": sel = { rooms: project.rooms.map((r) => r.id), furniture: null }; renderAll(); break;
      case "delete": deleteSelection(); break;
      case "rotate-fine": rotateFurniture(f, 15); commit(); break;
      case "lock-fixture": f.locked = !f.locked; commit(); break;
      case "layer-front":
      case "layer-back": {
        project.furniture = project.furniture.filter((item) => item !== f);
        if (btn.dataset.action === "layer-front") project.furniture.push(f);
        else project.furniture.unshift(f);
        commit(); break;
      }
      case "rotate-furniture": rotateFurniture(f); commit(); break;
      case "duplicate-furniture": { const copy = { ...f, id: K.newId("fu"), x: clamp(f.x + 1, 0, Math.max(0, project.requirements.width - f.w)), y: clamp(f.y + 1, 0, Math.max(0, project.requirements.length - f.h)), locked: false }; project.furniture.push(copy); sel.furniture = copy.id; commit("Duplicated."); break; }
      default:
    }
  });
  panel.addEventListener("change", (event) => {
    const input = event.target;
    const room = selectedRooms()[0];
    if (!room) return;
    if (input.dataset.field === "name") {
      const v = input.value.trim().slice(0, 40);
      if (v) { room.name = v; commit(); } else input.value = room.name;
    } else if (input.dataset.field === "subtype") {
      const sub = C.SUBTYPES[input.value];
      const wasDefault = Object.values(C.SUBTYPES).some((s) => room.name === s.label || room.name.startsWith(`${s.label} `));
      room.subtype = sub.id; room.type = sub.category;
      if (wasDefault) room.name = uniqueName(sub.label);
      commit(`Changed to ${sub.label.toLowerCase()}.`);
    } else if (input.dataset.field === "w" || input.dataset.field === "h") {
      const feet = Number(input.value);
      const max = (input.dataset.field === "w" ? cols() : rows()) * FT;
      if (!Number.isFinite(feet) || feet < 4 || feet > max) { toast(`Use a size between 4 and ${max} ft.`); input.value = room[input.dataset.field] * FT; return; }
      const cells = Math.max(2, snapCells(feet / FT));
      const rect = { x: room.x, y: room.y, w: room.w, h: room.h, [input.dataset.field]: cells };
      rect.x = clamp(rect.x, 0, cols() - rect.w); rect.y = clamp(rect.y, 0, rows() - rect.h);
      setRect(room, rect);
      commit();
    } else if (input.dataset.opField) {
      const o = room.openings.find((x) => x.id === input.closest("[data-opening]").dataset.opening);
      if (!o) return;
      const before = { ...o };
      const field = input.dataset.opField;
      let res, note = "";
      if (field === "kind") {
        o.kind = input.value;
        o.width = C.OPENING_TYPES[o.kind].width;
        res = K.snapOpening(project.rooms, room, o, o.side, o.offset);
        if (!res.ok) { // try the other walls before giving up
          for (const sd of K.SIDES.filter((x) => x !== before.side)) { res = K.snapOpening(project.rooms, room, o, sd, 0); if (res.ok) { note = `Moved to the ${DIR_WORD[sd]} wall – a ${C.OPENING_TYPES[o.kind].label.toLowerCase()} needs ${K.isWindow(o.kind) || o.kind === "entrance" || o.kind === "garage-door" ? "an outside" : "a long enough"} section.`; break; } }
        }
      } else if (field === "side") res = K.snapOpening(project.rooms, room, o, input.value, (K.wallLength(room, input.value) - o.width) / 2);
      else if (field === "offset") res = K.snapOpening(project.rooms, room, o, o.side, Number(input.value));
      else {
        const want = Number(input.value);
        o.width = Number.isFinite(want) && want > 0 ? want : before.width;
        res = K.snapOpening(project.rooms, room, o, o.side, o.offset);
        if (res.ok && o.width < want) note = `Width limited to ${o.width} ft to fit this wall section.`;
      }
      if (!res.ok) { Object.assign(o, before); toast(res.reason); renderInspector(); renderOverlays(); return; }
      if (o.kind === "entrance") project.rooms.forEach((r) => { r.openings = r.openings.filter((x) => x.kind !== "entrance" || x === o); });
      openWalls.add(`${room.id}:${o.side}`);
      commit(note || undefined);
    }
  });
  panel.addEventListener("toggle", (event) => {
    const box = event.target.closest?.("[data-wall], [data-split-box]");
    const room = selectedRooms()[0];
    if (!box || !room) return;
    const key = `${room.id}:${box.dataset.wall || "split"}`;
    if (box.open) openWalls.add(key); else openWalls.delete(key);
  }, true);
  // live preview while dragging the position slider
  panel.addEventListener("input", (event) => {
    const input = event.target;
    if (input.dataset.opField !== "offset") return;
    const room = selectedRooms()[0];
    const o = room?.openings.find((x) => x.id === input.closest("[data-opening]").dataset.opening);
    if (!o) return;
    o.offset = Number(input.value);
    renderOverlays();
  });

  function rotateFurniture(f, degrees = 90) {
    if (!f || f.locked) return;
    f.angle = ((f.angle || 0) + degrees) % 360;
  }
  function deleteSelection() {
    if (sel.furniture) {
      project.furniture = project.furniture.filter((f) => f.id !== sel.furniture);
      sel.furniture = null;
      commit("Furniture removed.");
      return;
    }
    const rooms = selectedRooms();
    if (!rooms.length) return;
    rooms.forEach(removeRoom);
    sel.rooms = [];
    commit(`${rooms.length === 1 ? rooms[0].name : plural(rooms.length, "room")} removed. Undo brings ${rooms.length === 1 ? "it" : "them"} back.`);
  }

  /* ---------- inspector: the six design checks + error assistant ---------- */
  const checksPanel = $('[data-inspector="checks"]');
  let openExplain = null;
  const openLists = new Set();   // rule ids whose room list is expanded
  const openOptions = new Set(); // rule ids whose fix options are shown
  const optionCache = {};        // rule id -> engine options shown on screen
  const aiIdeas = {};            // rule id -> "loading" | [{ why, commands, safe, fresh, fixes, snap }]
  let repairReport = null;       // result of the last "Fix all problems"
  const effectText = (o) => o.safe
    ? `Fixes ${o.fixes.length ? o.fixes.join(", ") : "part of the problem"} · ${o.passes}/6 pass afterwards${o.meaning ? " · changes your room list" : ""}`
    : `Not offered – it would cause: ${o.fresh.map((f) => `${f.id} ${f.name.toLowerCase()}`).join(", ")}`;
  function optionsHTML(rule) {
    const opts = K.repairOptions(project, rule.id, { limit: 3 });
    optionCache[rule.id] = opts;
    const rows = opts.map((o, i) => `<div class="fix-option${o.safe ? "" : " unsafe"}"><div><b>${escapeHTML(o.label)}</b><small>${escapeHTML(effectText(o))}</small></div>
      <button type="button" class="btn btn-sm ${o.safe ? "btn-dark" : "btn-outline"}" data-apply-option="${rule.id}:${i}"${o.safe ? "" : " disabled"}>Apply</button></div>`).join("");
    const ideas = aiIdeas[rule.id];
    const aiPart = !AI.hasRemote() ? "" : ideas === "loading" ? '<p class="ai-thinking">Asking the AI for ideas…</p>'
      : Array.isArray(ideas) ? (ideas.length ? ideas.map((d, i) => `<div class="fix-option ai-idea${d.safe ? "" : " unsafe"}"><div><span class="ai-label">AI idea</span><b>${escapeHTML(d.why || d.commands.join("; "))}</b><small>${escapeHTML(d.commands.join(" → "))}</small><small>Engine test: ${escapeHTML(d.safe ? `fixes ${d.fixes.join(", ") || "part of it"}, no new problems` : d.gain <= 0 ? "doesn’t help" : `would cause ${d.fresh.map((f) => f.id).join(", ")}`)}</small></div>
          <button type="button" class="btn btn-sm ${d.safe ? "btn-dark" : "btn-outline"}" data-apply-idea="${rule.id}:${i}"${d.safe ? "" : " disabled"}>Apply</button></div>`).join("") : '<p class="panel-note">The AI had no new ideas that the engine could test.</p>')
      : `<button type="button" class="rule-fix" data-ai-ideas="${rule.id}">✨ Ask the AI for other ideas</button>`;
    const advice = !opts.some((o) => o.safe) ? `<p class="no-fix">${escapeHTML(K.adviceFor(project, rule.id))}</p>` : "";
    return `<div class="fix-options"><span class="ai-label engine">Engine fixes – each one tested on a copy of your plan</span>${rows || ""}${advice}${aiPart}</div>`;
  }
  function renderChecks() {
    const rules = designChecks();
    const passes = rules.filter((r) => r.status === "pass").length;
    const issues = rules.length - passes;
    const badge = $("[data-issue-count]");
    $("[data-review-summary]").textContent = project.rooms.length ? (issues ? plural(issues, "check") + " need attention." : "All design checks pass.") : "Add rooms to start checking.";
    badge.textContent = String(issues);
    badge.hidden = issues === 0;
    const causes = K.rootCauses(rules).map((c) => ({ ...c, room: roomById(c.room) })).filter((c) => c.room);
    checksPanel.innerHTML = `
      <div class="inspector-heading"><div><span class="eyebrow">CHECKED BY THE PLAN ENGINE</span><h2>Second Opinion</h2></div><span class="validation-score${issues ? "" : " all-pass"}" aria-label="${passes} of ${rules.length} checks pass">${passes}/${rules.length}</span></div>
      <p class="validation-intro">${issues ? `${plural(issues, "check")} failing. Open “Fix options” on a check to compare fixes, or let the engine fix everything it safely can.` : project.rooms.length ? "All design checks pass." : "Add rooms to start checking."}</p>
      ${rules.some((rule) => rule.action && rule.status === "fail") ? '<button type="button" class="btn btn-dark btn-sm btn-full" data-fix-all>Apply automatic fixes</button>' : ""}
      ${repairReport ? `<div class="repair-report"><b>${repairReport.steps.length ? `The engine made ${plural(repairReport.steps.length, "change")}:` : "The engine couldn’t find a safe change."}</b>
        ${repairReport.steps.length ? `<ol>${repairReport.steps.map((s) => `<li>${escapeHTML(s)}</li>`).join("")}</ol>` : ""}
        ${repairReport.advice.length ? `<p><b>Still needs you:</b></p><ul>${repairReport.advice.map((a) => `<li>${escapeHTML(a)}</li>`).join("")}</ul>` : "<p>The automatic fixes are complete. Undo reverses every change at once.</p>"}
        <button type="button" class="rule-fix" data-close-report>Hide</button></div>` : ""}
      ${causes.length ? `<div class="root-cause"><span aria-hidden="true">⚑</span><p><b>Start here:</b> ${causes.map((c) => `<button type="button" class="link-button" data-focus-room="${c.room.id}">${escapeHTML(c.room.name)}</button> is behind checks ${c.rules.join(", ")}`).join("; ")}. Fixing ${causes.length === 1 ? "it" : "these"} first often clears several errors at once.</p></div>` : ""}
      <div class="validation-rules">${rules.map((r) => {
        const pass = r.status === "pass";
        const items = r.items || [];
        const showList = !pass || openLists.has(r.id);
        return `<article class="validation-rule rule-${r.status}" data-rule="${r.id}">
          <div class="validation-rule-head"><span class="rule-icon" aria-hidden="true">${pass ? "✓" : "×"}</span><strong>${r.id} · ${escapeHTML(r.name)}</strong><span class="rule-status ${r.status}">${pass ? "Pass" : "Fail"}</span></div>
          <p>${escapeHTML(r.detail)}</p>
          ${r.id === "A" ? `<div class="live-size" data-live-size>${liveSizeHint()}</div>` : ""}
          ${items.length && pass ? `<button type="button" class="rule-fix" data-toggle-list="${r.id}" aria-expanded="${showList}">${showList ? "Hide" : "Show"} every room (${items.length})</button>` : ""}
          ${items.length && showList ? `<ul class="rule-items">${items.map((it) => `<li><button type="button" class="rule-item${it.bad ? " bad" : ""}" data-focus-room="${it.room}">${escapeHTML(it.text)}</button></li>`).join("")}</ul>` : ""}
          <small class="rule-threshold">${escapeHTML(r.threshold)}</small>
          ${pass || !r.action ? "" : `<div class="rule-actions"><button type="button" class="rule-fix" data-toggle-options="${r.id}" aria-expanded="${openOptions.has(r.id)}">${openOptions.has(r.id) ? "Hide fix options" : "Fix options"}</button><button type="button" class="rule-fix" data-ask="${r.id}">✨ Explain (AI)</button></div>
          ${openOptions.has(r.id) ? optionsHTML(r) : ""}
          <div class="ai-explain" data-explain="${r.id}" ${openExplain === r.id ? "" : "hidden"}></div>`}
        </article>`;
      }).join("")}</div>
      <div class="safety-note"><span>✳</span><p>These checks review your plan geometry, access, and selected room requirements. Minimum sizes come from <code>ROOM_MINIMUMS</code> in <code>js/catalog.js</code>: NBC 2016 values for habitable rooms, kitchens, bathrooms and WCs, and app defaults for other spaces. Passing them is not building-code or professional approval of the plan.</p></div>`;
    [...openOptions].forEach((id) => { if (!rules.some((r) => r.id === id && r.status !== "pass")) openOptions.delete(id); });
    if (openExplain && rules.some((r) => r.id === openExplain && r.status !== "pass")) fillExplain(rules.find((r) => r.id === openExplain));
    else openExplain = null;
  }
  const liveSizeHint = () => `<span class="live-hint">Drag a selected room’s edge: its cells and area update here live. 1 cell = ${FT} ft × ${FT} ft = ${K.CELL_AREA} sq ft.</span>`;
  async function fillExplain(rule) {
    const box = checksPanel.querySelector(`[data-explain="${rule.id}"]`);
    if (!box) return;
    box.hidden = false;
    box.innerHTML = '<p class="ai-thinking">Thinking…</p>';
    const res = await AI.explain(rule, project);
    if (!box.isConnected) return;
    box.innerHTML = `<span class="ai-label">AI explanation · ${escapeHTML(res.source || "built-in")}</span><p>${escapeHTML(res.text)}</p>
      ${openOptions.has(rule.id) ? "" : `<button type="button" class="btn btn-dark btn-sm" data-toggle-options="${rule.id}">Show fix options</button>`}`;
  }
  // Run AI-suggested commands on the plan, check the result, then put the plan back
  function tryCommands(commands) {
    const snap = snapshot();
    const before = K.validate(project);
    const api = { project, addRoom, removeRoom, resizeRoom, moveRoomBy, placeNear, swapRooms, rotateRoom, furnish, lastRoomId };
    AI.runCommands(commands.join(". "), api);
    const after = K.validate(project);
    const result = snapshot();
    Object.assign(project, JSON.parse(snap));
    const fresh = K.newProblems(before, after);
    const weight = (rs) => rs.filter((r) => r.status !== "pass").reduce((s, r) => s + Math.max(1, r.offenders.length), 0);
    const gain = weight(before) - weight(after);
    return { fresh, gain, safe: !fresh.length && gain > 0, fixes: before.filter((r) => r.status !== "pass" && after.find((a) => a.id === r.id).status === "pass").map((r) => r.id), snap: result };
  }
  checksPanel.addEventListener("click", async (event) => {
    const btn = event.target.closest("button");
    if (!btn) return;
    const rules = K.validate(project);
    if (btn.dataset.focusRoom) {
      if (!roomById(btn.dataset.focusRoom)) return;
      sel = { rooms: [btn.dataset.focusRoom], furniture: null };
      renderRooms(); renderOverlays(); renderInspector(); updateHistoryButtons();
      roomsLayer.querySelector(`[data-room-id="${CSS.escape(btn.dataset.focusRoom)}"]`)?.scrollIntoView({ block: "nearest", inline: "nearest", behavior: "smooth" });
      return;
    }
    if (btn.dataset.toggleList) { const id = btn.dataset.toggleList; if (openLists.has(id)) openLists.delete(id); else openLists.add(id); renderChecks(); return; }
    if (btn.dataset.toggleOptions) { const id = btn.dataset.toggleOptions; if (openOptions.has(id) && btn.closest(".rule-actions")) openOptions.delete(id); else openOptions.add(id); renderChecks(); return; }
    if (btn.hasAttribute("data-close-report")) { repairReport = null; renderChecks(); return; }
    if (btn.hasAttribute("data-fix-all")) {
      repairReport = K.repairPlan(project);
      openExplain = null;
      Object.keys(aiIdeas).forEach((k) => delete aiIdeas[k]);
      commit(repairReport.remaining.length ? `Fixed what I could – ${plural(repairReport.remaining.length, "check")} still need${repairReport.remaining.length === 1 ? "s" : ""} you.` : "The automatic fixes are complete.");
      showTab("checks");
      return;
    }
    if (btn.dataset.applyOption) {
      const [id, i] = btn.dataset.applyOption.split(":");
      const o = optionCache[id]?.[Number(i)];
      if (!o || !o.safe) return;
      o.apply(project);
      delete aiIdeas[id];
      commit(`${o.label}.`);
      return;
    }
    if (btn.dataset.aiIdeas) {
      const id = btn.dataset.aiIdeas;
      aiIdeas[id] = "loading";
      renderChecks();
      const ideas = await AI.repairIdeas(rules.filter((r) => r.id === id), project);
      aiIdeas[id] = ideas.map((d) => ({ ...d, ...tryCommands(d.commands) }));
      renderChecks();
      return;
    }
    if (btn.dataset.applyIdea) {
      const [id, i] = btn.dataset.applyIdea.split(":");
      const d = aiIdeas[id]?.[Number(i)];
      if (!d || !d.safe) return;
      Object.assign(project, JSON.parse(d.snap));
      delete aiIdeas[id];
      commit("AI idea applied – the engine checked it first.");
      return;
    }
    if (btn.dataset.ask) {
      const rule = rules.find((r) => r.id === btn.dataset.ask);
      if (!rule) return;
      if (openExplain === rule.id) { openExplain = null; checksPanel.querySelector(`[data-explain="${rule.id}"]`).hidden = true; return; }
      openExplain = rule.id;
      fillExplain(rule);
    }
  });

  /* ---------- live size readout while resizing (check A) ---------- */
  const readout = document.createElement("div");
  readout.className = "size-readout";
  readout.hidden = true;
  canvas.append(readout);
  function showReadout(room) {
    const c = cellPx();
    const cells = room.w * room.h, area = cells * K.CELL_AREA, min = C.subtypeOf(room).minArea, minW = C.subtypeOf(room).minWidth, narrow = Math.min(room.w, room.h) * FT;
    const html = `<b>${escapeHTML(room.name)}</b><span>${room.w} × ${room.h} cells = ${cells} cells</span><span>${room.w * FT}' × ${room.h * FT}' → ${cells} × ${K.CELL_AREA} sq ft = <b>${area} sq ft</b></span>${min || minW ? `<span class="${area >= min && narrow >= minW ? "ok" : "bad"}">${area >= min && narrow >= minW ? "✓ meets" : "✗ below"} the minimum: ${min} sq ft, ${minW} ft wide</span>` : ""}<small>1 cell = ${FT} ft × ${FT} ft = ${K.CELL_AREA} sq ft</small>`;
    readout.innerHTML = html;
    readout.hidden = false;
    const right = (room.x + room.w) * c + 10;
    const flip = room.x + room.w > cols() - 7;
    readout.classList.toggle("flip", flip);
    readout.style.left = `${flip ? room.x * c - 10 : right}px`;
    readout.style.top = `${Math.max(0, room.y * c)}px`;
    const live = checksPanel.querySelector("[data-live-size]");
    if (live) { live.innerHTML = html; live.classList.add("is-live"); }
  }
  function hideReadout() {
    readout.hidden = true;
    const live = checksPanel.querySelector("[data-live-size]");
    if (live) { live.classList.remove("is-live"); live.innerHTML = liveSizeHint(); }
  }

  /* ---------- inspector: plot & cost ---------- */
  const plotPanel = $('[data-inspector="plot"]');
  function renderPlotPanel() {
    if (plotPanel.contains(document.activeElement)) return; // don't redraw while typing
    const p = project.plot;
    const a = K.areas(project);
    const est = AI.estimateCost(project);
    const cur = AI.RATES[p.currency] || AI.RATES.USD;
    plotPanel.innerHTML = `
      <div class="inspector-heading"><div><span class="eyebrow">YOUR PLOT</span><h2>Plot &amp; setbacks</h2></div></div>
      <div class="property-fields">
        <div class="property-row">
          <label>Plot width <div class="unit-input"><input type="number" data-plot="width" min="15" max="200" value="${project.requirements.width}"><span>ft</span></div></label>
          <label>Plot length <div class="unit-input"><input type="number" data-plot="length" min="15" max="200" value="${project.requirements.length}"><span>ft</span></div></label>
        </div>
        <span class="field-label">Setbacks (empty margins, in ft)</span>
        <div class="setback-grid">
          ${["north", "south", "east", "west"].map((k) => `<label>${k[0].toUpperCase() + k.slice(1)}<div class="unit-input"><input type="number" data-setback="${k}" min="0" max="40" value="${p.setbacks[k]}"><span>ft</span></div></label>`).join("")}
        </div>
        <p class="panel-note">Empty margins along each edge of the plot (north is the top of the plan). They're shaded on the plan and the AI keeps rooms out of them. Enter the values from your local rules.</p>
      </div>
      <div class="stat-list">
        <div><span>Plot area</span><strong>${a.plotArea.toLocaleString()} sq ft</strong></div>
        <div><span>Built-up area</span><strong>${a.builtUp.toLocaleString()} sq ft</strong></div>
        <div><span>Living area</span><strong>${a.living.toLocaleString()} sq ft</strong></div>
        <div><span>Outdoor spaces</span><strong>${a.outdoor.toLocaleString()} sq ft</strong></div>
        <div><span>Plot coverage</span><strong>${Math.round(a.coverage)}%</strong></div>
      </div>
      <div class="inspector-divider"></div>
      <div class="widget-heading"><div><span class="eyebrow">ROUGH BUILD COST</span><h3>${est.total ? `${est.fmt(est.low)} – ${est.fmt(est.high)}` : "Add rooms to estimate"}</h3></div></div>
      <div class="property-row cost-row">
        <label>Currency<select data-plot="currency">${Object.keys(AI.RATES).map((c) => `<option${c === p.currency ? " selected" : ""}>${c}</option>`).join("")}</select></label>
        <label>Finish quality<select data-plot="quality">${["basic", "standard", "premium"].map((q) => `<option value="${q}"${q === p.quality ? " selected" : ""}>${q[0].toUpperCase() + q.slice(1)}</option>`).join("")}</select></label>
      </div>
      <label class="rate-label">Cost per sq ft <div class="unit-input"><input type="number" data-plot="rate" min="1" placeholder="${cur[p.quality]}" value="${p.rate || ""}"><span>${cur.symbol}/sq ft</span></div></label>
      ${est.total ? `<div class="cost-lines">${est.lines.map((l) => `<div><span>${l.label}</span><strong>${est.fmt(l.value)}</strong></div>`).join("")}
        <div class="cost-total"><span>Estimate</span><strong>${est.fmt(est.total)}</strong></div></div>
        <div class="cost-bar" aria-hidden="true">${est.shares.map((s, i) => `<i class="share-${i}" style="width:${(s.value / est.total) * 100}%"></i>`).join("")}</div>
        <div class="cost-legend">${est.shares.map((s, i) => `<span><i class="share-${i}"></i>${s.label} ${est.fmt(s.value)}</span>`).join("")}</div>` : ""}
      <p class="panel-note">Sample rates – replace with local prices. A rough guide only, not a quote.</p>`;
  }
  plotPanel.addEventListener("change", (event) => {
    const input = event.target;
    const p = project.plot;
    if (input.dataset.plot === "width" || input.dataset.plot === "length") {
      const v = Number(input.value);
      if (!Number.isFinite(v) || v < 15 || v > 200) { toast("Plot sides should be between 15 and 200 ft."); input.value = project.requirements[input.dataset.plot]; return; }
      project.requirements[input.dataset.plot] = v;
    } else if (input.dataset.plot === "currency") { p.currency = input.value; p.rate = null; }
    else if (input.dataset.plot === "quality") { p.quality = input.value; p.rate = null; }
    else if (input.dataset.plot === "rate") p.rate = Number(input.value) > 0 ? Number(input.value) : null;
    else if (input.dataset.setback) p.setbacks[input.dataset.setback] = clamp(Number(input.value) || 0, 0, 40);
    else return;
    input.blur();
    commit();
  });

  /* ---------- AI panel ---------- */
  const chatLog = $("[data-chat-log]");
  $("[data-ai-source]").textContent = AI.hasRemote() ? "Qwen + built-in" : "Built-in AI";
  function chat(role, html, undoIndex, actions = []) {
    const msg = document.createElement("div");
    msg.className = `chat-msg chat-${role}`;
    msg.innerHTML = html;
    const buttons = [];
    if (undoIndex != null) buttons.push({ label: "Undo", done: "Undone", run: () => restore(undoIndex) });
    buttons.push(...actions);
    if (buttons.length) {
      const row = document.createElement("div");
      row.className = "chat-actions";
      buttons.forEach((a) => {
        const b = document.createElement("button");
        b.type = "button";
        b.className = a.primary ? "chat-undo primary" : "chat-undo";
        b.textContent = a.label;
        b.addEventListener("click", () => { row.querySelectorAll("button").forEach((x) => { x.disabled = true; }); b.textContent = a.done || "Done"; a.run(); });
        row.append(b);
      });
      msg.append(row);
    }
    chatLog.append(msg);
    chatLog.scrollTop = chatLog.scrollHeight;
  }
  chat("ai", "Hi! I can change your plan for you. Try one of the suggestions below, or type something like <i>“add a study next to the living room”</i>.");
  const CHIPS = ["Furnish everything", "Fix all problems", "Add a home office", "Make the kitchen bigger", "How much will it cost?", "Help"];
  $("[data-chat-chips]").innerHTML = CHIPS.map((c) => `<button type="button" class="chip-button" data-chip>${c}</button>`).join("");
  $("[data-chat-chips]").addEventListener("click", (event) => { const b = event.target.closest("[data-chip]"); if (b) sendChat(b.textContent); });
  $("[data-chat-form]").addEventListener("submit", (event) => {
    event.preventDefault();
    const input = event.target.elements.message;
    const text = input.value.trim();
    if (!text) return;
    input.value = "";
    sendChat(text);
  });
  // Problems that a change introduced: checks that newly fail, or rooms newly listed in a failing check
  function newProblems(beforeRules, afterRules) {
    const out = [];
    afterRules.filter((r) => r.status === "fail").forEach((r) => {
      const was = beforeRules.find((b) => b.id === r.id);
      if (!was || was.status === "pass") { out.push({ id: r.id, name: r.name, text: r.items.length ? r.items.map((i) => i.text).slice(0, 3).join("; ") : r.detail }); return; }
      const fresh = r.items.filter((i) => !was.offenders.includes(i.room));
      if (fresh.length) out.push({ id: r.id, name: r.name, text: fresh.map((i) => i.text).slice(0, 3).join("; ") });
    });
    return out;
  }
  const problemList = (list) => `<ul class="chat-problems">${list.map((p) => `<li><b>${p.id} · ${escapeHTML(p.name)}:</b> ${escapeHTML(p.text)}</li>`).join("")}</ul>`;
  const planOf = (snap) => { const d = JSON.parse(snap); return { ...project, ...d, rooms: d.rooms, furniture: d.furniture }; };
  // Every AI edit is tried first, checked by the plan engine, and only kept if it adds no new problems.
  async function sendChat(text) {
    chat("user", escapeHTML(text));
    saveHistory();
    const before = historyIndex;
    const beforeSnap = snapshot();
    const beforeRules = K.validate(project);
    const api = { project, addRoom, removeRoom, resizeRoom, moveRoomBy, placeNear, swapRooms, rotateRoom, furnish, lastRoomId };
    const res = await AI.command(text, api);
    const tag = `<span class="ai-label">${res.source === "Qwen" ? "Interpreted by Qwen" : "Built-in assistant"}</span>`;
    if (!res.changed) { chat("ai", `${tag}${escapeHTML(res.reply)}`); return; }
    const problems = newProblems(beforeRules, K.validate(project));
    if (!problems.length) {
      lastRoomId = res.lastRoomId;
      if (lastRoomId && roomById(lastRoomId)) sel = { rooms: [lastRoomId], furniture: null };
      saveHistory(); persist(); renderAll();
      chat("ai", `${tag}${escapeHTML(res.reply)}<span class="engine-ok">✓ Checked by the plan engine – no new problems.</span>`, before);
      return;
    }
    // Not applied: put the plan back and offer a safe alternative if the engine can repair the proposal
    const proposed = snapshot();
    Object.assign(project, JSON.parse(beforeSnap));
    sel.rooms = sel.rooms.filter((id) => roomById(id));
    const alt = planOf(proposed);
    K.repairPlan(alt);
    const altProblems = newProblems(beforeRules, K.validate(alt));
    renderAll();
    const apply = (snapOrPlan, message) => {
      const d = typeof snapOrPlan === "string" ? JSON.parse(snapOrPlan) : JSON.parse(JSON.stringify({ requirements: snapOrPlan.requirements, plot: snapOrPlan.plot, rooms: snapOrPlan.rooms, furniture: snapOrPlan.furniture }));
      const idx = historyIndex;
      Object.assign(project, d);
      sel = { rooms: [], furniture: null };
      saveHistory(); persist(); renderAll();
      chat("ai", escapeHTML(message), idx);
    };
    const actions = [];
    if (!altProblems.length) actions.push({ label: "Apply the safe version", primary: true, done: "Applied", run: () => apply(alt, "Applied the change plus the engine’s fixes – no new problems.") });
    actions.push({ label: "Apply anyway", done: "Applied", run: () => apply(proposed, `Applied as you asked. ${plural(problems.length, "check")} now fail${problems.length === 1 ? "s" : ""} – see the Checks tab.`) });
    chat("ai", `${tag}<span class="engine-blocked">Not applied. The plan engine found new problems:</span>${problemList(problems)}${altProblems.length ? "<p>The engine couldn’t repair this automatically.</p>" : "<p>The engine can apply it safely by also adding the fixes it needs.</p>"}<p class="chat-proposal">What I tried: ${escapeHTML(res.reply)}</p>`, null, actions);
  }

  // Generate three layouts from a description
  const optionsDialog = $("[data-options-dialog]");
  let lastOptions = [];
  $("[data-ai-brief]").addEventListener("submit", async (event) => {
    event.preventDefault();
    const text = event.target.elements.brief.value.trim();
    if (text.length < 5) { toast("Describe your home in a few words first."); event.target.elements.brief.focus(); return; }
    const button = event.target.querySelector("button");
    button.disabled = true;
    button.textContent = "Designing…";
    try {
      const { brief, source } = await AI.understand(text, { width: project.requirements.width, length: project.requirements.length, setbacks: project.plot.setbacks });
      lastOptions = AI.generate(brief, 3);
      $("[data-options-understood]").textContent = brief.understood.length ? `I understood (${source}): ${brief.understood.join(" · ")}` : "I used your current plot. Add details like “3 bedrooms” or “office next to the entrance” for a closer match.";
      $("[data-options-grid]").innerHTML = lastOptions.map((o, i) => o.error ? `<article class="option-card"><h3>${o.name}</h3><p>${escapeHTML(o.error)}</p></article>` : `
        <article class="option-card">
          <div class="option-plan">${planSVG(o.project)}</div>
          <div class="option-body">
            <div class="option-title"><h3>${o.name}</h3><span class="ai-label">AI suggestion</span></div>
            <p class="engine-line${o.score === o.total ? " ok" : ""}">Plan engine: ${o.score}/${o.total} checks pass${o.score === o.total ? "" : ` – failing: ${escapeHTML(o.failing.join(", "))}`}</p>
            <p>${o.blurb}</p>
            ${o.why?.length ? `<ul class="why-list" aria-label="Your wishes">${o.why.map((w) => `<li class="${w.met ? "met" : "unmet"}"><span aria-hidden="true">${w.met ? "✓" : "✗"}</span> ${escapeHTML(w.text)}${w.yours ? "" : ' <small>(good practice)</small>'}</li>`).join("")}</ul>` : ""}
            <p class="option-tried">The best of ${o.tried} layouts the engine tried for this style.</p>
            <div class="option-stats"><span>${plural(o.project.rooms.length, "room")}</span><span>${o.area.builtUp.toLocaleString()} sq ft built</span><span>${Math.round(o.area.coverage)}% coverage</span></div>
            ${o.notes.length ? `<p class="option-note">${escapeHTML(o.notes.join(" "))}</p>` : ""}
            <button type="button" class="btn ${o.score === o.total ? "btn-dark" : "btn-outline"} btn-sm btn-full" data-use-option="${i}">${o.score === o.total ? "Use this layout" : `Use anyway (${o.total - o.score} failing)`}</button>
          </div>
        </article>`).join("");
      optionsDialog.showModal();
    } finally {
      button.disabled = false;
      button.textContent = "✨ Generate 3 layouts";
    }
  });
  optionsDialog.addEventListener("click", (event) => {
    const b = event.target.closest("[data-use-option]");
    if (!b) return;
    const o = lastOptions[Number(b.dataset.useOption)];
    saveHistory();
    const before = historyIndex;
    project.requirements = { ...project.requirements, ...o.project.requirements };
    project.plot = { ...project.plot, setbacks: { ...o.project.plot.setbacks } };
    project.rooms = o.project.rooms;
    project.furniture = o.project.furniture;
    sel = { rooms: [], furniture: null };
    optionsDialog.close();
    fitZoom();
    commit(`“${o.name}” layout applied.`);
    const failing = K.validate(project).filter((r) => r.status !== "pass");
    chat("ai", `<span class="ai-label">AI suggestion</span>I drew the <b>${escapeHTML(o.name)}</b> layout with ${plural(o.project.rooms.length, "room")}, doors, windows and furniture.${failing.length ? `<span class="engine-blocked">Plan engine: ${failing.map((r) => `${r.id} ${escapeHTML(r.name.toLowerCase())}`).join(", ")} failing – see the Checks tab.</span>` : '<span class="engine-ok">✓ Plan engine: all six checks pass.</span>'}`, before);
  });
  $$("[data-close-dialog]").forEach((b) => b.addEventListener("click", () => b.closest("dialog").close()));

  // Small SVG preview of a plan
  function planSVG(p) {
    const W = p.requirements.width, L = p.requirements.length;
    const colors = { bedroom: "#e8e1ed", bathroom: "#deebea", kitchen: "#f0e7d6", living: "#e2ebdc", dining: "#efe6d3", work: "#e3e6f0", utility: "#ecebe3", circulation: "#f6f4ec", leisure: "#f1e3e3", outdoor: "#dce8d5", garage: "#e9e8df" };
    const rooms = p.rooms.map((r) => {
      const R = K.ftRect(r);
      const label = R.w >= 9 && R.h >= 6 ? `<text x="${R.x + R.w / 2}" y="${R.y + R.h / 2 + 1}" font-size="${Math.min(2.6, R.w / 6)}" text-anchor="middle" fill="#46534a">${escapeHTML(r.name)}</text>` : "";
      return `<rect x="${R.x}" y="${R.y}" width="${R.w}" height="${R.h}" fill="${colors[C.categoryOf(r)] || "#eee"}" stroke="#6f7f70" stroke-width=".45"/>${label}`;
    }).join("");
    const ops = p.rooms.flatMap((r) => r.openings.map((o) => {
      const s = K.openingSegment(r, o);
      const col = K.isWindow(o.kind) ? "#7fb0c8" : o.kind === "entrance" ? "#c0703c" : "#faf9f2";
      return s.orient === "h" ? `<line x1="${s.a}" y1="${s.line}" x2="${s.b}" y2="${s.line}" stroke="${col}" stroke-width="${K.isWindow(o.kind) ? 0.8 : 1}"/>` : `<line x1="${s.line}" y1="${s.a}" x2="${s.line}" y2="${s.b}" stroke="${col}" stroke-width="${K.isWindow(o.kind) ? 0.8 : 1}"/>`;
    })).join("");
    return `<svg viewBox="-1 -1 ${W + 2} ${L + 2}" role="img" aria-label="Floor plan preview"><rect x="0" y="0" width="${W}" height="${L}" fill="#faf9f2" stroke="#788678" stroke-width=".6"/>${rooms}${ops}</svg>`;
  }

  /* ---------- palette ---------- */
  const roomPalette = $("[data-room-palette]");
  roomPalette.innerHTML = C.ROOM_CATEGORIES.map((cat) => `
    <div class="palette-group" data-cat="${cat.id}">
      <button type="button" class="palette-item" data-toggle-cat="${cat.id}" aria-expanded="false"><span class="palette-icon palette-${cat.id}">${cat.icon}</span><span><b>${cat.label}</b><small>${cat.hint} · ${cat.subtypes.length} styles</small></span><i aria-hidden="true">▾</i></button>
      <div class="palette-sub" hidden>${cat.subtypes.map((s) => `<button type="button" class="palette-subitem" data-add-room="${s.id}"><span>${s.label}</span><small>${s.size[0] * FT}' × ${s.size[1] * FT}'</small><i aria-hidden="true">＋</i></button>`).join("")}</div>
    </div>`).join("");
  roomPalette.addEventListener("click", (event) => {
    const t = event.target.closest("[data-toggle-cat]");
    if (t) {
      const sub = t.nextElementSibling;
      const open = sub.hidden;
      sub.hidden = !open;
      t.setAttribute("aria-expanded", String(open));
      return;
    }
    const add = event.target.closest("[data-add-room]");
    if (add) { addRoom(add.dataset.addRoom, selectedRooms()[0] || null); showTab("room"); }
  });
  const groups = [...new Set(C.FURNITURE.map((f) => f.group))];
  const furniturePalette = $("[data-furniture-palette]");
  furniturePalette.innerHTML = groups.map((g) => `<div class="palette-group"><span class="field-label">${g}</span><div class="furniture-grid">${C.FURNITURE.filter((f) => f.group === g).map((f) => `<button type="button" class="furniture-item" data-add-furniture="${f.id}" title="${f.label} – ${f.w}' × ${f.d}'"><span aria-hidden="true">${f.icon}</span>${f.label}<small>${f.w}′ × ${f.d}′</small></button>`).join("")}</div></div>`).join("");
  furniturePalette.addEventListener("click", (event) => {
    const b = event.target.closest("[data-add-furniture]");
    if (!b) return;
    const def = C.FURNITURE_BY_ID[b.dataset.addFurniture];
    const room = selectedRooms()[0] || (selectedFurniture() && K.roomContaining(project.rooms, selectedFurniture()));
    if (!room) { toast("Select a room first, then add furniture to it."); return; }
    const R = K.ftRect(room);
    let w = def.w, h = def.d;
    if (w > R.w - 0.5 && h <= R.w - 0.5) [w, h] = [h, w];
    // find a free spot inside the room
    let best = null;
    for (let y = R.y + 0.5; y <= R.y + R.h - h - 0.25 && !best; y += 0.5) {
      for (let x = R.x + 0.5; x <= R.x + R.w - w - 0.25; x += 0.5) {
        const c = { x, y, w, h };
        if (def.id === "rug" || !project.furniture.some((f) => f.kind !== "rug" && K.overlapArea(f, c) > 0)) { best = c; break; }
      }
    }
    if (w > R.w || h > R.h) { toast("This item is too large for the selected room."); return; }
    const item = K.makeFurniture(def.id, best ? best.x : R.x + (R.w - w) / 2, best ? best.y : R.y + (R.h - h) / 2, w, h, "top");
    if (item.kind === "rug") project.furniture.unshift(item);
    else project.furniture.push(item);
    sel = { rooms: [], furniture: item.id };
    commit(best ? `${def.label} added to the ${nameOf(room)}.` : `${def.label} added – the ${nameOf(room)} is quite full.`);
  });
  $$("[data-palette-tab]").forEach((tab) => tab.addEventListener("click", () => {
    $$("[data-palette-tab]").forEach((t) => { t.classList.toggle("active", t === tab); t.setAttribute("aria-selected", String(t === tab)); });
    $$("[data-palette-panel]").forEach((p) => { p.hidden = p.dataset.palettePanel !== tab.dataset.paletteTab; });
    showTab(tab.dataset.paletteTab === "checks" ? "checks" : "room");
  }));
  $(".sidebar-collapse").addEventListener("click", (event) => {
    const collapsed = $(".editor-layout").classList.toggle("palette-collapsed");
    event.currentTarget.textContent = collapsed ? "›" : "‹";
    event.currentTarget.setAttribute("aria-label", collapsed ? "Expand palette" : "Collapse palette");
    event.currentTarget.setAttribute("aria-expanded", String(!collapsed));
  });

  /* ---------- tabs ---------- */
  function showTab(name) {
    activeTab = name;
    $$("[data-tab]").forEach((tab) => { const on = tab.dataset.tab === name; tab.classList.toggle("active", on); tab.setAttribute("aria-selected", String(on)); });
    $$("[data-inspector]").forEach((p) => { p.hidden = p.dataset.inspector !== name; });
  }
  $$("[data-tab]").forEach((tab) => tab.addEventListener("click", () => showTab(tab.dataset.tab)));
  $("[data-open-ai]").addEventListener("click", () => { showTab("ai"); $("#ai-brief-text").focus(); });
  $("[data-validate]").addEventListener("click", () => {
    showTab("checks");
    const issues = designChecks().filter((r) => r.status !== "pass").length;
    toast(issues ? `${plural(issues, "check")} need${issues === 1 ? "s" : ""} attention.` : "All checks passed. Nice work!");
  });

  /* ---------- pointer interaction on the canvas ---------- */
  canvas.addEventListener("pointerdown", (event) => {
    if (event.button !== 0 || panEnabled) return;
    if (openingTool) { placeAtPointer(event, openingTool); return; }
    // Doors and windows: drag along their wall
    // Where a door/window overlaps a selected room's resize nub, the nub wins
    const nub = document.elementsFromPoint(event.clientX, event.clientY).find((el) => el.matches?.("[data-resize]"));
    const opEl = nub ? null : event.target.closest("[data-op-id]");
    if (opEl) {
      const room = roomById(opEl.dataset.opRoom);
      const o = room?.openings.find((x) => x.id === opEl.dataset.opId);
      if (room && o) {
        sel = { rooms: [room.id], furniture: null };
        openWalls.add(`${room.id}:${o.side}`);
        showTab("room");
        renderRooms(); renderInspector(); updateHistoryButtons();
        if (room.locked) { renderOverlays(); toast("This room is locked. Unlock it to move its doors and windows."); return; }
        drag = { type: "opening", room, o, start: o.offset, sx: event.clientX, sy: event.clientY, moved: false };
        renderOverlays();
        canvas.setPointerCapture(event.pointerId);
        event.preventDefault();
        return;
      }
    }
    const handle = nub || event.target.closest("[data-resize]");
    let furnEl = nub ? null : event.target.closest("[data-furniture-id]");
    let roomEl = nub ? nub.closest("[data-room-id]") : event.target.closest("[data-room-id]");
    // First click on furniture selects its room; click again (room already selected) to pick the furniture
    if (furnEl && !event.shiftKey) {
      const f = project.furniture.find((x) => x.id === furnEl.dataset.furnitureId);
      const room = f && K.roomContaining(project.rooms, f);
      const current = selectedFurniture();
      const drillIn = !room || sel.rooms.includes(room.id) || sel.furniture === f.id || (current && K.roomContaining(project.rooms, current) === room) || event.detail > 1;
      if (!drillIn) { furnEl = null; roomEl = roomsLayer.querySelector(`[data-room-id="${CSS.escape(room.id)}"]`); }
    } else if (furnEl && event.shiftKey) {
      const f = project.furniture.find((x) => x.id === furnEl.dataset.furnitureId);
      const room = f && K.roomContaining(project.rooms, f);
      furnEl = null;
      roomEl = room ? roomsLayer.querySelector(`[data-room-id="${CSS.escape(room.id)}"]`) : null;
    }
    if (handle && roomEl) {
      const room = roomById(roomEl.dataset.roomId);
      drag = { type: "resize", dir: handle.dataset.resize, room, start: { x: room.x, y: room.y, w: room.w, h: room.h }, sx: event.clientX, sy: event.clientY, moved: false };
      canvas.setPointerCapture(event.pointerId);
      event.preventDefault();
      return;
    }
    if (furnEl) {
      const f = project.furniture.find((x) => x.id === furnEl.dataset.furnitureId);
      sel = { rooms: [], furniture: f.id };
      renderRooms(); renderOverlays(); renderInspector(); updateHistoryButtons();
      showTab("room");
      if (f.locked) return;
      drag = { type: "furniture", f, start: { x: f.x, y: f.y }, sx: event.clientX, sy: event.clientY, moved: false };
      canvas.setPointerCapture(event.pointerId);
      showTab("room");
      return;
    }
    if (roomEl) {
      const id = roomEl.dataset.roomId;
      if (event.shiftKey || event.ctrlKey || event.metaKey) {
        sel = { rooms: sel.rooms.includes(id) ? sel.rooms.filter((x) => x !== id) : [...sel.rooms, id], furniture: null };
        renderRooms(); renderOverlays(); renderInspector(); updateHistoryButtons();
        return;
      }
      if (!sel.rooms.includes(id)) sel = { rooms: [id], furniture: null };
      sel.furniture = null;
      lastRoomId = id;
      renderRooms(); renderOverlays(); renderInspector(); updateHistoryButtons();
      if (activeTab !== "room" && activeTab !== "checks") showTab("room");
      const moving = selectedRooms().filter((r) => !r.locked);
      if (!moving.length) { if (roomById(id).locked) toast("This room is locked. Unlock it to move it."); return; }
      drag = {
        type: "rooms", rooms: moving, starts: moving.map((r) => ({ x: r.x, y: r.y })),
        furn: project.furniture.filter((f) => moving.some((r) => K.roomContaining([r], f))).map((f) => ({ f, x: f.x, y: f.y })),
        sx: event.clientX, sy: event.clientY, moved: false,
      };
      canvas.setPointerCapture(event.pointerId);
      return;
    }
    if (sel.rooms.length || sel.furniture) { sel = { rooms: [], furniture: null }; renderRooms(); renderOverlays(); renderInspector(); updateHistoryButtons(); }
  });
  canvas.addEventListener("pointermove", (event) => {
    if (!drag) return;
    const c = cellPx();
    const dxPx = event.clientX - drag.sx, dyPx = event.clientY - drag.sy;
    if (drag.type === "opening") {
      const { room, o } = drag;
      const along = o.side === "top" || o.side === "bottom" ? dxPx : dyPx;
      o.offset = clamp(snap(drag.start + along / ftPx()), 0, K.wallLength(room, o.side) - o.width);
      drag.moved = drag.moved || o.offset !== drag.start;
      renderOverlays();
      refreshDragChecks();
      const lead = leadText(room, o);
      readout.innerHTML = `<b>${C.OPENING_TYPES[o.kind].label}</b><span>${o.offset} ft from the ${o.side === "top" || o.side === "bottom" ? "west" : "north"} end of the ${DIR_WORD[o.side]} wall</span><span class="${lead.warn ? "bad" : "ok"}">${escapeHTML(lead.text)}</span>`;
      const seg = K.openingSegment(room, o), p = ftPx();
      readout.hidden = false;
      readout.classList.remove("flip");
      readout.style.left = `${(seg.orient === "h" ? seg.b : seg.line) * p + 10}px`;
      readout.style.top = `${(seg.orient === "h" ? seg.line : seg.a) * p + 6}px`;
      return;
    }
    if (drag.type === "rooms") {
      let dx = snapCells(dxPx / c), dy = snapCells(dyPx / c);
      const minX = Math.min(...drag.starts.map((s) => s.x)), minY = Math.min(...drag.starts.map((s) => s.y));
      const maxX = Math.max(...drag.rooms.map((r, i) => drag.starts[i].x + r.w)), maxY = Math.max(...drag.rooms.map((r, i) => drag.starts[i].y + r.h));
      if (drag.rooms.length === 1 && $("[data-magnet]").checked) [dx, dy] = magneticMove(drag.rooms[0], drag.starts[0], dx, dy);
      dx = clamp(dx, -minX, cols() - maxX); dy = clamp(dy, -minY, rows() - maxY);
      drag.rooms.forEach((r, i) => { r.x = drag.starts[i].x + dx; r.y = drag.starts[i].y + dy; });
      drag.furn.forEach((it) => { it.f.x = it.x + dx * FT; it.f.y = it.y + dy * FT; });
      drag.moved = dx !== 0 || dy !== 0 || drag.moved;
      drag.rooms.forEach((r) => { const el = roomsLayer.querySelector(`[data-room-id="${CSS.escape(r.id)}"]`); el.style.setProperty("--x", r.x); el.style.setProperty("--y", r.y); el.classList.add("dragging"); });
      renderOverlays();
      refreshDragChecks();
      showGuides(drag.rooms);
    } else if (drag.type === "resize") {
      const dx = snapCells(dxPx / c), dy = snapCells(dyPx / c);
      const s = drag.start;
      let { x, y, w, h } = s;
      if (drag.dir.includes("e")) w = clamp(s.w + dx, 2, cols() - s.x);
      if (drag.dir.includes("s")) h = clamp(s.h + dy, 2, rows() - s.y);
      if (drag.dir.includes("w")) { const nx = clamp(s.x + dx, 0, s.x + s.w - 2); w = s.w + (s.x - nx); x = nx; }
      if (drag.dir.includes("n")) { const ny = clamp(s.y + dy, 0, s.y + s.h - 2); h = s.h + (s.y - ny); y = ny; }
      Object.assign(drag.room, { x, y, w, h });
      drag.room.openings.forEach((o) => K.fitOpening(drag.room, o));
      drag.moved = true;
      const el = roomsLayer.querySelector(`[data-room-id="${CSS.escape(drag.room.id)}"]`);
      el.style.cssText = `--x:${x};--y:${y};--w:${w};--h:${h}`;
      el.querySelector(".room-size").textContent = `${w * FT}' × ${h * FT}'`;
      renderOverlays();
      refreshDragChecks();
      showGuides([drag.room]);
      showReadout(drag.room);
    } else if (drag.type === "furniture") {
      const p = ftPx();
      const f = drag.f;
      f.x = clamp(snap(drag.start.x + dxPx / p), 0, project.requirements.width - f.w);
      f.y = clamp(snap(drag.start.y + dyPx / p), 0, project.requirements.length - f.h);
      drag.moved = drag.moved || f.x !== drag.start.x || f.y !== drag.start.y;
      const el = furnitureLayer.querySelector(`[data-furniture-id="${CSS.escape(f.id)}"]`);
      el.style.left = `${f.x * p}px`; el.style.top = `${f.y * p}px`;
      refreshDragChecks();
    }
  });
  function refreshDragChecks() {
    const failed = designChecks().filter((r) => r.status === "fail");
    const rooms = new Set(failed.flatMap((r) => r.offenders));
    const fixtures = new Set(failed.flatMap((r) => r.items.map((it) => it.fixture)));
    $("[data-room-id]", roomsLayer).forEach((el) => el.classList.toggle("has-issue", rooms.has(el.dataset.roomId)));
    $("[data-furniture-id]", furnitureLayer).forEach((el) => el.classList.toggle("fixture-conflict", fixtures.has(el.dataset.furnitureId)));
    if (activeTab === "checks") renderChecks();
  }
  const endDrag = () => {
    if (!drag) return;
    const moved = drag.moved;
    const ended = drag;
    drag = null;
    guidesLayer.innerHTML = "";
    hideReadout();
    if (ended.type === "opening") {
      const { room, o } = ended;
      if (!moved) { renderOverlays(); return; }
      const res = K.snapOpening(project.rooms, room, o, o.side, o.offset);
      if (!res.ok) { o.offset = ended.start; renderAll(); toast(res.reason); return; }
      commit(`${C.OPENING_TYPES[o.kind].label} moved – ${leadText(room, o).text.toLowerCase()}.`);
      return;
    }
    if (moved) commit(); else { renderRooms(); renderOverlays(); }
  };
  canvas.addEventListener("pointerup", endDrag);
  canvas.addEventListener("pointercancel", endDrag);
  canvas.addEventListener("dblclick", (event) => {
    const roomEl = event.target.closest("[data-room-id]");
    if (!roomEl) return;
    sel = { rooms: [roomEl.dataset.roomId], furniture: null };
    showTab("room");
    renderInspector();
    const input = panel.querySelector('[data-field="name"]');
    input?.focus();
    input?.select();
  });
  canvas.addEventListener("focusin", (event) => {
    const roomEl = event.target.closest("[data-room-id]");
    if (roomEl && !sel.rooms.includes(roomEl.dataset.roomId) && !drag) { sel = { rooms: [roomEl.dataset.roomId], furniture: null }; renderInspector(); roomsLayer.querySelectorAll(".canvas-room").forEach((el) => el.classList.toggle("selected", sel.rooms.includes(el.dataset.roomId))); }
  });

  /* ---------- keyboard ---------- */
  document.addEventListener("keydown", (event) => {
    if ($$("dialog").some((d) => d.open)) return;
    if (event.target.closest?.("input, textarea, select, [contenteditable]")) return;
    const mod = event.ctrlKey || event.metaKey;
    const key = event.key.toLowerCase();
    if (mod && key === "z") { event.preventDefault(); $(event.shiftKey ? "[data-redo]" : "[data-undo]").click(); return; }
    if (mod && key === "y") { event.preventDefault(); $("[data-redo]").click(); return; }
    if (mod && key === "d") { event.preventDefault(); const ids = duplicateRooms(selectedRooms()); if (ids.length) { sel.rooms = ids; commit("Duplicated."); } return; }
    if (mod && key === "a" && event.target.closest?.(".canvas-section, body")) { event.preventDefault(); sel = { rooms: project.rooms.map((r) => r.id), furniture: null }; renderAll(); return; }
    if (key === "escape") { chooseOpening(""); sel = { rooms: [], furniture: null }; renderAll(); return; }
    const onCanvas = Boolean(event.target.closest?.("#floorplan-canvas"));
    if (!onCanvas) return;
    if (key === "delete" || key === "backspace") { event.preventDefault(); deleteSelection(); return; }
    if (key === "r") {
      const f = selectedFurniture();
      if (f) { rotateFurniture(f); commit(); refocus(); return; }
      selectedRooms().filter((r) => !r.locked).forEach(rotateRoom);
      commit(); refocus();
      return;
    }
    if (event.key.startsWith("Arrow")) {
      event.preventDefault();
      const d = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[event.key];
      const f = selectedFurniture();
      if (f) {
        if (f.locked) return;
        const step = event.shiftKey ? 2 : snapFeet;
        f.x = clamp(f.x + d[0] * step, 0, project.requirements.width - f.w);
        f.y = clamp(f.y + d[1] * step, 0, project.requirements.length - f.h);
      } else {
        const step = (event.shiftKey ? 3 : 1) * snapFeet / FT;
        const rooms = selectedRooms().filter((r) => !r.locked);
        if (!rooms.length) return;
        const dx = clamp(d[0] * step, -Math.min(...rooms.map((r) => r.x)), cols() - Math.max(...rooms.map((r) => r.x + r.w)));
        const dy = clamp(d[1] * step, -Math.min(...rooms.map((r) => r.y)), rows() - Math.max(...rooms.map((r) => r.y + r.h)));
        rooms.forEach((r) => K.moveRoom(project, r, r.x + dx, r.y + dy));
      }
      commit();
      refocus();
    }
  });
  function refocus() {
    const f = sel.furniture ? furnitureLayer.querySelector(`[data-furniture-id="${CSS.escape(sel.furniture)}"]`) : roomsLayer.querySelector(`[data-room-id="${CSS.escape(sel.rooms[sel.rooms.length - 1] || "")}"]`);
    f?.focus();
  }

  /* ---------- toolbar ---------- */
  $("[data-undo]").addEventListener("click", () => { if (historyIndex > 0) restore(historyIndex - 1); });
  $("[data-redo]").addEventListener("click", () => { if (historyIndex < history.length - 1) restore(historyIndex + 1); });
  $("[data-delete-selection]").addEventListener("click", deleteSelection);
  const gridButton = $("[data-toggle-grid]");
  gridButton.addEventListener("click", () => { const hidden = canvas.classList.toggle("no-grid"); gridButton.setAttribute("aria-pressed", String(!hidden)); });
  const furnButton = $("[data-toggle-furniture]");
  furnButton.addEventListener("click", () => { showFurniture = !showFurniture; furnButton.setAttribute("aria-pressed", String(showFurniture)); renderOverlays(); });
  function setZoom(z) {
    zoom = clamp(z, 50, 160);
    $("[data-zoom-label]").textContent = `${zoom}%`;
    $("[data-zoom-out]").disabled = zoom <= 50;
    $("[data-zoom-in]").disabled = zoom >= 160;
    renderCanvas();
  }
  function fitZoom() {
    const vp = $(".canvas-viewport");
    const fitW = (vp.clientWidth - 90) / (cols() * 22), fitH = (vp.clientHeight - 90) / (rows() * 22);
    const fit = Math.floor(Math.min(fitW, fitH) * 10) * 10;
    if (fit > 0 && fit < 100) setZoom(Math.max(50, fit)); else if (zoom !== 100) setZoom(100);
  }
  $("[data-zoom-in]").addEventListener("click", () => setZoom(zoom + 10));
  $("[data-zoom-out]").addEventListener("click", () => setZoom(zoom - 10));
  $("[data-save]").addEventListener("click", () => { if (persist()) toast("Your floor plan is saved in this browser."); });
  $("[data-snap]").addEventListener("change", (e) => { snapFeet = Number(e.target.value); renderCanvas(); });
  $("[data-dimensions]").addEventListener("change", (e) => canvas.classList.toggle("hide-dimensions", !e.target.checked));
  $("[data-plan-view]").addEventListener("change", (e) => { blueprint = e.target.value === "blueprint"; canvas.classList.toggle("blueprint", blueprint); renderOverlays(); });
  $("[data-clearance]").addEventListener("change", (e) => { showClearance = e.target.checked; renderOverlays(); });
  $("[data-download]").addEventListener("change", async (e) => {
    const format = e.target.value;
    e.target.value = "";
    if (!format) return;
    try { await Files.exportPlan(project, format, {blueprint, dimensions:$("[data-dimensions]").checked, furniture:showFurniture}); }
    catch { toast("Could not download the floor plan."); }
  });
  const openingPalette = $("[data-opening-palette]");
  const openingKinds = ["door", "double-door", "sliding-door", "window", "bay-window", "opening"];
  openingPalette.innerHTML = openingKinds.map((kind) => '<button type="button" class="chip-button" draggable="true" aria-pressed="false" data-place-opening="' + kind + '">' + C.OPENING_TYPES[kind].label + "</button>").join("");
  function chooseOpening(kind) {
    openingTool = kind;
    canvas.classList.toggle("door-mode", Boolean(kind));
    $$("[data-place-opening]").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.placeOpening === kind)));
  }
  openingPalette.addEventListener("click", (event) => {
    const kind = event.target.closest("[data-place-opening]")?.dataset.placeOpening;
    if (kind) chooseOpening(openingTool === kind ? "" : kind);
  });
  const dragFormat = "application/x-blueprint-opening";
  openingPalette.addEventListener("dragstart", (event) => {
    const kind = event.target.closest("[data-place-opening]")?.dataset.placeOpening;
    if (kind) { event.dataTransfer.setData(dragFormat, kind); event.dataTransfer.effectAllowed = "copy"; }
  });
  canvas.addEventListener("dragover", (event) => { if (event.dataTransfer.types.includes(dragFormat)) event.preventDefault(); });
  canvas.addEventListener("drop", (event) => {
    const kind = event.dataTransfer.getData(dragFormat);
    if (!openingKinds.includes(kind)) return;
    event.preventDefault();
    placeAtPointer(event, kind);
  });
  function placeAtPointer(event, kind) {
    const bounds = canvas.getBoundingClientRect();
    const x = (event.clientX - bounds.left - canvas.clientLeft) / ftPx(), y = (event.clientY - bounds.top - canvas.clientTop) / ftPx();
    const candidates = project.rooms.flatMap((room) => K.SIDES.map((side) => {
      const edge = K.edge(room, side), along = edge.orient === "h" ? x : y;
      return {room, side, offset:along - edge.a - C.OPENING_TYPES[kind].width / 2, distance:Math.hypot((edge.orient === "h" ? y : x) - edge.line, along - clamp(along, edge.a, edge.b))};
    })).sort((a,b) => a.distance - b.distance);
    for (const {room, side, offset, distance} of candidates) {
      if (distance * ftPx() > 12) break;
      if (room.locked || !K.placeOpening(project.rooms, room, kind, side, snap(offset))) continue;
      sel = {rooms:[room.id], furniture:null};
      openWalls.add(room.id + ":" + side);
      chooseOpening("");
      showTab("room");
      commit(C.OPENING_TYPES[kind].label + " added.");
      return;
    }
    toast("Choose an unlocked wall with space for this opening.");
  }
  function magneticMove(room, start, dx, dy) {
    const x = start.x + dx, y = start.y + dy;
    const choices = [];
    for (const other of project.rooms) {
      if (other === room) continue;
      if (y < other.y + other.h && other.y < y + room.h) {
        for (const edge of [other.x - room.w, other.x + other.w]) choices.push({x:edge, y});
      }
      if (x < other.x + other.w && other.x < x + room.w) {
        for (const edge of [other.y - room.h, other.y + other.h]) choices.push({x, y:edge});
      }
    }
    const distance = (p) => Math.hypot(p.x-x,p.y-y);
    const target = choices.sort((a,b) => distance(a)-distance(b)).find((p) => distance(p) <= .5 && fits({...room,...p},[room.id]));
    return target ? [target.x-start.x,target.y-start.y] : [dx,dy];
  }
  const viewport = $(".canvas-viewport");
  let pan = null;
  $("[data-pan]").addEventListener("click", (event) => {
    panEnabled = !panEnabled;
    event.currentTarget.setAttribute("aria-pressed", String(panEnabled));
    viewport.classList.toggle("pan-mode", panEnabled);
  });
  viewport.addEventListener("pointerdown", (e) => {
    if (!panEnabled || e.button !== 0) return;
    pan = {x:e.clientX + viewport.scrollLeft, y:e.clientY + viewport.scrollTop};
    viewport.setPointerCapture(e.pointerId);
    e.preventDefault();
  });
  viewport.addEventListener("pointermove", (e) => { if (pan) viewport.scrollTo(pan.x - e.clientX, pan.y - e.clientY); });
  viewport.addEventListener("lostpointercapture", () => { pan = null; });

  // Rename
  const renameDialog = $("[data-rename-dialog]");
  const renameForm = $("[data-rename-form]");
  $("[data-edit-title]").addEventListener("click", () => {
    renameForm.elements.projectName.value = titleEl.textContent;
    renameDialog.showModal();
    renameForm.elements.projectName.select();
  });
  renameForm.addEventListener("submit", (event) => {
    event.preventDefault();
    const title = renameForm.elements.projectName.value.trim();
    if (event.submitter?.value === "save" && title) {
      titleEl.textContent = title;
      document.title = `${title} — Blueprint Designer`;
      persist();
      renderInspector();
      toast("Project renamed.");
    }
    renameDialog.close();
  });

  /* ---------- 3D view & AI style render ---------- */
  const dialog3d = $("[data-3d-dialog]");
  const canvas3d = $("[data-3d-canvas]");
  const view = { yaw: -30, pitch: 52, zoom: 1, cutaway: true, furniture: true };
  const draw3d = () => window.BP3D.draw(canvas3d, project, view);
  $("[data-open-3d]").addEventListener("click", () => {
    $("[data-render-room]").innerHTML = project.rooms.filter((r) => !K.isOutdoor(r) && C.categoryOf(r) !== "circulation").map((r) => `<option value="${r.id}">${escapeHTML(r.name)}</option>`).join("");
    $("[data-render-result]").hidden = true;
    dialog3d.showModal();
    requestAnimationFrame(draw3d);
  });
  $$("[data-3d-rotate]").forEach((b) => b.addEventListener("click", () => { view.yaw += Number(b.dataset["3dRotate"]); draw3d(); }));
  $("[data-3d-cutaway]").addEventListener("change", (e) => { view.cutaway = e.target.checked; draw3d(); });
  $("[data-3d-furniture]").addEventListener("change", (e) => { view.furniture = e.target.checked; draw3d(); });
  let orbit = null;
  canvas3d.addEventListener("pointerdown", (e) => { orbit = { x: e.clientX, y: e.clientY, yaw: view.yaw, pitch: view.pitch }; canvas3d.setPointerCapture(e.pointerId); });
  canvas3d.addEventListener("pointermove", (e) => { if (!orbit) return; view.yaw = orbit.yaw + (e.clientX - orbit.x) * 0.4; view.pitch = clamp(orbit.pitch - (e.clientY - orbit.y) * 0.25, 20, 85); draw3d(); });
  canvas3d.addEventListener("pointerup", () => { orbit = null; });
  canvas3d.addEventListener("wheel", (e) => { e.preventDefault(); view.zoom = clamp(view.zoom * (e.deltaY < 0 ? 1.1 : 0.9), 0.5, 3); draw3d(); }, { passive: false });
  window.addEventListener("resize", () => { if (dialog3d.open) draw3d(); });
  $("[data-render]").addEventListener("click", async (event) => {
    const room = roomById($("[data-render-room]").value);
    const style = $("[data-render-style]").value;
    const out = $("[data-render-result]");
    out.hidden = false;
    out.innerHTML = '<p class="ai-thinking">Creating your render…</p>';
    event.currentTarget.disabled = true;
    const res = await AI.renderStyle({ style, room: room ? { name: room.name, type: C.subtypeOf(room).label, width: room.w * FT, length: room.h * FT } : null, furniture: room ? project.furniture.filter((f) => K.roomContaining([room], f)).map((f) => C.FURNITURE_BY_ID[f.kind]?.label) : [] });
    event.currentTarget.disabled = false;
    if (res.image) out.innerHTML = `<img src="${escapeHTML(res.image)}" alt="${escapeHTML(style)} style render of the ${escapeHTML(room?.name || "room")}">`;
    else out.innerHTML = `<p><b>${escapeHTML(style)} ${escapeHTML(room?.name || "room")}</b> – ${escapeHTML(res.error)}</p><p class="panel-note">The 3D view above works offline. Photo-style renders need an image AI service connected through <code>api/ai.js</code>.</p>`;
  });

  /* ---------- cloud status (js/backend.js) ---------- */
  const SYNC_TEXT = { saving: "Saving to your account…", saved: "Saved to your account", offline: "Offline – saved in this browser", error: "Cloud save failed – kept in this browser, retrying" };
  document.addEventListener("bp:sync", (e) => { if (SYNC_TEXT[e.detail.status]) $("[data-save-state]").textContent = SYNC_TEXT[e.detail.status]; });
  document.addEventListener("bp:config", () => { $("[data-ai-source]").textContent = AI.hasRemote() ? "Qwen + built-in" : "Built-in AI"; renderChecks(); });

  /* ---------- start ---------- */
  saveHistory();
  renderAll();
  fitZoom();
  persist();
  if (params.has("ai")) {
    showTab("ai");
    const req = project.requirements;
    const box = $("#ai-brief-text");
    const extra = read("blueprint-ai-brief", "");
    // What the person typed wins over the form's defaults
    const said = (re) => re.test(String(extra).toLowerCase());
    const parts = [];
    if (!said(/\d{2,3}\s*(?:ft|feet|')?\s*(?:x|×|by)\s*\d{2,3}/)) parts.push(`${req.width}×${req.length} ft plot`);
    if (!said(/\b(bed|bedrooms?|br|bhk|studio)\b/)) parts.push(plural(req.bedrooms, "bedroom"));
    if (!said(/\bbath/)) parts.push(plural(req.bathrooms, "bathroom"));
    if (req.parking && !said(/garage|carport|parking/)) parts.push("garage");
    if (req.balcony && !said(/patio|deck|balcony|garden/)) parts.push("patio");
    box.value = [extra, ...parts].filter(Boolean).join(", ");
    BP.remove?.("blueprint-ai-brief");
    if (!project.rooms.length) $("[data-ai-brief]").requestSubmit(); else box.focus();
    window.history.replaceState(null, "", "editor.html");
  }
})();
