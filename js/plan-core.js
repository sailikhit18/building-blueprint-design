/* Blueprint Designer – plan geometry, design checks, fixes and auto-furnishing.
 * Units: rooms use grid cells (1 cell = 2 ft); openings and furniture use feet.
 * Canvas top = north.
 */
(() => {
  "use strict";
  const C = window.BPCatalog;
  const FT = 2;
  const SIDES = ["top", "right", "bottom", "left"];
  const OPPOSITE = { top: "bottom", bottom: "top", left: "right", right: "left" };
  const PASSAGES = new Set(["door", "double-door", "sliding-door", "entrance", "opening", "garage-door"]);
  const isWindow = (kind) => kind === "window" || kind === "bay-window";
  const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
  const round1 = (v) => Math.round(v * 2) / 2; // snap to 0.5 ft
  let idCounter = 0;
  const newId = (prefix) => `${prefix}-${Date.now().toString(36)}-${(idCounter++).toString(36)}`;

  const overlaps = (a, b) => a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;
  const overlapArea = (a, b) => Math.max(0, Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x)) * Math.max(0, Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y));
  const ftRect = (r) => ({ x: r.x * FT, y: r.y * FT, w: r.w * FT, h: r.h * FT });
  const isOutdoor = (room) => C.subtypeOf(room).outdoor;
  const wallLength = (room, side) => (side === "top" || side === "bottom" ? room.w : room.h) * FT;

  /* ---------- plot & setbacks ---------- */
  // Setbacks are empty margins along each edge of the plot, by compass side (canvas top = north).
  // Older projects stored them relative to a road side ("front/back/left/right" + facing); convert those once.
  const LEGACY_FACING = {
    S: { front: "south", back: "north", left: "west", right: "east" },
    N: { front: "north", back: "south", left: "east", right: "west" },
    E: { front: "east", back: "west", left: "south", right: "north" },
    W: { front: "west", back: "east", left: "north", right: "south" },
  };
  const COMPASS_TO_SIDE = { north: "top", south: "bottom", east: "right", west: "left" };
  function plotDefaults(plot) {
    const p = { currency: "USD", quality: "standard", rate: null, ...(plot || {}) };
    const sb = { north: 0, south: 0, east: 0, west: 0 };
    const old = plot?.setbacks || {};
    if (["front", "back", "left", "right"].some((k) => k in old)) {
      const map = LEGACY_FACING[plot.facing] || LEGACY_FACING.S;
      Object.entries(map).forEach(([rel, compass]) => { sb[compass] = Number(old[rel]) || 0; });
    }
    ["north", "south", "east", "west"].forEach((k) => { if (k in old) sb[k] = Number(old[k]) || 0; });
    delete p.facing;
    p.setbacks = sb;
    return p;
  }
  // Setbacks per canvas side, in cells (rounded up)
  function setbackCells(plot) {
    const p = plotDefaults(plot);
    const out = { top: 0, right: 0, bottom: 0, left: 0 };
    Object.entries(COMPASS_TO_SIDE).forEach(([compass, side]) => { out[side] = Math.ceil((Number(p.setbacks[compass]) || 0) / FT); });
    return out;
  }
  function buildableRect(plot, cols, rows) {
    const s = setbackCells(plot);
    return { x: s.left, y: s.top, w: Math.max(0, cols - s.left - s.right), h: Math.max(0, rows - s.top - s.bottom) };
  }

  /* ---------- rooms ---------- */
  function normalizeRoom(room) {
    const sub = C.subtypeOf(room);
    const r = { ...room, subtype: sub.id, type: sub.category, locked: Boolean(room.locked) };
    if (!Array.isArray(r.openings)) {
      r.openings = [];
      if (room.door !== false) r.openings.push({ id: newId("op"), kind: "door", side: "bottom", offset: Math.max(0.5, round1(wallLength(r, "bottom") / 2 - 1.5)), width: 3, swing: "left" });
    }
    delete r.door;
    r.openings = r.openings.filter((o) => o && SIDES.includes(o.side) && Object.hasOwn(C.OPENING_TYPES, o.kind)).map((o) => fitOpening(r, { ...o }));
    return r;
  }
  function makeRoom(subtypeId, x, y, w, h, name) {
    const sub = C.SUBTYPES[subtypeId] || C.SUBTYPES.bedroom;
    const [dw, dh] = sub.size;
    return { id: newId(sub.category), name: name || sub.label, type: sub.category, subtype: sub.id, x, y, w: w ?? dw, h: h ?? dh, locked: false, openings: [] };
  }
  // Keep an opening inside its wall
  function fitOpening(room, o) {
    const len = wallLength(room, o.side);
    o.width = clamp(Number(o.width) || C.OPENING_TYPES[o.kind]?.width || 3, 1.5, Math.max(1.5, len - 0.5));
    o.offset = clamp(round1(Number(o.offset) || 0), 0, Math.max(0, len - o.width));
    return o;
  }
  function addOpening(room, kind, side, offset, width) {
    const w = width ?? C.OPENING_TYPES[kind]?.width ?? 3;
    const len = wallLength(room, side);
    const o = fitOpening(room, { id: newId("op"), kind, side, offset: offset ?? (len - w) / 2, width: w, swing: "left" });
    room.openings.push(o);
    return o;
  }

  /* ---------- geometry of walls ---------- */
  function edge(room, side) {
    const r = ftRect(room);
    if (side === "top") return { orient: "h", line: r.y, a: r.x, b: r.x + r.w };
    if (side === "bottom") return { orient: "h", line: r.y + r.h, a: r.x, b: r.x + r.w };
    if (side === "left") return { orient: "v", line: r.x, a: r.y, b: r.y + r.h };
    return { orient: "v", line: r.x + r.w, a: r.y, b: r.y + r.h };
  }
  function openingSegment(room, o) {
    const e = edge(room, o.side);
    return { ...e, a: e.a + o.offset, b: e.a + o.offset + o.width };
  }
  // Rooms on the other side of a wall segment
  function roomsAcross(rooms, room, side, a, b, minOverlap = 0.5) {
    const opp = OPPOSITE[side];
    const e = edge(room, side);
    return rooms.filter((other) => {
      if (other.id === room.id) return false;
      const oe = edge(other, opp);
      if (oe.line !== e.line) return false;
      return Math.min(b, oe.b) - Math.max(a, oe.a) >= minOverlap;
    });
  }
  // Is this part of the wall on the outside of the house? (outdoor spaces count as outside)
  function isExterior(rooms, room, side, a, b) {
    return roomsAcross(rooms, room, side, a, b, 0.01).every((other) => isOutdoor(other) && !isOutdoor(room));
  }
  function sharedSpan(roomA, roomB) {
    for (const side of SIDES) {
      const e = edge(roomA, side);
      const oe = edge(roomB, OPPOSITE[side]);
      if (e.orient === oe.orient && e.line === oe.line) {
        const a = Math.max(e.a, oe.a), b = Math.min(e.b, oe.b);
        if (b - a > 0) return { side, a, b, len: b - a, wallStart: e.a };
      }
    }
    return null;
  }

  /* ---------- wall segments ----------
   * A room's wall is split into segments by whatever lies on the other side:
   * a neighbouring room, or the outside (an outdoor space such as a patio counts as outside).
   * Offsets are measured in feet from the wall's start (west end for N/S walls, north end for E/W walls).
   */
  const MIN_PASSAGE_FT = 2.5; // a door/archway links two rooms when at least this much of it (or all of it, if narrower) lies on their shared wall
  function wallSegments(rooms, room, side) {
    const e = edge(room, side);
    const opp = OPPOSITE[side];
    const cuts = [];
    rooms.forEach((other) => {
      if (other.id === room.id) return;
      const oe = edge(other, opp);
      if (oe.line !== e.line) return;
      const a = Math.max(e.a, oe.a), b = Math.min(e.b, oe.b);
      if (b - a > 0) cuts.push({ a, b, to: other });
    });
    cuts.sort((p, q) => p.a - q.a);
    const segs = [];
    let pos = e.a;
    cuts.forEach((c) => {
      if (c.a > pos) segs.push({ a: pos, b: c.a, to: null });
      if (c.b > pos) segs.push({ a: Math.max(c.a, pos), b: c.b, to: c.to });
      pos = Math.max(pos, c.b);
    });
    if (pos < e.b) segs.push({ a: pos, b: e.b, to: null });
    return segs.map((s) => ({ ...s, side, start: s.a - e.a, end: s.b - e.a, len: s.b - s.a, outside: !s.to || (isOutdoor(s.to) && !isOutdoor(room)) }));
  }
  // Which segment an opening sits on (the one it overlaps most), and whether it fits inside it
  function openingPlacement(rooms, room, o) {
    const s = openingSegment(room, o);
    let best = null;
    wallSegments(rooms, room, o.side).forEach((seg) => {
      const ov = Math.min(s.b, seg.b) - Math.max(s.a, seg.a);
      if (ov > 0 && (!best || ov > best.ov)) best = { seg, ov };
    });
    if (!best) return { seg: null, to: null, outside: true, within: false };
    return { seg: best.seg, to: best.seg.to, outside: best.seg.outside, within: best.ov >= o.width - 0.01 };
  }
  // Segments an opening of this kind may sit on
  function validSegments(rooms, room, side, kind) {
    const needOutside = isWindow(kind) || kind === "entrance" || kind === "garage-door";
    return wallSegments(rooms, room, side).filter((seg) => (needOutside ? seg.outside : true));
  }
  // Put an opening on a valid segment of the given wall, as close as possible to the wanted offset.
  // Returns { ok, reason } and updates o in place when ok.
  function snapOpening(rooms, room, o, side = o.side, wantOffset = o.offset) {
    const segs = validSegments(rooms, room, side, o.kind);
    const minW = isWindow(o.kind) ? 1.5 : 2;
    const usable = segs.filter((seg) => seg.len >= minW + (seg.to ? 0.5 : 0));
    if (!usable.length) {
      const what = C.OPENING_TYPES[o.kind]?.label.toLowerCase() || "opening";
      return { ok: false, reason: isWindow(o.kind) || o.kind === "entrance" || o.kind === "garage-door" ? `This wall has no outside section long enough for a ${what}.` : `This wall is too short for a ${what}.` };
    }
    const centre = wantOffset + o.width / 2;
    const dist = (seg) => (centre < seg.start ? seg.start - centre : centre > seg.end ? centre - seg.end : 0);
    const seg = usable.sort((p, q) => dist(p) - dist(q) || q.len - p.len)[0];
    const margin = seg.to ? 0.25 : 0;
    const room_ = Math.floor((seg.len - 2 * margin) * 2) / 2; // longest width that fits, in 0.5 ft steps
    o.side = side;
    o.width = Math.min(room_, Math.max(minW, round1(Number(o.width) || 3)));
    o.offset = round1(clamp(wantOffset, seg.start + margin, seg.end - margin - o.width));
    return { ok: true, to: seg.to, outside: seg.outside };
  }
  // Add a new opening on a valid segment (best wall if side is not given). Returns the opening or null.
  function placeOpening(rooms, room, kind, side = null, offset = null, width = null) {
    const w = width ?? C.OPENING_TYPES[kind]?.width ?? 3;
    const sides = side ? [side] : SIDES.slice().sort((p, q) => {
      const score = (s) => validSegments(rooms, room, s, kind).reduce((m, seg) => Math.max(m, seg.len), 0) - room.openings.filter((x) => x.side === s).length * 4;
      return score(q) - score(p);
    });
    for (const s of sides) {
      const o = { id: newId("op"), kind, side: s, offset: 0, width: w, swing: "left" };
      const len = wallLength(room, s);
      // default: middle of the longest valid segment
      const segs = validSegments(rooms, room, s, kind).sort((p, q) => q.len - p.len);
      const want = offset ?? (segs[0] ? (segs[0].start + segs[0].end) / 2 - w / 2 : (len - w) / 2);
      if (snapOpening(rooms, room, o, s, want).ok) { room.openings.push(o); return o; }
    }
    return null;
  }
  // Door (or archway) centred on the wall two rooms share. Returns the opening or null.
  function doorBetween(a, b, kind = "door", width = null) {
    const s = sharedSpan(a, b);
    if (!s || s.len < 3) return null;
    const w = Math.min(width ?? (kind === "opening" ? Math.min(6, s.len - 1) : 3), s.len - 0.5);
    const o = { id: newId("op"), kind, side: s.side, offset: round1((s.a + s.b) / 2 - w / 2 - s.wallStart), width: round1(w), swing: "left" };
    a.openings.push(o);
    return o;
  }

  /* ---------- connections & reachability ---------- */
  const isPrivate = (room) => C.PRIVATE_CATEGORIES.includes(C.categoryOf(room));
  const isAttached = (room) => C.ATTACHED_SUBTYPES.includes(room.subtype);
  // Every door/archway/entrance and what it connects (b = null means the outside)
  function passageLinks(rooms) {
    const links = [];
    rooms.forEach((room) => room.openings.forEach((o) => {
      if (!PASSAGES.has(o.kind)) return;
      const s = openingSegment(room, o);
      const across = roomsAcross(rooms, room, o.side, s.a, s.b, Math.min(o.width, MIN_PASSAGE_FT) - 0.01);
      if (across.length) across.forEach((other) => links.push({ a: room, b: other, o }));
      else if (isExterior(rooms, room, o.side, s.a, s.b)) links.push({ a: room, b: null, o });
    }));
    return links;
  }
  function connections(rooms) {
    const graph = new Map(rooms.map((r) => [r.id, new Set()]));
    graph.set("outside", new Set());
    passageLinks(rooms).forEach(({ a, b }) => { const bid = b ? b.id : "outside"; graph.get(a.id).add(bid); graph.get(bid).add(a.id); });
    return graph;
  }
  const mainEntrances = (rooms) => rooms.flatMap((r) => r.openings.filter((o) => o.kind === "entrance" && (() => { const s = openingSegment(r, o); return isExterior(rooms, r, o.side, s.a, s.b); })()).map((o) => ({ room: r, o })));
  // Breadth-first walk from the main entrance through doors and archways.
  // Once the walk enters a private room (bedroom or bathroom) it may only continue into that room's
  // attached spaces (en-suite, walk-in closet) – passing through someone's bedroom doesn't count as access.
  function reachability(rooms) {
    const entrances = mainEntrances(rooms);
    const adj = new Map(rooms.map((r) => [r.id, []]));
    passageLinks(rooms).forEach(({ a, b }) => { if (b) { adj.get(a.id).push(b); adj.get(b.id).push(a); } });
    const reached = new Map(); // id -> { via, privateCtx }
    const blockedBy = new Map(); // id -> private room that was in the way
    const queue = [];
    entrances.forEach(({ room }) => {
      if (reached.has(room.id)) return;
      reached.set(room.id, { via: null, privateCtx: isPrivate(room) });
      queue.push(room);
    });
    while (queue.length) {
      const r = queue.shift();
      const ctx = reached.get(r.id).privateCtx;
      adj.get(r.id).forEach((n) => {
        if (reached.has(n.id)) return;
        if (ctx && !isAttached(n)) { if (!blockedBy.has(n.id)) blockedBy.set(n.id, r); return; }
        reached.set(n.id, { via: r.id, privateCtx: ctx || isPrivate(n) });
        queue.push(n);
      });
    }
    // rooms you can walk on from (not inside a private room)
    const open = new Set([...reached].filter(([, v]) => !v.privateCtx).map(([id]) => id));
    blockedBy.forEach((_, id) => { if (reached.has(id)) blockedBy.delete(id); });
    return { entrances, reached: new Set(reached.keys()), open, blockedBy };
  }
  // Kept for older callers: ids reachable from the entrance, plus "outside"
  function reachableFromOutside(rooms) {
    return new Set(["outside", ...reachability(rooms).reached]);
  }

  /* ---------- furniture ---------- */
  function furnitureRect(f) { return { x: f.x, y: f.y, w: f.w, h: f.h }; }
  function roomContaining(rooms, f) {
    const cx = f.x + f.w / 2, cy = f.y + f.h / 2;
    return rooms.find((r) => { const R = ftRect(r); return cx > R.x && cx < R.x + R.w && cy > R.y && cy < R.y + R.h; }) || null;
  }
  function makeFurniture(kind, x, y, w, h, back = "top") {
    const def = C.FURNITURE_BY_ID[kind];
    return { id: newId("fu"), kind, x: round1(x), y: round1(y), w: w ?? def.w, h: h ?? def.d, back };
  }
  const SIDE_TO_ROT = { top: 0, right: 90, bottom: 180, left: 270 };
  const ROT_TO_SIDE = { 0: "top", 90: "right", 180: "bottom", 270: "left" };
  const rotateSideCW = (side) => ROT_TO_SIDE[(SIDE_TO_ROT[side] + 90) % 360];

  // Place furniture for a room against the wall opposite its door
  function furnishRoom(room, rooms) {
    const rules = C.FURNISH[room.subtype];
    if (!rules) return [];
    const R = ftRect(room);
    const door = room.openings.find((o) => PASSAGES.has(o.kind));
    const back = door ? OPPOSITE[door.side] : "top";
    const vertical = back === "left" || back === "right";
    const LW = vertical ? R.h : R.w;
    const LD = vertical ? R.w : R.h;
    const toGlobal = (lx, ly, lw, ld, lback) => {
      const map = {
        top: () => ({ x: R.x + lx, y: R.y + ly, w: lw, h: ld, back: lback }),
        bottom: () => ({ x: R.x + R.w - lx - lw, y: R.y + R.h - ly - ld, w: lw, h: ld, back: OPPOSITE[lback] }),
        left: () => ({ x: R.x + ly, y: R.y + lx, w: ld, h: lw, back: { top: "left", bottom: "right", left: "top", right: "bottom" }[lback] }),
        right: () => ({ x: R.x + R.w - ly - ld, y: R.y + lx, w: ld, h: lw, back: { top: "right", bottom: "left", left: "top", right: "bottom" }[lback] }),
      };
      return map[back]();
    };
    // Door swing zones (in the room-local frame) to keep clear
    const clear = room.openings.filter((o) => PASSAGES.has(o.kind)).map((o) => {
      const s = openingSegment(room, o);
      const g = s.orient === "h"
        ? { x: s.a, y: o.side === "top" ? R.y : R.y + R.h - o.width, w: o.width, h: o.width }
        : { x: o.side === "left" ? R.x : R.x + R.w - o.width, y: s.a, w: o.width, h: o.width };
      return g;
    });
    const placed = [];
    let anchor = null;
    const gap = 0.25;
    rules.forEach(([kind, pos]) => {
      const def = C.FURNITURE_BY_ID[kind];
      let w = def.w, d = def.d, lx, ly, lback = "top";
      if (pos.startsWith("side")) { [w, d] = [def.d, def.w]; }
      switch (pos) {
        case "back-center": lx = (LW - w) / 2; ly = gap; break;
        case "back-left": lx = 0.5; ly = gap; break;
        case "back-right": lx = LW - w - 0.5; ly = gap; break;
        case "back-corner-left": lx = gap; ly = gap; break;
        case "back-corner-right": lx = LW - w - gap; ly = gap; break;
        case "back-beside-left": lx = anchor ? anchor.lx - w - gap : 0.5; ly = gap; break;
        case "back-beside-right": lx = anchor ? anchor.lx + anchor.w + gap : LW - w - 0.5; ly = gap; break;
        case "middle": lx = (LW - w) / 2; ly = (LD - d) / 2; break;
        case "middle-left": lx = LW * 0.27 - w / 2; ly = (LD - d) / 2; break;
        case "middle-right": lx = LW * 0.73 - w / 2; ly = (LD - d) / 2; break;
        case "front-center": lx = (LW - w) / 2; ly = LD - d - gap; lback = "bottom"; break;
        case "front-left": lx = 0.5; ly = LD - d - gap; lback = "bottom"; break;
        case "front-right": lx = LW - w - 0.5; ly = LD - d - gap; lback = "bottom"; break;
        case "side-left": lx = gap; ly = (LD - d) / 2; lback = "left"; break;
        case "side-right": lx = LW - w - gap; ly = (LD - d) / 2; lback = "right"; break;
        default: lx = (LW - w) / 2; ly = (LD - d) / 2;
      }
      if (lx < 0 || ly < 0 || lx + w > LW || ly + d > LD) return; // doesn't fit this room
      const g = toGlobal(lx, ly, w, d, lback);
      if (placed.some((p) => overlaps(p, g)) || clear.some((c) => overlaps(c, g))) return;
      const item = makeFurniture(kind, g.x, g.y, g.w, g.h, g.back);
      placed.push(item);
      if (pos === "back-center") anchor = { lx, w };
    });
    return placed;
  }

  /* ---------- automatic doors & windows ---------- */
  // Window on each habitable room's longest exterior wall, if it has none
  function addMissingWindows(rooms, { all = false, only = null } = {}) {
    let added = 0;
    rooms.forEach((room) => {
      if (only && !only.includes(room.id)) return;
      const sub = C.subtypeOf(room);
      if (sub.outdoor || sub.category === "garage" || sub.category === "circulation") return;
      if (!all && !sub.habitable && sub.category !== "bathroom" && sub.category !== "kitchen") return;
      if (room.openings.some((o) => isWindow(o.kind) && isExterior(rooms, room, o.side, openingSegment(room, o).a, openingSegment(room, o).b))) return;
      const candidates = SIDES.map((side) => {
        const e = edge(room, side);
        const blockers = roomsAcross(rooms, room, side, e.a, e.b, 0.01).filter((o) => !(isOutdoor(o) && !isOutdoor(room)));
        // longest free run along this wall
        const cuts = blockers.map((o) => { const oe = edge(o, OPPOSITE[side]); return [Math.max(e.a, oe.a), Math.min(e.b, oe.b)]; })
          .concat(room.openings.filter((o) => o.side === side).map((o) => { const s = openingSegment(room, o); return [s.a - 0.5, s.b + 0.5]; }))
          .sort((p, q) => p[0] - q[0]);
        let best = { len: 0 }, pos = e.a;
        cuts.forEach(([a, b]) => { if (a - pos > best.len) best = { len: a - pos, a: pos }; pos = Math.max(pos, b); });
        if (e.b - pos > best.len) best = { len: e.b - pos, a: pos };
        return { side, ...best, wallStart: e.a };
      }).filter((c) => c.len >= 2.5).sort((p, q) => q.len - p.len);
      if (!candidates.length) return;
      const c = candidates[0];
      const width = Math.min(sub.category === "bathroom" ? 2.5 : 4, c.len - 1);
      addOpening(room, "window", c.side, c.a - c.wallStart + (c.len - width) / 2, width);
      added++;
    });
    return added;
  }
  // Main entrance on the most public room's outside wall (the south side is tried first by convention; it can be moved)
  function ensureEntrance(rooms) {
    if (rooms.some((r) => r.openings.some((o) => o.kind === "entrance"))) return false;
    const front = "bottom";
    const order = ["foyer", "living-room", "great-room", "family-room", "hallway", "dining-room", "kitchen"];
    const candidates = rooms.filter((r) => !isOutdoor(r)).sort((a, b) => {
      const ia = order.indexOf(a.subtype), ib = order.indexOf(b.subtype);
      return (ia < 0 ? 99 : ia) - (ib < 0 ? 99 : ib);
    });
    for (const room of candidates) {
      for (const side of [front, ...SIDES.filter((s) => s !== front)]) {
        const e = edge(room, side);
        if (e.b - e.a < 4) continue;
        const mid = (e.a + e.b) / 2;
        if (isExterior(rooms, room, side, mid - 2, mid + 2)) {
          addOpening(room, "entrance", side, mid - 1.75 - e.a, 3.5);
          return true;
        }
      }
    }
    return false;
  }
  // Add doors so every room can be reached from the main entrance without passing through a private room
  function connectUnreachable(rooms, { only = null } = {}) {
    let added = 0;
    for (let pass = 0; pass <= rooms.length; pass++) {
      const reach = reachability(rooms);
      if (!reach.entrances.length) break;
      const lost = rooms.filter((r) => !reach.reached.has(r.id) && (!only || only.includes(r.id)));
      if (!lost.length) break;
      let progress = false;
      for (const room of lost) {
        const rank = (o) => (C.categoryOf(o) === "circulation" ? 0 : C.categoryOf(o) === "living" ? 1 : isPrivate(o) ? 3 : 2);
        const ok = (o) => reach.open.has(o.id) || (isAttached(room) && reach.reached.has(o.id) && C.categoryOf(o) === "bedroom");
        const partners = rooms.filter((o) => o.id !== room.id && ok(o))
          .map((o) => ({ o, s: sharedSpan(room, o) })).filter((x) => x.s && x.s.len >= 3.5)
          .sort((p, q) => (isAttached(room) ? (C.categoryOf(q.o) === "bedroom") - (C.categoryOf(p.o) === "bedroom") : 0) || rank(p.o) - rank(q.o) || q.s.len - p.s.len);
        if (!partners.length) continue;
        doorBetween(room, partners[0].o, "door", 3);
        added++;
        progress = true;
        break; // re-walk the graph after each door
      }
      if (!progress) break;
    }
    return added;
  }
  // Give rooms without any door one, preferring a shared wall with a room you can already walk to
  function addMissingDoors(rooms) {
    let added = 0;
    rooms.forEach((room) => {
      if (doorsOf(rooms, room).length) return;
      const reach = reachability(rooms);
      const partners = rooms.filter((o) => o.id !== room.id).map((o) => ({ o, s: sharedSpan(room, o) })).filter((x) => x.s && x.s.len >= 3.5)
        .sort((p, q) => (reach.open.has(q.o.id) - reach.open.has(p.o.id)) || (isPrivate(p.o) - isPrivate(q.o)) || q.s.len - p.s.len);
      if (partners.length) { doorBetween(room, partners[0].o, "door", 3); added++; return; }
      if (placeOpening(rooms, room, "door")) added++;
    });
    return added;
  }

  /* ---------- the six design checks ----------
   * A  Room sizes on the grid (live cell & area readout)   B  No overlapping cells
   * C  Minimum area per room type                          D  Every room has a door
   * E  Inside the plot boundary                            F  Reachable from the main entrance
   */
  const CELL_AREA = FT * FT; // sq ft per grid cell
  const sqft = (r) => r.w * r.h * CELL_AREA;
  const fmtNames = (rooms) => {
    const names = rooms.map((r) => r.name);
    return names.length <= 2 ? names.join(" and ") : `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`;
  };
  const cellRange = (a, b) => (b - a === 1 ? `${a + 1}` : `${a + 1}–${b}`);
  // Doors, entrances, archways and garage doors on a room's boundary – its own, or a neighbour's on a shared wall
  function doorsOf(rooms, room) {
    const own = room.openings.filter((o) => PASSAGES.has(o.kind)).map((o) => ({ o, owner: room }));
    const theirs = passageLinks(rooms).filter((l) => l.b && l.b.id === room.id).map((l) => ({ o: l.o, owner: l.a }));
    return [...own, ...theirs];
  }
  function validate(project) {
    const rooms = project.rooms;
    const req = project.requirements;
    const cols = Math.floor(req.width / FT), rows = Math.floor(req.length / FT);
    const rules = [];
    const add = (id, name, bad, okText, badText, threshold, fix, action, offenders = [], items = []) =>
      rules.push({ id, name, status: bad ? "fail" : "pass", detail: bad ? badText : okText, threshold, fix: bad ? fix : "", action, offenders: offenders.map((r) => r.id), items });

    // A – every room is aligned to the half-foot grid; list cells and area for each
    const offGrid = rooms.filter((r) => ![r.x, r.y, r.w, r.h].every((v) => Number.isInteger(v * 4)) || r.w < 1 || r.h < 1);
    add("A", "Room sizes on the grid", offGrid.length,
      rooms.length ? `${rooms.length} room${rooms.length === 1 ? "" : "s"}, ${rooms.reduce((s, r) => s + r.w * r.h, 0)} cells, ${rooms.reduce((s, r) => s + sqft(r), 0).toLocaleString()} sq ft in total.` : "No rooms yet.",
      `${fmtNames(offGrid)} ${offGrid.length === 1 ? "isn’t" : "aren’t"} a whole number of grid cells.`,
    "Room positions and dimensions use multiples of 0.5 ft.", "Snap the rooms to the grid.", "snap", offGrid,
      rooms.map((r) => ({ room: r.id, text: `${r.name}: ${r.w} × ${r.h} cells = ${r.w * r.h} cells × ${CELL_AREA} = ${sqft(r)} sq ft (${r.w * FT}' × ${r.h * FT}')`, bad: offGrid.includes(r) })));

    // B – no grid cell belongs to two rooms
    const pairs = [];
    rooms.forEach((a, i) => rooms.slice(i + 1).forEach((b) => { if (overlaps(a, b)) pairs.push([a, b]); }));
    const overlapRooms = [...new Set(pairs.flat())];
    add("B", "No overlapping rooms", pairs.length, "No grid cell is used by two rooms.",
      `${pairs.length} pair${pairs.length === 1 ? "" : "s"} of rooms share cells.`, "Each cell may belong to one room only.", "Move the overlapping rooms apart.", "overlap", overlapRooms,
      pairs.map(([a, b]) => {
        const x0 = Math.max(a.x, b.x), x1 = Math.min(a.x + a.w, b.x + b.w), y0 = Math.max(a.y, b.y), y1 = Math.min(a.y + a.h, b.y + b.h);
        const n = (x1 - x0) * (y1 - y0);
        return { room: a.id, text: `${a.name} ↔ ${b.name}: ${n} cell${n === 1 ? "" : "s"} (${n * CELL_AREA} sq ft) at columns ${cellRange(x0, x1)}, rows ${cellRange(y0, y1)}`, bad: true };
      }));

    // C – size against the minimum for the room type: area = cells × cell area, width = shorter side
    //     (minimums live in ROOM_MINIMUMS in catalog.js; NBC 2016 values where the code sets them)
    const sized = rooms.filter((r) => C.subtypeOf(r).minArea > 0 || C.subtypeOf(r).minWidth > 0);
    const tooSmall = (r) => sqft(r) < C.subtypeOf(r).minArea;
    const tooNarrow = (r) => Math.min(r.w, r.h) * FT < C.subtypeOf(r).minWidth;
    const small = sized.filter((r) => tooSmall(r) || tooNarrow(r));
    add("C", "Minimum room size", small.length, sized.length ? "Every room meets the minimum area and width for its type." : "No rooms with a minimum yet.",
      `${fmtNames(small)} ${small.length === 1 ? "is" : "are"} below the minimum size for ${small.length === 1 ? "its" : "their"} type.`,
      "Minimums from ROOM_MINIMUMS in catalog.js – NBC 2016 values for habitable rooms, kitchens, bathrooms and WCs; app defaults for other spaces. Passing this check is not code approval of the plan.",
      "Enlarge or widen the small rooms.", "size", small,
      small.map((r) => {
        const sub = C.subtypeOf(r), parts = [];
        if (tooSmall(r)) parts.push(`${r.w * r.h} cells × ${CELL_AREA} = ${sqft(r)} sq ft, needs ${sub.minArea} sq ft (${Math.ceil(sub.minArea / CELL_AREA)} cells)`);
        if (tooNarrow(r)) parts.push(`only ${Math.min(r.w, r.h) * FT} ft wide, needs ${sub.minWidth} ft (${Math.ceil(sub.minWidth / FT)} cells)`);
        return { room: r.id, text: `${r.name}: ${parts.join("; ")} – minimum ${sub.minLabel}`, bad: true };
      }));

    // D – at least one door, entrance or archway on the room's boundary (windows don't count)
    const noDoor = rooms.filter((r) => !doorsOf(rooms, r).length);
    add("D", "Every room has a door", noDoor.length, "Every room has a door, entrance or open archway on its boundary.",
      `${fmtNames(noDoor)} ${noDoor.length === 1 ? "has" : "have"} no door.`, "Doors, the main entrance, open archways and garage doors count. Windows don’t.", "Add a door to each of them.", "doors", noDoor,
      noDoor.map((r) => { const w = r.openings.filter((o) => isWindow(o.kind)).length; return { room: r.id, text: `${r.name}: no door, entrance or archway on any wall${w ? ` (${w} window${w === 1 ? "" : "s"} – windows don’t count)` : ""}`, bad: true }; }));

    // E – no cell outside the plot
    const outside = rooms.filter((r) => r.x < 0 || r.y < 0 || r.x + r.w > cols || r.y + r.h > rows);
    add("E", "Inside the plot", outside.length, `All rooms fit inside the ${req.width} × ${req.length} ft plot (${cols} × ${rows} cells).`,
      `${fmtNames(outside)} ${outside.length === 1 ? "extends" : "extend"} past the plot edge.`, `Plot: ${req.width} × ${req.length} ft = ${cols} × ${rows} cells.`, "Move them back inside the plot.", "inside", outside,
      outside.map((r) => {
        const inside = Math.max(0, Math.min(r.x + r.w, cols) - Math.max(r.x, 0)) * Math.max(0, Math.min(r.y + r.h, rows) - Math.max(r.y, 0));
        const edges = [r.y < 0 && "north", r.x + r.w > cols && "east", r.y + r.h > rows && "south", r.x < 0 && "west"].filter(Boolean);
        const n = r.w * r.h - inside;
        return { room: r.id, text: `${r.name}: ${n} cell${n === 1 ? "" : "s"} past the ${edges.join(" and ")} edge`, bad: true };
      }));

    // F – walk from the main entrance through doors and archways
    const reach = reachability(rooms);
    const lost = rooms.length ? rooms.filter((r) => !reach.reached.has(r.id)) : [];
    const noEntry = rooms.length > 0 && !reach.entrances.length;
    add("F", "Reachable from the entrance", noEntry || lost.length,
      rooms.length ? `Every room can be reached from the main entrance (${reach.entrances[0]?.room.name || ""}) without walking through a bedroom or bathroom.` : "Nothing to check yet.",
      noEntry ? "There’s no main entrance on an outside wall, so no room can be reached." : `${fmtNames(lost)} can’t be reached from the main entrance.`,
      "Start at the main entrance; move through doors and archways; bedrooms and bathrooms are dead ends except for their en-suite or walk-in closet.",
      noEntry ? "Add a main entrance on an outside wall." : "Add doors from a hall or living space.", "reach", noEntry ? rooms : lost,
      noEntry ? [] : lost.map((r) => ({ room: r.id, text: reach.blockedBy.has(r.id) ? `${r.name}: only reachable by walking through ${reach.blockedBy.get(r.id).name} (a private room)` : `${r.name}: no door links it to the rest of the home`, bad: true })));
    return rules;
  }

  /* ---------- fixes ---------- */
  function findOpenSpot(rooms, w, h, area, ignoreId) {
    for (let y = area.y; y <= area.y + area.h - h; y++) {
      for (let x = area.x; x <= area.x + area.w - w; x++) {
        const c = { x, y, w, h };
        if (rooms.every((r) => r.id === ignoreId || !overlaps(c, r))) return { x, y };
      }
    }
    return null;
  }
  // Moves a room and the furniture inside it
  function moveRoom(project, room, x, y) {
    const dx = (x - room.x) * FT, dy = (y - room.y) * FT;
    if (!dx && !dy) return;
    (project.furniture || []).forEach((f) => { if (roomContaining([room], f)) { f.x += dx; f.y += dy; } });
    room.x = x;
    room.y = y;
  }
  function applyFix(action, project, helpers = {}) {
    const rooms = project.rooms;
    const cols = Math.floor(project.requirements.width / FT), rows = Math.floor(project.requirements.length / FT);
    const plot = { x: 0, y: 0, w: cols, h: rows };
    const build = buildableRect(project.plot, cols, rows);
    let note = "";
    const relocate = (room, area) => {
      const others = rooms.filter((r) => r.id !== room.id);
      const spot = findOpenSpot(others, room.w, room.h, area) || findOpenSpot(others, room.w, room.h, plot);
      if (spot) { moveRoom(project, room, spot.x, spot.y); return true; }
      return false;
    };
    switch (action) {
      case "snap":
        rooms.forEach((r) => { r.x = Math.round(r.x); r.y = Math.round(r.y); r.w = Math.max(1, Math.round(r.w)); r.h = Math.max(1, Math.round(r.h)); r.openings.forEach((o) => fitOpening(r, o)); });
        break;
      case "overlap":
        rooms.forEach((room, i) => {
          if (room.locked) return;
          if (rooms.slice(0, i).some((o) => overlaps(room, o)) || rooms.slice(i + 1).some((o) => o.locked && overlaps(room, o))) {
            const earlier = rooms.filter((o, j) => (j < i || o.locked) && o.id !== room.id);
            const spot = findOpenSpot(earlier, room.w, room.h, build) || findOpenSpot(earlier, room.w, room.h, plot);
            if (spot) moveRoom(project, room, spot.x, spot.y); else note = "Some rooms couldn’t find free space – try making them smaller.";
          }
        });
        break;
      case "inside":
        rooms.forEach((r) => {
          r.w = Math.min(r.w, cols); r.h = Math.min(r.h, rows);
          moveRoom(project, r, clamp(r.x, 0, cols - r.w), clamp(r.y, 0, rows - r.h));
          r.openings.forEach((o) => fitOpening(r, o));
        });
        break;
      case "size":
        rooms.forEach((r) => {
          const sub = C.subtypeOf(r);
          const minW = Math.ceil(sub.minWidth / FT);
          if (sqft(r) >= sub.minArea && Math.min(r.w, r.h) >= minW) return;
          const old = { x: r.x, y: r.y, w: r.w, h: r.h };
          let w = r.w, h = r.h;
          if (Math.min(w, h) < minW) { if (w <= h) w = minW; else h = minW; }
          while (w * h * CELL_AREA < sub.minArea) { if (w <= h) w++; else h++; }
          r.w = Math.min(w, cols); r.h = Math.min(h, rows);
          r.x = clamp(r.x, 0, cols - r.w); r.y = clamp(r.y, 0, rows - r.h);
          if (rooms.some((o) => o.id !== r.id && overlaps(r, o)) && !relocate(r, build)) { Object.assign(r, old); note = "Some rooms had no free space to grow."; }
          r.openings.forEach((o) => fitOpening(r, o));
        });
        break;
      case "doors":
        addMissingDoors(rooms);
        if (rooms.some((r) => !doorsOf(rooms, r).length)) note = "A room with no wall long enough for a door was left as it is.";
        break;
      case "reach":
        if (!mainEntrances(rooms).length) {
          rooms.forEach((r) => { r.openings = r.openings.filter((o) => o.kind !== "entrance"); });
          if (!ensureEntrance(rooms, project.plot)) { note = "No room has a free outside wall for an entrance."; break; }
        }
        connectUnreachable(rooms);
        if (reachability(rooms).reached.size < rooms.length) note = "Some rooms don’t share a wall with a hall or living space – move them next to one.";
        break;
      case "entrance":
        if (!ensureEntrance(rooms, project.plot)) note = "No room has a free outside wall for an entrance.";
        break;
      default:
    }
    return note;
  }

  /* ---------- wall editing ----------
   * Walls are the edges of the rectangular rooms, so wall edits are expressed as room edits:
   * move one room's wall, shift the wall two rooms share, split a room with a new wall,
   * or remove the wall between two rooms that line up exactly (they merge into one room).
   * Every function returns { ok, reason } and leaves the project untouched when it fails.
   */
  // Keep openings on the perpendicular walls in place when a room's x/y changes
  function keepOpeningsAt(room, dxCells, dyCells) {
    room.openings.forEach((o) => {
      if ((o.side === "top" || o.side === "bottom") && dxCells) o.offset -= dxCells * FT;
      if ((o.side === "left" || o.side === "right") && dyCells) o.offset -= dyCells * FT;
      fitOpening(room, o);
    });
  }
  function rectAfterWallMove(r, side, d) {
    const n = { x: r.x, y: r.y, w: r.w, h: r.h };
    if (side === "top") { n.y -= d; n.h += d; } else if (side === "bottom") n.h += d;
    else if (side === "left") { n.x -= d; n.w += d; } else n.w += d;
    return n;
  }
  const MIN_CELLS = 2; // rooms stay at least 4 ft in each direction
  function canHold(project, rect, ignoreIds) {
    const cols = Math.floor(project.requirements.width / FT), rows = Math.floor(project.requirements.length / FT);
    if (rect.w < MIN_CELLS || rect.h < MIN_CELLS) return "A room can’t be narrower than 4 ft.";
    if (rect.x < 0 || rect.y < 0 || rect.x + rect.w > cols || rect.y + rect.h > rows) return "That would push the room past the plot edge.";
    const hit = project.rooms.find((o) => !ignoreIds.includes(o.id) && overlaps(rect, o));
    return hit ? `That would run into the ${hit.name.toLowerCase()}.` : "";
  }
  function setRoomRect(room, rect) {
    const dx = rect.x - room.x, dy = rect.y - room.y;
    Object.assign(room, rect);
    keepOpeningsAt(room, dx, dy);
  }
  // Move one wall of a room out (+cells) or in (−cells); nothing else moves
  function moveWall(project, room, side, cells) {
    if (room.locked) return { ok: false, reason: "Unlock the room first." };
    const rect = rectAfterWallMove(room, side, cells);
    const why = canHold(project, rect, [room.id]);
    if (why) return { ok: false, reason: why };
    setRoomRect(room, rect);
    return { ok: true };
  }
  // The neighbour that shares this whole wall exactly (same start and end), if any
  function partnerAcross(rooms, room, side) {
    const e = edge(room, side);
    return rooms.find((o) => { if (o.id === room.id) return false; const oe = edge(o, OPPOSITE[side]); return oe.line === e.line && oe.a === e.a && oe.b === e.b; }) || null;
  }
  // Shift the wall between this room and its neighbour: one grows, the other shrinks by the same strip
  function shiftSharedWall(project, room, side, cells) {
    const other = partnerAcross(project.rooms, room, side);
    if (!other) return { ok: false, reason: "This wall isn’t shared with one room of the same length." };
    if (room.locked || other.locked) return { ok: false, reason: "Unlock both rooms first." };
    const a = rectAfterWallMove(room, side, cells), b = rectAfterWallMove(other, OPPOSITE[side], -cells);
    if (a.w < MIN_CELLS || a.h < MIN_CELLS || b.w < MIN_CELLS || b.h < MIN_CELLS) return { ok: false, reason: "A room can’t be narrower than 4 ft." };
    setRoomRect(room, a);
    setRoomRect(other, b);
    return { ok: true, other };
  }
  // Split a room with a new wall. orient "v" = north–south wall `at` cells from the west edge; "h" = east–west wall `at` cells from the north edge.
  function splitRoom(project, room, orient, at, newSubtype, newName) {
    if (room.locked) return { ok: false, reason: "Unlock the room first." };
    const len = orient === "v" ? room.w : room.h;
    if (at < MIN_CELLS || len - at < MIN_CELLS) return { ok: false, reason: "Both parts need to be at least 4 ft wide." };
    const sub = C.SUBTYPES[newSubtype] || C.subtypeOf(room);
    const b = orient === "v" ? makeRoom(sub.id, room.x + at, room.y, room.w - at, room.h, newName) : makeRoom(sub.id, room.x, room.y + at, room.w, room.h - at, newName);
    const P = at * FT;
    const keep = [];
    room.openings.forEach((o) => {
      const along = orient === "v" ? (o.side === "top" || o.side === "bottom") : (o.side === "left" || o.side === "right");
      const toB = along ? o.offset + o.width / 2 > P : o.side === (orient === "v" ? "right" : "bottom");
      if (!toB) { keep.push(o); return; }
      b.openings.push(along ? { ...o, offset: o.offset - P } : { ...o });
    });
    if (orient === "v") room.w = at; else room.h = at;
    room.openings = keep.map((o) => fitOpening(room, o));
    b.openings = b.openings.map((o) => fitOpening(b, o));
    project.rooms.splice(project.rooms.indexOf(room) + 1, 0, b);
    const door = doorBetween(room, b, "door", 3);
    return { ok: true, room: b, door };
  }
  // Remove the wall between two rooms that line up exactly. They merge into one room,
  // which keeps the name and type of the larger of the two.
  function removeWall(project, selected, wallSide) {
    const partner = partnerAcross(project.rooms, selected, wallSide);
    if (!partner) return { ok: false, reason: "Only a wall shared along its whole length with one other room can be removed – the merged room must stay a rectangle." };
    if (selected.locked || partner.locked) return { ok: false, reason: "Unlock both rooms first." };
    const keepSelected = selected.w * selected.h >= partner.w * partner.h;
    const room = keepSelected ? selected : partner, other = keepSelected ? partner : selected;
    const side = keepSelected ? wallSide : OPPOSITE[wallSide];
    const U = { x: Math.min(room.x, other.x), y: Math.min(room.y, other.y) };
    U.w = Math.max(room.x + room.w, other.x + other.w) - U.x;
    U.h = Math.max(room.y + room.h, other.y + other.h) - U.y;
    const absolute = (r, o) => { const s = openingSegment(r, o); return { ...o, abs: s.a }; };
    const ops = [
      ...room.openings.filter((o) => o.side !== side).map((o) => absolute(room, o)),
      ...other.openings.filter((o) => o.side !== OPPOSITE[side]).map((o) => absolute(other, o)),
    ];
    Object.assign(room, U);
    room.openings = ops.map(({ abs, ...o }) => fitOpening(room, { ...o, offset: abs - edge(room, o.side).a }));
    project.rooms = project.rooms.filter((r) => r.id !== other.id);
    return { ok: true, kept: room, removed: other };
  }

  /* ---------- repair: candidate fixes, each tested on a copy of the plan ----------
   * For every failing check the engine proposes a few concrete edits ("candidates"), applies each one to a
   * copy, re-runs all six checks and keeps only candidates that remove problems WITHOUT creating new ones.
   * repairOptions() feeds the error assistant (2–3 choices per check); repairPlan() is the "fix everything" loop.
   */
  const clonePlan = (p) => JSON.parse(JSON.stringify({ requirements: p.requirements, plot: p.plot, rooms: p.rooms, furniture: p.furniture || [] }));
  const roomIn = (p, id) => p.rooms.find((r) => r.id === id);
  const failWeight = (rules) => rules.filter((r) => r.status !== "pass").reduce((s, r) => s + Math.max(1, r.offenders.length), 0);
  const ftDir = { top: "north", bottom: "south", left: "west", right: "east" };
  // Problems a change introduced: checks that newly fail, or rooms newly listed in a failing check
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
  const meetsMin = (r) => sqft(r) >= C.subtypeOf(r).minArea && Math.min(r.w, r.h) * FT >= C.subtypeOf(r).minWidth;
  // Free spot of the given size, nearest to the room's current place; optionally touching a room you can walk to
  function nearestFreeSpot(p, room, w = room.w, h = room.h, needOpen = false) {
    const cols = Math.floor(p.requirements.width / FT), rows = Math.floor(p.requirements.length / FT);
    const others = p.rooms.filter((r) => r.id !== room.id);
    const open = needOpen ? others.filter((r) => reachability(others).open.has(r.id)) : [];
    let best = null;
    for (let y = 0; y <= rows - h; y++) {
      for (let x = 0; x <= cols - w; x++) {
        const c = { id: "_", x, y, w, h };
        if (others.some((r) => overlaps(c, r))) continue;
        const touches = !needOpen || open.some((r) => (sharedSpan(c, r)?.len || 0) >= 3.5);
        if (!touches) continue;
        const d = Math.abs(x - room.x) + Math.abs(y - room.y);
        if (!best || d < best.d) best = { x, y, d };
      }
    }
    return best;
  }
  function relocate(p, room, spot, w = room.w, h = room.h) {
    const R = roomIn(p, room.id);
    moveRoom(p, R, spot.x, spot.y);
    if (w !== R.w || h !== R.h) { R.w = w; R.h = h; R.openings.forEach((o) => fitOpening(R, o)); }
    // drop doors and archways that no longer lead anywhere, then reconnect
    R.openings = R.openings.filter((o) => !PASSAGES.has(o.kind) || o.kind === "garage-door" || passageLinks(p.rooms).some((l) => l.o === o));
    connectUnreachable(p.rooms, { only: [R.id] });
    if (!doorsOf(p.rooms, R).length) addMissingDoors(p.rooms);
    return true;
  }
  const openNeighbours = (p, room) => {
    const reach = reachability(p.rooms);
    return p.rooms.filter((o) => o.id !== room.id).map((o) => ({ o, s: sharedSpan(room, o) })).filter((x) => x.s && x.s.len >= 3.5)
      .sort((a, b) => (reach.open.has(b.o.id) - reach.open.has(a.o.id)) || (isPrivate(a.o) - isPrivate(b.o)) || b.s.len - a.s.len);
  };
  // All candidate edits for one failing check. meaning: true = changes what the user asked for (assistant only, never automatic)
  function repairCandidates(project, rule) {
    const p = project, out = [];
    const add = (key, label, cost, apply, meaning = false) => out.push({ key, rule: rule.id, label, cost, apply, meaning });
    const offenders = rule.offenders.map((id) => roomIn(p, id)).filter(Boolean);
    const cols = Math.floor(p.requirements.width / FT), rows = Math.floor(p.requirements.length / FT);
    switch (rule.id) {
      case "A":
        add("snap", "Snap every room to whole grid cells", 1, (q) => { applyFix("snap", q); });
        break;
      case "B": {
        const pairs = [];
        p.rooms.forEach((a, i) => p.rooms.slice(i + 1).forEach((b) => { if (overlaps(a, b)) pairs.push([a, b]); }));
        pairs.slice(0, 4).forEach(([a, b]) => [[a, b], [b, a]].forEach(([r, other]) => {
          if (r.locked) return;
          const spot = nearestFreeSpot(p, r);
          if (spot) add(`move:${r.id}`, `Move the ${r.name.toLowerCase()} to the nearest free space (${spot.d * FT} ft away)`, spot.d + 2, (q) => relocate(q, r, spot));
          // trim the overlapping strip off one side
          const x0 = Math.max(r.x, other.x), x1 = Math.min(r.x + r.w, other.x + other.w), y0 = Math.max(r.y, other.y), y1 = Math.min(r.y + r.h, other.y + other.h);
          const trims = [
            x0 === r.x && x1 < r.x + r.w && { x: x1, y: r.y, w: r.x + r.w - x1, h: r.h }, x1 === r.x + r.w && x0 > r.x && { x: r.x, y: r.y, w: x0 - r.x, h: r.h },
            y0 === r.y && y1 < r.y + r.h && { x: r.x, y: y1, w: r.w, h: r.y + r.h - y1 }, y1 === r.y + r.h && y0 > r.y && { x: r.x, y: r.y, w: r.w, h: y0 - r.y },
          ].filter((t) => t && t.w >= MIN_CELLS && t.h >= MIN_CELLS).sort((m, n) => n.w * n.h - m.w * m.h);
          if (trims[0]) { const t = trims[0]; add(`trim:${r.id}:${other.id}`, `Trim the ${r.name.toLowerCase()} to ${t.w * FT}' × ${t.h * FT}' so it clears the ${other.name.toLowerCase()}`, (r.w * r.h - t.w * t.h) / 2 + 1, (q) => { setRoomRect(roomIn(q, r.id), t); }); }
        }));
        break;
      }
      case "C":
        offenders.forEach((r) => {
          if (r.locked) return;
          // grow outwards on one or two sides
          let best = null;
          const tryRect = (rect, moves) => {
            const t = { ...r, ...rect };
            if (!meetsMin(t) || canHold(p, rect, [r.id])) return;
            const added = rect.w * rect.h - r.w * r.h;
            if (!best || added < best.added) best = { rect, moves, added };
          };
          SIDES.forEach((s1) => { for (let k = 1; k <= 6; k++) {
            const r1 = rectAfterWallMove(r, s1, k); tryRect(r1, [[s1, k]]);
            ["top", "bottom"].includes(s1) || ["top", "bottom"].forEach((s2) => { for (let j = 1; j <= 4; j++) tryRect(rectAfterWallMove(r1, s2, j), [[s1, k], [s2, j]]); });
          } });
          if (best) add(`grow:${r.id}`, `Grow the ${r.name.toLowerCase()} ${best.moves.map(([sd, k]) => `${k * FT} ft ${ftDir[sd]}`).join(" and ")} to ${best.rect.w * FT}' × ${best.rect.h * FT}'`, best.added, (q) => { setRoomRect(roomIn(q, r.id), best.rect); });
          // shift a wall it shares exactly with a neighbour that can spare the space
          SIDES.forEach((sd) => {
            const n = partnerAcross(p.rooms, r, sd);
            if (!n || n.locked) return;
            for (let k = 1; k <= 4; k++) {
              const a = rectAfterWallMove(r, sd, k), b = rectAfterWallMove(n, OPPOSITE[sd], -k);
              if (b.w < MIN_CELLS || b.h < MIN_CELLS) break;
              if (meetsMin({ ...r, ...a })) {
                if (meetsMin({ ...n, ...b })) add(`shift:${r.id}:${sd}`, `Move the wall between the ${r.name.toLowerCase()} and the ${n.name.toLowerCase()} ${k * FT} ft ${ftDir[sd]} (the ${n.name.toLowerCase()} becomes ${b.w * FT}' × ${b.h * FT}')`, k * 2 + 1, (q) => shiftSharedWall(q, roomIn(q, r.id), sd, k).ok !== false);
                break;
              }
            }
          });
          // move to a bigger free spot
          const sub = C.subtypeOf(r), minW = Math.ceil(sub.minWidth / FT);
          let w = Math.max(r.w, r.w <= r.h ? minW : r.w), h = Math.max(r.h, r.h < r.w ? minW : r.h);
          while (w * h * CELL_AREA < sub.minArea) { if (w <= h) w++; else h++; }
          const spot = nearestFreeSpot(p, r, w, h, true);
          if (spot) add(`relocate:${r.id}`, `Move the ${r.name.toLowerCase()} to free space next to a hall or living space and make it ${w * FT}' × ${h * FT}'`, spot.d + 10, (q) => relocate(q, r, spot, w, h));
          add(`remove:${r.id}`, `Remove the ${r.name.toLowerCase()} (changes your room list)`, 50, (q) => { q.rooms = q.rooms.filter((x) => x.id !== r.id); }, true);
        });
        break;
      case "D":
        offenders.forEach((r) => {
          openNeighbours(p, r).slice(0, 3).forEach(({ o }) => add(`door:${r.id}:${o.id}`, `Add a door between the ${r.name.toLowerCase()} and the ${o.name.toLowerCase()}`, 1, (q) => Boolean(doorBetween(roomIn(q, r.id), roomIn(q, o.id), "door", 3))));
          add(`outdoor:${r.id}`, `Add an outside door to the ${r.name.toLowerCase()}`, 3, (q) => Boolean(placeOpening(q.rooms, roomIn(q, r.id), "door")));
        });
        break;
      case "E":
        offenders.forEach((r) => {
          if (r.locked) return;
          const w = Math.min(r.w, cols), h = Math.min(r.h, rows);
          const x = clamp(r.x, 0, cols - w), y = clamp(r.y, 0, rows - h);
          const inside = { x, y, w, h };
          if (!canHold(p, inside, [r.id])) add(`inside:${r.id}`, `Move the ${r.name.toLowerCase()} back inside the plot`, Math.abs(x - r.x) + Math.abs(y - r.y), (q) => { setRoomRect(roomIn(q, r.id), inside); });
          else { const spot = nearestFreeSpot(p, r, w, h); if (spot) add(`inside:${r.id}`, `Move the ${r.name.toLowerCase()} to free space inside the plot`, spot.d + 2, (q) => relocate(q, r, spot, w, h)); }
          const cut = { x: Math.max(r.x, 0), y: Math.max(r.y, 0) };
          cut.w = Math.min(r.x + r.w, cols) - cut.x; cut.h = Math.min(r.y + r.h, rows) - cut.y;
          if (cut.w >= MIN_CELLS && cut.h >= MIN_CELLS) add(`cut:${r.id}`, `Trim the ${r.name.toLowerCase()} to the part inside the plot (${cut.w * FT}' × ${cut.h * FT}')`, (r.w * r.h - cut.w * cut.h) / 2 + 1, (q) => { setRoomRect(roomIn(q, r.id), cut); });
        });
        break;
      case "F": {
        if (!mainEntrances(p.rooms).length) {
          const order = ["foyer", "living", "circulation", "dining", "kitchen"];
          p.rooms.filter((r) => !isOutdoor(r) && !isPrivate(r)).sort((a, b) => ((order.indexOf(a.subtype) + 1 || order.indexOf(C.categoryOf(a)) + 1 || 9) - (order.indexOf(b.subtype) + 1 || order.indexOf(C.categoryOf(b)) + 1 || 9)))
            .slice(0, 3).forEach((r) => add(`entrance:${r.id}`, `Put the main entrance on an outside wall of the ${r.name.toLowerCase()}`, 1, (q) => {
              q.rooms.forEach((x) => { x.openings = x.openings.filter((o) => o.kind !== "entrance"); });
              return Boolean(placeOpening(q.rooms, roomIn(q, r.id), "entrance"));
            }));
          break;
        }
        offenders.forEach((r) => {
          const reach = reachability(p.rooms);
          openNeighbours(p, r).filter(({ o }) => reach.open.has(o.id) || (isAttached(r) && C.categoryOf(o) === "bedroom")).slice(0, 2)
            .forEach(({ o }) => add(`door:${r.id}:${o.id}`, `Add a door between the ${r.name.toLowerCase()} and the ${o.name.toLowerCase()}`, 1, (q) => Boolean(doorBetween(roomIn(q, r.id), roomIn(q, o.id), "door", 3))));
          if (!r.locked) { const spot = nearestFreeSpot(p, r, r.w, r.h, true); if (spot) add(`near:${r.id}`, `Move the ${r.name.toLowerCase()} next to a hall or living space (${spot.d * FT} ft) and add a door`, spot.d + 4, (q) => relocate(q, r, spot)); }
        });
        break;
      }
      default:
    }
    return out;
  }
  function evaluateCandidate(project, cand, beforeRules) {
    const copy = clonePlan(project);
    let ok;
    try { ok = cand.apply(copy) !== false; } catch { ok = false; }
    if (!ok) return null;
    const after = validate(copy);
    const fresh = newProblems(beforeRules, after);
    const fixes = beforeRules.filter((r) => r.status !== "pass" && after.find((a) => a.id === r.id).status === "pass").map((r) => r.id);
    return { ...cand, after, fresh, safe: !fresh.length, fixes, gain: failWeight(beforeRules) - failWeight(after), passes: after.filter((r) => r.status === "pass").length, result: copy };
  }
  // Ranked fix options for one failing check: safe ones that help first, then smaller edits
  function repairOptions(project, ruleId, { limit = 3 } = {}) {
    const before = validate(project);
    const rule = before.find((r) => r.id === ruleId);
    if (!rule || rule.status === "pass") return [];
    const seen = new Set();
    return repairCandidates(project, rule).filter((c) => !seen.has(c.key) && seen.add(c.key)).map((c) => evaluateCandidate(project, c, before)).filter((e) => e && e.gain > 0)
      .sort((a, b) => (b.safe - a.safe) || (a.meaning - b.meaning) || (b.fixes.includes(ruleId) - a.fixes.includes(ruleId)) || (b.gain - a.gain) || (a.cost - b.cost)).slice(0, limit);
  }
  // Rooms behind several failing checks at once
  function rootCauses(rules) {
    const count = new Map();
    rules.filter((r) => r.status !== "pass").forEach((r) => new Set(r.offenders).forEach((id) => count.set(id, [...(count.get(id) || []), r.id])));
    return [...count].filter(([, ids]) => ids.length >= 2).map(([room, ids]) => ({ room, rules: ids }));
  }
  const ADVICE = {
    A: () => "Snap the room edges to the half-foot grid.",
    B: (n) => `${n}: there's no free space to separate the overlapping rooms – make one smaller, remove a room, or enlarge the plot.`,
    C: (n) => `${n} can't reach its minimum size without hitting other rooms – enlarge the plot, shrink or remove a neighbour, or remove the room.`,
    D: (n) => `${n} has no wall long enough for a door – move it next to another room.`,
    E: (n) => `${n} is too big for its place in the plot – make it smaller or enlarge the plot.`,
    F: (n) => `${n} doesn't share a wall with a hall or living space – move it next to one, or add a hallway.`,
  };
  // Plain-language advice for a check the engine can't fix on its own
  function adviceFor(project, ruleId) {
    const rule = validate(project).find((r) => r.id === ruleId);
    if (!rule || rule.status === "pass") return "";
    return ADVICE[ruleId](fmtNames(rule.offenders.map((id) => roomIn(project, id)).filter(Boolean)) || "The plan");
  }
  // The "fix everything" loop: apply the best safe candidate until nothing improves
  function repairPlan(project, { maxSteps = 30 } = {}) {
    const steps = [];
    for (let i = 0; i < maxSteps; i++) {
      const before = validate(project);
      if (before.every((r) => r.status === "pass")) break;
      const best = before.filter((r) => r.status !== "pass").flatMap((r) => repairCandidates(project, r)).filter((c) => !c.meaning)
        .map((c) => evaluateCandidate(project, c, before)).filter((e) => e && e.safe && e.gain > 0)
        .sort((a, b) => b.gain - a.gain || a.cost - b.cost)[0];
      if (!best) break;
      best.apply(project);
      steps.push(best.label);
    }
    const remaining = validate(project).filter((r) => r.status !== "pass");
    const advice = remaining.map((r) => ADVICE[r.id](fmtNames(r.offenders.map((id) => roomIn(project, id)).filter(Boolean)) || "The plan"));
    return { steps, remaining, advice };
  }

  /* ---------- areas ---------- */
  function areas(project) {
    const rooms = project.rooms;
    const plotArea = project.requirements.width * project.requirements.length;
    const sq = (r) => r.w * r.h * FT * FT;
    const indoor = rooms.filter((r) => !isOutdoor(r) && C.categoryOf(r) !== "garage");
    const builtUp = rooms.filter((r) => !isOutdoor(r)).reduce((s, r) => s + sq(r), 0);
    return {
      plotArea,
      builtUp,
      living: indoor.reduce((s, r) => s + sq(r), 0),
      garage: rooms.filter((r) => C.categoryOf(r) === "garage").reduce((s, r) => s + sq(r), 0),
      outdoor: rooms.filter(isOutdoor).reduce((s, r) => s + sq(r), 0),
      coverage: plotArea ? (builtUp / plotArea) * 100 : 0,
    };
  }

  window.BPCore = { isWindow,
    FT, CELL_AREA, MIN_PASSAGE_FT, SIDES, OPPOSITE, PASSAGES, COMPASS_TO_SIDE, newId, overlaps, overlapArea, ftRect, isOutdoor, wallLength, round1,
    plotDefaults, setbackCells, buildableRect, normalizeRoom, makeRoom, fitOpening, addOpening, edge, openingSegment,
    roomsAcross, isExterior, sharedSpan, connections, reachableFromOutside, reachability, passageLinks, mainEntrances, doorsOf,
    isPrivate, isAttached, wallSegments, openingPlacement, validSegments, snapOpening, placeOpening, doorBetween, addMissingDoors,
    moveWall, shiftSharedWall, splitRoom, removeWall, partnerAcross, newProblems, repairCandidates, repairOptions, repairPlan, rootCauses, clonePlan, adviceFor, roomContaining, makeFurniture, rotateSideCW,
    furnishRoom, addMissingWindows, ensureEntrance, connectUnreachable, validate, applyFix, findOpenSpot, moveRoom,
    areas,
  };
})();
