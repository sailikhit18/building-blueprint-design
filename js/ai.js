/* Blueprint Designer – AI architect.
 * Works fully in the browser with a built-in planning engine.
 * If BP_CONFIG.aiEndpoint is set (see js/config.js and api/ai.js), a real language model is used
 * to understand free text; the layout itself is always placed and checked by the engine below,
 * so the result never has overlapping rooms or invented geometry.
 */
(() => {
  "use strict";
  const C = window.BPCatalog;
  const K = window.BPCore;
  const FT = K.FT;
  const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
  const WORDS = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, a: 1, an: 1, single: 1, double: 2 };
  const num = (s) => (s == null ? NaN : WORDS[s] ?? Number(s));

  /* ===================== 1. understand the brief ===================== */
  /* ---------- wishes: "office next to the entrance", "bedrooms away from the kitchen" ---------- */
  const ROOM_WORDS = [
    ["entrance", /^(?:main )?(?:entrance|entry|front door)$/], ["foyer", /^(?:foyer|entry hall)$/],
    ["master-bedroom", /^(?:master|main|primary) (?:bed)?room$|^master suite$/], ["guest-bedroom", /^guest (?:bed)?room$/], ["kids-bedroom", /^kids?'?s? (?:bed)?room$/],
    ["bedroom", /^bed ?rooms?$/], ["ensuite", /^en[- ]?suite$/], ["bathroom", /^bath(?:room)?s?$|^toilets?$/],
    ["kitchen", /^kitchen$/], ["dining", /^dining(?: room| area)?$/], ["living", /^(?:living(?: room| area)?|lounge|great room|family room)$/],
    ["home-office", /^(?:home )?office$/], ["study", /^study$/], ["library", /^library$/], ["laundry", /^laundry$/], ["pantry", /^pantry$/],
    ["garage", /^garage$/], ["home-gym", /^gym$/], ["media-room", /^media room$/], ["playroom", /^play ?room$/],
    ["outdoor", /^(?:patio|deck|garden|yard|outdoors?)$/], ["circulation", /^hall(?:way)?$/],
  ];
  const ROOM_PHRASE = "(?:main |master |primary |guest |kids?'?s? |home |front |living |dining |great |family |media |entry |walk-in |en-?)?(?:bed ?rooms?|rooms?|suite|entrance|entry|door|foyer|hall|hallway|en-?suite|bath(?:room)?s?|toilets?|kitchen|dining(?: room| area)?|living(?: room| area)?|lounge|office|study|library|laundry|pantry|garage|gym|playroom|patio|deck|garden|yard|outdoors?)";
  const wishKey = (phrase) => { const p = phrase.trim().replace(/^the\s+/, ""); return (ROOM_WORDS.find(([, re]) => re.test(p)) || [])[0] || null; };
  function parseWishes(t) {
    const out = [];
    const re = new RegExp(`\\b(${ROOM_PHRASE})\\s+(?:should be\\s+|is\\s+|to be\\s+|that is\\s+|placed\\s+)?(next to|beside|adjacent to|connected to|open to|off|near|close to|by|away from|far from|not next to|separate from|apart from)\\s+(?:the\\s+|a\\s+)?(${ROOM_PHRASE})`, "g");
    let m;
    while ((m = re.exec(t))) {
      const a = wishKey(m[1]), b = wishKey(m[3]);
      if (!a || !b || a === b) continue;
      const want = /away|far|not next|separate|apart/.test(m[2]) ? "far-from" : /near|close|by/.test(m[2]) ? "near" : "next-to";
      if (!out.some((w) => w.a === a && w.b === b)) out.push({ a, b, want, source: "you" });
    }
    if (/\bquiet bed ?rooms?\b|\bbed ?rooms? (?:should be |that are )?quiet\b/.test(t)) {
      [["bedroom", "living"], ["bedroom", "kitchen"]].forEach(([a, b]) => { if (!out.some((w) => w.a === a && w.b === b)) out.push({ a, b, want: "far-from", source: "you" }); });
    }
    return out;
  }

  function parseBrief(text, defaults = {}) {
    const t = ` ${String(text || "").toLowerCase().replace(/[“”]/g, '"')} `;
    const b = {
      width: defaults.width || 40, length: defaults.length || 60,
      bedrooms: 2, bathrooms: 2, halfBath: false, garage: 0, carport: false,
      features: new Set(), openPlan: false, style: "standard",
      setbacks: { ...K.plotDefaults({ setbacks: defaults.setbacks }).setbacks },
      understood: [],
    };
    const dims = t.match(/(\d{2,3})\s*(?:ft|feet|foot|')?\s*(?:x|×|by|\*)\s*(\d{2,3})\s*(?:ft|feet|foot|')?/);
    if (dims) { b.width = clamp(+dims[1], 15, 200); b.length = clamp(+dims[2], 15, 200); b.understood.push(`${b.width} × ${b.length} ft plot`); }
    if (/\bstudio\b/.test(t)) { b.bedrooms = 0; b.bathrooms = 1; b.understood.push("studio"); }
    const bed = t.match(/\b(\d|one|two|three|four|five|six)\s*(?:-|\s)?(?:bed(?:room)?s?|br|bhk)\b/);
    if (bed) { b.bedrooms = clamp(num(bed[1]), 0, 6); b.understood.push(`${b.bedrooms} bedroom${b.bedrooms === 1 ? "" : "s"}`); }
    const bath = t.match(/\b(\d(?:\.5)?|one|two|three|four)\s*(?:-|\s)?(?:bath(?:room)?s?|ba)\b/);
    if (bath) {
      const n = parseFloat(num(bath[1]));
      b.bathrooms = clamp(Math.floor(n), 1, 5);
      if (n % 1) b.halfBath = true;
      b.understood.push(`${n} bathroom${n === 1 ? "" : "s"}`);
    } else if (bed) b.bathrooms = clamp(Math.ceil(b.bedrooms / 2) + (b.bedrooms >= 3 ? 0 : 0), 1, 4);
    if (/\b(half[- ]bath|powder room|guest (?:wc|toilet)|half bathroom)\b/.test(t)) { b.halfBath = true; b.understood.push("half bath"); }
    if (/\b(double|two[- ]car|2[- ]car)\s+garage\b/.test(t)) { b.garage = 2; b.understood.push("double garage"); }
    else if (/\bgarage\b/.test(t)) { b.garage = 1; b.understood.push("garage"); }
    else if (/\b(carport|car park|parking)\b/.test(t)) { b.carport = true; b.understood.push("carport"); }
    const feats = [
      ["office", /\b(home office|office|work from home|wfh)\b/], ["study", /\bstudy\b/], ["library", /\blibrary\b/],
      ["laundry", /\b(laundry|utility room)\b/], ["pantry", /\bpantry\b/], ["mudroom", /\bmud ?room\b/], ["storage", /\b(storage|store room)\b/],
      ["gym", /\b(gym|workout)\b/], ["media", /\b(media room|home theat(?:er|re)|cinema)\b/], ["playroom", /\bplay ?room\b/],
      ["nursery", /\b(nursery|baby)\b/], ["kids", /\bkids?'?s?\b|\bchildren'?s?\b/], ["guest", /\bguest (?:bed)?room\b|\bguest suite\b/],
      ["walkin", /\b(walk[- ]in|walk in closet|dressing room)\b/], ["ensuite", /\b(en[- ]?suite|master bath|primary suite|master suite)\b/],
      ["patio", /\bpatio\b/], ["deck", /\bdeck\b/], ["porch", /\b(porch|veranda|verandah)\b/], ["garden", /\b(garden|yard|backyard|lawn)\b/],
      ["balcony", /\bbalcony\b/], ["island", /\bisland\b/], ["foyer", /\b(foyer|entry hall|entrance hall)\b/], ["dining", /\b(dining room|formal dining)\b/],
      ["family", /\bfamily room\b/], ["nook", /\b(breakfast nook|nook)\b/],
    ];
    feats.forEach(([key, re]) => { if (re.test(t)) { b.features.add(key); b.understood.push({ walkin: "walk-in closet", ensuite: "en-suite", kids: "kids’ room", media: "media room", nook: "breakfast nook" }[key] || key); } });
    if (/\b(open[- ]?plan|open[- ]?concept|open kitchen)\b/.test(t)) { b.openPlan = true; b.understood.push("open plan"); }
    if (/\b(compact|small|tiny|budget)\b/.test(t)) { b.style = "compact"; b.understood.push("compact"); }
    if (/\b(spacious|large|luxury|luxurious|big)\b/.test(t)) { b.style = "spacious"; b.understood.push("spacious"); }
    const sb = t.match(/\bsetbacks? (?:of )?(\d{1,2})\s*(?:ft|feet|')?/);
    if (sb) { const v = +sb[1]; b.setbacks = { north: v, south: v, east: v, west: v }; b.understood.push(`${v} ft setbacks`); }
    ["north", "south", "east", "west"].forEach((k) => {
      const m = t.match(new RegExp(`\\b${k}(?:ern)?\\s+setback\\s*(?:of)?\\s*(\\d{1,2})`));
      if (m) { b.setbacks[k] = +m[1]; b.understood.push(`${k} setback ${m[1]} ft`); }
    });
    if (b.bedrooms >= 2 && b.bathrooms >= 2) b.features.add("ensuite");
    b.adjacency = parseWishes(t);
    const NEEDS = { "home-office": "office", study: "study", library: "library", laundry: "laundry", pantry: "pantry", "home-gym": "gym", "media-room": "media", playroom: "playroom", foyer: "foyer", "guest-bedroom": "guest", "kids-bedroom": "kids", ensuite: "ensuite", dining: "dining" };
    b.adjacency.forEach((w) => [w.a, w.b].forEach((k) => { if (NEEDS[k]) b.features.add(NEEDS[k]); if (k === "garage" && !b.garage) b.garage = 1; }));
    b.adjacency.forEach((w) => b.understood.push(wishLabel(w).toLowerCase()));
    return b;
  }

  /* ===================== 2. decide the rooms ===================== */
  // Lower priority rooms are dropped first if the plot is too small
  const PRIORITY = { "master-bedroom": 10, "living-room": 10, "great-room": 10, kitchen: 10, "island-kitchen": 10, "galley-kitchen": 10, "full-bath": 9, foyer: 4, bedroom: 9, "kids-bedroom": 8, "guest-bedroom": 7, nursery: 7, ensuite: 8,
    "dining-room": 6, "half-bath": 5, "single-garage": 6, "double-garage": 6, carport: 5, "home-office": 6, study: 5, laundry: 5, "walk-in-closet": 4, pantry: 3, mudroom: 2, storage: 2, library: 2, "home-gym": 3, "media-room": 3, playroom: 3, "family-room": 4, "breakfast-nook": 3 };

  const prio = (it) => (it.essential ? 10 : PRIORITY[it.sub] ?? 5);

  function program(brief, variant) {
    const f = brief.features;
    const back = [], front = [], outdoorBack = [];
    const bedrooms = [];
    if (brief.bedrooms >= 1) bedrooms.push({ sub: "master-bedroom", name: brief.bedrooms === 1 ? "Bedroom" : "Master bedroom" });
    const extra = [];
    if (f.has("guest")) extra.push("guest-bedroom");
    if (f.has("kids")) extra.push("kids-bedroom");
    if (f.has("nursery")) extra.push("nursery");
    for (let i = 1; i < brief.bedrooms; i++) bedrooms.push({ sub: extra[i - 1] || "bedroom", name: extra[i - 1] ? C.SUBTYPES[extra[i - 1]].label : `Bedroom ${i + 1}` });
    let fullBaths = brief.bathrooms;
    const ensuite = f.has("ensuite") && brief.bedrooms >= 1 && fullBaths >= 2;
    if (ensuite) fullBaths--;
    const master = bedrooms.shift();
    const masterGroup = master ? [master, ...(ensuite ? [{ sub: "ensuite", name: "En-suite", attach: "master" }] : []), ...(f.has("walkin") ? [{ sub: "walk-in-closet", name: "Walk-in closet", attach: "master" }] : [])] : [];
    const baths = Array.from({ length: fullBaths }, (_, i) => ({ sub: "full-bath", name: i === 0 ? "Bathroom" : `Bathroom ${i + 1}`, essential: i === 0 }));
    const others = [];
    bedrooms.forEach((bd, i) => { others.push(bd); if (i === 0 && baths.length) others.push(baths.shift()); });
    if (!master && baths.length) others.push(baths.shift());
    others.push(...baths);
    const work = [];
    if (f.has("office")) work.push({ sub: "home-office", name: "Home office" });
    if (f.has("study")) work.push({ sub: "study", name: "Study" });
    if (f.has("laundry")) work.push({ sub: "laundry", name: "Laundry" });

    if (variant === "split") back.push(...masterGroup.slice().reverse().reverse(), ...work, ...others.reverse());
    else back.push(...masterGroup, ...others, ...work);
    if (variant === "split" && masterGroup.length) { // master at one end, others at the other end
      back.length = 0;
      back.push(...masterGroup, ...work, ...others);
      back.reverse();
      const m = back.splice(back.findIndex((r) => r.sub === "master-bedroom"), 1)[0];
      back.splice(back.length, 0, m);
    }

    const open = brief.openPlan || variant === "open";
    if (f.has("foyer") || (variant === "classic" && brief.style !== "compact" && brief.bedrooms > 0)) front.push({ sub: "foyer", name: "Entry foyer", entrance: true });
    if (open || brief.bedrooms === 0) front.push({ sub: brief.bedrooms === 0 ? "living-room" : "great-room", name: brief.bedrooms === 0 ? "Studio living" : "Great room", entrance: !front.length });
    else if (brief.bedrooms > 0) {
      front.push({ sub: "living-room", name: "Living room", entrance: !front.length });
      if (f.has("dining") || brief.style !== "compact") front.push({ sub: "dining-room", name: "Dining room", open: true });
    }
    if (f.has("family")) front.push({ sub: "family-room", name: "Family room" });
    front.push({ sub: f.has("island") || (open && brief.style !== "compact") ? "island-kitchen" : "kitchen", name: "Kitchen", open });
    if (f.has("nook")) front.push({ sub: "breakfast-nook", name: "Breakfast nook", open: true });
    if (f.has("pantry")) front.push({ sub: "pantry", name: "Pantry" });
    if (brief.halfBath) front.push({ sub: "half-bath", name: "Powder room" });
    ["gym", "media", "playroom", "library", "storage", "mudroom"].forEach((k) => {
      if (f.has(k)) front.push({ sub: { gym: "home-gym", media: "media-room", playroom: "playroom", library: "library", storage: "storage", mudroom: "mudroom" }[k], name: { gym: "Home gym", media: "Media room", playroom: "Playroom", library: "Library", storage: "Storage", mudroom: "Mudroom" }[k] });
    });
    const garage = brief.garage === 2 ? { sub: "double-garage", name: "Garage" } : brief.garage === 1 ? { sub: "single-garage", name: "Garage" } : brief.carport ? { sub: "carport", name: "Carport" } : null;
    if (garage) { if (variant === "split") front.unshift(garage); else front.push(garage); }
    ["patio", "deck", "garden", "balcony"].forEach((k) => { if (f.has(k)) outdoorBack.push({ sub: k === "balcony" ? "patio" : k, name: k === "balcony" ? "Patio" : C.SUBTYPES[k].label }); });
    if (!outdoorBack.length && brief.style !== "compact") outdoorBack.push({ sub: "patio", name: "Patio" });
    return { back, front, outdoorBack, porch: f.has("porch") };
  }

  /* ===================== 3. place the rooms ===================== */
  const scale = (style) => (style === "compact" ? 0.85 : style === "spacious" ? 1.2 : 1);

  // Give each room a width in a row of the given depth; drops low-priority rooms if needed
  function fitRow(items, rowWidth, depth, style, dropped) {
    const list = items.map((it) => {
      const sub = C.SUBTYPES[it.sub];
      const area = sub.size[0] * sub.size[1] * scale(style);
      const desired = Math.max(2, area / depth);
      const min = Math.max(2, Math.ceil(sub.minWidth / FT), Math.ceil(sub.minArea / (depth * FT * FT)));
      return { ...it, desired: Math.max(desired, min), min, max: Math.max(min, desired * 1.8) };
    });
    while (list.reduce((s, r) => s + r.min, 0) > rowWidth) {
      let worst = -1;
      list.forEach((r, i) => { if (prio(r) < 10 && (worst < 0 || prio(r) < prio(list[worst]))) worst = i; });
      if (worst < 0) { // only essentials left: squeeze them to fit
        const total = list.reduce((s, r) => s + r.min, 0);
        list.forEach((r) => { r.min = Math.max(2, Math.floor((r.min * rowWidth) / total)); r.desired = r.min; r.max = r.min; });
        break;
      }
      dropped.push(list.splice(worst, 1)[0].name);
    }
    if (!list.length) return [];
    const sumD = list.reduce((s, r) => s + r.desired, 0), sumM = list.reduce((s, r) => s + r.min, 0);
    let widths;
    if (sumD > rowWidth) {
      const k = (rowWidth - sumM) / Math.max(1e-6, sumD - sumM);
      widths = list.map((r) => r.min + (r.desired - r.min) * k);
    } else {
      widths = list.map((r) => r.desired);
      let spare = rowWidth - sumD;
      const flex = list.map((r, i) => ({ i, w: ["living", "bedroom", "dining"].includes(C.SUBTYPES[r.sub].category) ? 2 : C.SUBTYPES[r.sub].category === "kitchen" ? 1 : 0.4 }));
      for (let pass = 0; pass < 4 && spare > 0.01; pass++) {
        const total = flex.reduce((s, x) => s + (widths[x.i] < list[x.i].max ? x.w : 0), 0);
        if (!total) break;
        let used = 0;
        flex.forEach((x) => {
          if (widths[x.i] >= list[x.i].max) return;
          const add = Math.min(spare * (x.w / total), list[x.i].max - widths[x.i]);
          widths[x.i] += add; used += add;
        });
        spare -= used;
        if (used < 0.01) break;
      }
      if (spare > 0.01) widths[widths.indexOf(Math.max(...widths))] += spare; // leftover to the biggest room
    }
    // integer widths that add up exactly
    const floor = widths.map(Math.floor);
    let rest = rowWidth - floor.reduce((s, v) => s + v, 0);
    widths.map((w, i) => ({ i, f: w - floor[i] })).sort((a, b) => b.f - a.f).forEach(({ i }) => { if (rest > 0) { floor[i]++; rest--; } });
    return list.map((r, i) => ({ ...r, w: floor[i] }));
  }

  // Door in the middle of a wall
  function centreDoor(room, side, kind = "door", width = 3) {
    const len = K.wallLength(room, side);
    return K.addOpening(room, kind, side, Math.max(0.5, Math.min(len - width - 0.5, len / 2 - width / 2)), width);
  }
  function doorBetween(a, b, kind = "door", width = 2.5) {
    const s = K.sharedSpan(a, b);
    if (!s || s.len < width + 0.5) return false;
    K.addOpening(a, kind, s.side, (s.a + s.b) / 2 - width / 2 - s.wallStart, width);
    return true;
  }
  const isPublic = (sub) => ["living", "dining", "kitchen"].includes(C.SUBTYPES[sub].category);

  /* Strategy A – "rows": private rooms at the back, a hallway across, public rooms at the front */
  function rowLayout(prog, f) {
    const { bx, by, bw, bh, style } = f;
    const dropped = [];
    const rooms = [];
    const corridor = prog.back.length ? 2 : 0;
    if (bh < (prog.back.length ? 10 : 5)) return null;
    let backD = prog.back.length ? clamp(Math.round((bh - corridor) * 0.5), 5, style === "spacious" ? 9 : 8) : 0;
    let frontD = clamp(bh - corridor - backD, 5, 10);
    if (prog.front.some((r) => r.sub.includes("garage"))) frontD = clamp(Math.max(frontD, 9), 5, bh - corridor - backD);
    if (prog.back.length) backD = clamp(Math.min(backD, bh - corridor - frontD), 4, 9);
    const spare = bh - corridor - backD - frontD;
    const backY = by + spare, hallY = backY + backD, frontY = hallY + corridor;
    const place = (row, y, depth) => {
      let x = bx;
      return fitRow(row, bw, depth, style, dropped).map((it) => {
        const room = K.makeRoom(it.sub, x, y, it.w, depth, it.name);
        room._meta = it;
        x += it.w;
        rooms.push(room);
        return room;
      });
    };
    const backRow = prog.back.length ? place(prog.back, backY, backD) : [];
    if (corridor) rooms.push(K.makeRoom("hallway", bx, hallY, bw, corridor, "Hallway"));
    const frontRow = place(prog.front, frontY, frontD);
    const master = backRow.find((r) => r.subtype === "master-bedroom");
    backRow.forEach((room) => {
      if (room._meta.attach === "master" && master && (doorBetween(room, master) || backRow.some((o) => o._meta.attach === "master" && o !== room && doorBetween(room, o)))) return;
      centreDoor(room, "bottom", "door", C.SUBTYPES[room.subtype].category === "bathroom" ? 2.5 : 3);
    });
    frontRow.forEach((room, i) => {
      const cat = C.SUBTYPES[room.subtype].category;
      if (cat === "garage") {
        if (corridor) centreDoor(room, "top", "door", 3); else if (frontRow[i - 1]) doorBetween(room, frontRow[i - 1], "door", 3);
        centreDoor(room, "bottom", "garage-door", room.subtype === "double-garage" ? Math.min(16, room.w * FT - 2) : Math.min(9, room.w * FT - 2));
        return;
      }
      const prev = frontRow[i - 1];
      if (room._meta.open && prev && isPublic(prev.subtype)) {
        doorBetween(room, prev, "opening", Math.min(6, Math.min(room.h, prev.h) * FT - 1));
        if (cat === "kitchen" || cat === "dining") return;
      }
      if (room._meta.entrance) centreDoor(room, "bottom", "entrance", 3.5);
      if (corridor) centreDoor(room, "top", cat === "living" || room.subtype === "foyer" ? "opening" : "door", cat === "living" || room.subtype === "foyer" ? 5 : cat === "bathroom" ? 2.5 : 3);
    });
    return { rooms, dropped, kind: "rows" };
  }

  /* Strategy B – "spine": a hallway from the front door straight back, rooms on both sides */
  function spineLayout(prog, f) {
    const { bx, by, bw, bh, style } = f;
    const cw = 2;
    if (bw < 7 || bh < 10) return null;
    const double = bw >= 12;
    const leftW = double ? Math.floor((bw - cw) / 2) : bw - cw;
    const cx = bx + leftW;
    const cols = double ? [{ x: bx, w: leftW, side: "right", y: by + bh }, { x: cx + cw, w: bw - cw - leftW, side: "left", y: by + bh }] : [{ x: bx, w: leftW, side: "right", y: by + bh }];
    const dropped = [];
    const rooms = [];
    // master suite first so it is never the room that runs out of space
    const back = [...prog.back.filter((r) => r.sub === "master-bedroom" || r.attach === "master"), ...prog.back.filter((r) => !(r.sub === "master-bedroom" || r.attach === "master"))];
    const order = [...prog.front, ...back];
    let masterCol = null;
    const place = (it) => {
      const sub = C.SUBTYPES[it.sub];
      const tryCols = it.attach === "master" && masterCol ? [masterCol] : cols.slice().sort((a, b) => (b.y - by) - (a.y - by));
      for (const col of tryCols) {
        if (sub.category === "garage" && Math.ceil(sub.minWidth / FT) > col.w) {
          const smaller = ["single-garage", "carport"].find((g) => Math.ceil(C.SUBTYPES[g].minWidth / FT) <= col.w && g !== it.sub);
          if (!smaller) continue;
          dropped.push(`${C.SUBTYPES[it.sub].label} (used a ${C.SUBTYPES[smaller].label.toLowerCase()} instead)`);
          return place(Object.assign(it, { sub: smaller }));
        }
        const area = sub.size[0] * sub.size[1] * scale(style);
        const minD = Math.max(2, Math.ceil(sub.minWidth / FT), Math.ceil(sub.minArea / (col.w * FT * FT)));
        let depth = clamp(Math.round(area / col.w), minD, Math.max(minD, 9));
        const free = col.y - by;
        if (free < minD) continue;
        depth = Math.min(depth, free);
        const room = K.makeRoom(it.sub, col.x, col.y - depth, col.w, depth, it.name);
        room._meta = { ...it, col };
        col.y -= depth;
        rooms.push(room);
        if (it.sub === "master-bedroom") masterCol = col;
        return;
      }
      if (prio(it) >= 10) dropped.push(`${it.name} (squeezed out)`); else dropped.push(it.name);
    };
    order.forEach(place);
    if (!rooms.length) return null;
    const top = Math.min(...rooms.map((r) => r.y));
    const hall = K.makeRoom("hallway", cx, top, cw, by + bh - top, "Hallway");
    rooms.push(hall);
    K.addOpening(hall, "entrance", "bottom", 0, Math.min(3.5, cw * FT - 0.5));
    const master = rooms.find((r) => r.subtype === "master-bedroom");
    rooms.forEach((room, i) => {
      if (room === hall) return;
      const meta = room._meta;
      if (meta.attach === "master" && master && doorBetween(room, master)) return;
      const cat = C.SUBTYPES[room.subtype].category;
      if (cat === "garage") centreDoor(room, "bottom", "garage-door", room.subtype === "double-garage" ? Math.min(16, room.w * FT - 2) : Math.min(9, room.w * FT - 2));
      const prev = rooms.slice(0, i).reverse().find((o) => o._meta && o._meta.col === meta.col);
      if (meta.open && prev && isPublic(prev.subtype) && doorBetween(room, prev, "opening", Math.min(6, room.w * FT - 1))) return;
      const s = K.sharedSpan(room, hall);
      if (s && s.len >= 3) K.addOpening(room, cat === "living" ? "opening" : "door", s.side, (s.a + s.b) / 2 - 1.5 - s.wallStart, cat === "living" ? Math.min(5, s.len - 0.5) : 3);
    });
    return { rooms, dropped, kind: "spine" };
  }

  /* Strategy C – "linear": one row of rooms for very shallow plots, connected room to room */
  function linearLayout(prog, f) {
    const { bx, by, bw, bh, style } = f;
    if (bh < 4) return null;
    const dropped = [];
    const depth = Math.min(bh, 9);
    const list = fitRow([...prog.front.filter((r) => !r.sub.includes("garage")), ...prog.back], bw, depth, style, dropped);
    let x = bx;
    const rooms = list.map((it) => { const r = K.makeRoom(it.sub, x, by + bh - depth, it.w, depth, it.name); r._meta = it; x += it.w; return r; });
    const entry = rooms.find((r) => isPublic(r.subtype)) || rooms[0];
    if (entry) centreDoor(entry, "bottom", "entrance", 3.5);
    rooms.forEach((r, i) => { if (i) doorBetween(r, rooms[i - 1], "door", 3); });
    return { rooms, dropped, kind: "linear" };
  }

  /* ===================== 3b. search: many layouts, scored ===================== */
  // Small seeded random generator so the same brief always gives the same layouts
  function rng(seedText) {
    let h = 2166136261;
    for (const ch of String(seedText)) h = Math.imul(h ^ ch.charCodeAt(0), 16777619);
    return () => { h += 0x6d2b79f5; let t = h; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  }
  function shuffle(list, rand) { const a = list.slice(); for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rand() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; }
  // Re-order the room program; a master bedroom keeps its en-suite and closet beside it
  function permuteProgram(prog, variant, rand) {
    const blocks = [];
    prog.back.forEach((it) => { if (it.attach === "master" && blocks.length && blocks[blocks.length - 1].some((x) => x.sub === "master-bedroom" || x.attach === "master")) blocks[blocks.length - 1].push(it); else blocks.push([it]); });
    let back;
    if (variant === "split") { const m = blocks.findIndex((b) => b.some((x) => x.sub === "master-bedroom")); const mb = m >= 0 ? blocks.splice(m, 1)[0] : []; back = [...shuffle(blocks, rand).flat(), ...mb]; }
    else back = shuffle(blocks, rand).flat();
    return { ...prog, back, front: shuffle(prog.front, rand) };
  }
  // Mirror the house left–right inside the buildable frame (doors and windows follow)
  function mirror(rooms, f) {
    rooms.forEach((r) => {
      r.x = f.bx + f.bw - (r.x - f.bx) - r.w;
      r.openings.forEach((o) => {
        if (o.side === "left" || o.side === "right") o.side = o.side === "left" ? "right" : "left";
        else o.offset = K.wallLength(r, o.side) - o.offset - o.width;
      });
    });
  }

  /* ---------- adjacency wishes ---------- */
  const CAT_WORD = { bedroom: "bedrooms", bathroom: "bathrooms", kitchen: "kitchen", living: "living room", dining: "dining room", work: "workspace", utility: "utility rooms", circulation: "hallway", leisure: "leisure room", outdoor: "outdoor space", garage: "garage" };
  const keyLabel = (key) => key === "entrance" ? "the entrance" : CAT_WORD[key] ? `the ${CAT_WORD[key]}` : C.SUBTYPES[key] ? `the ${C.SUBTYPES[key].label.toLowerCase()}` : `the ${key}`;
  const WANT_WORD = { "next-to": "next to", near: "near", "far-from": "away from" };
  const wishLabel = (w) => `${keyLabel(w.a).replace(/^the /, "").replace(/^./, (c) => c.toUpperCase())} ${WANT_WORD[w.want]} ${keyLabel(w.b)}`;
  function matchKey(room, key) {
    if (key === "entrance") return room.openings.some((o) => o.kind === "entrance");
    return room.subtype === key || C.categoryOf(room) === key;
  }
  // { status: "met" | "unmet" | "n/a", detail }
  function wishResult(rooms, w) {
    const A = rooms.filter((r) => matchKey(r, w.a)), B = rooms.filter((r) => matchKey(r, w.b));
    if (!A.length || !B.length) return { status: "n/a", detail: "not in this layout" };
    const touch = (a, b) => a === b || (K.sharedSpan(a, b)?.len || 0) >= 3;
    const dist = (a, b) => Math.hypot((a.x + a.w / 2 - b.x - b.w / 2) * FT, (a.y + a.h / 2 - b.y - b.h / 2) * FT);
    if (w.want === "far-from") {
      const clash = A.flatMap((a) => B.filter((b) => b !== a && touch(a, b)).map((b) => [a, b]))[0];
      return clash ? { status: "unmet", detail: `${clash[0].name} shares a wall with ${clash[1].name}` } : { status: "met" };
    }
    const ok = A.some((a) => B.some((b) => touch(a, b) || (w.want === "near" && dist(a, b) <= 20)));
    return ok ? { status: "met" } : { status: "unmet", detail: "they ended up apart" };
  }
  const allWishes = (brief) => {
    const list = [...(brief.adjacency || [])];
    const add = (a, b, want) => { if (!list.some((w) => w.a === a && w.b === b)) list.push({ a, b, want, source: "default" }); };
    add("kitchen", "dining", "next-to");
    add("bedroom", "kitchen", "far-from");
    return list;
  };

  /* ---------- one candidate layout ---------- */
  function buildCandidate(brief, prog, frame, strategy, flip) {
    const res = strategy(JSON.parse(JSON.stringify(prog)), frame);
    if (!res || !res.rooms.length) return null;
    const rooms = res.rooms;
    const notes = [];
    if (flip) mirror(rooms, frame);
    rooms.forEach((r) => { if (r._meta) delete r._meta.col; });
    if (!rooms.some((r) => r.openings.some((o) => o.kind === "entrance"))) K.ensureEntrance(rooms);
    const Wc = frame.cols, Dc = frame.rows;
    // Outdoor spaces open off a shared space (living, dining, leisure, kitchen or hall) – never only through a bedroom.
    const houseTop = Math.min(...rooms.map((r) => r.y));
    const OPEN_RANK = { living: 0, dining: 1, leisure: 2, kitchen: 3, circulation: 4, work: 5 };
    const placeOutdoor = (it) => {
      const sub = C.SUBTYPES[it.sub];
      const [sw, sh] = sub.size;
      const sizes = [[sw, sh], [sh, sw], [Math.max(4, sw - 2), Math.max(3, sh - 1)], [Math.max(3, sh - 1), Math.max(4, sw - 2)]];
      if (it.sub === "garden" && houseTop >= 3) sizes.unshift([Math.min(frame.bw, 12), Math.min(houseTop, 6)]);
      const partners = rooms.filter((r) => !C.SUBTYPES[r.subtype].outdoor && C.SUBTYPES[r.subtype].category in OPEN_RANK);
      let best = null;
      sizes.filter(([w, h]) => w * h * K.CELL_AREA >= sub.minArea && Math.min(w, h) * FT >= sub.minWidth).forEach(([w, h]) => {
        for (let y = 0; y + h <= Dc; y++) {
          for (let x = 0; x + w <= Wc; x++) {
            const c = { id: "_", x, y, w, h };
            if (rooms.some((r) => K.overlaps(c, r))) continue;
            partners.forEach((r) => {
              const sp = K.sharedSpan(c, r);
              if (!sp || sp.len < 4) return;
              const score = OPEN_RANK[C.SUBTYPES[r.subtype].category] * 10 + (y + h <= houseTop ? 0 : 30) - Math.min(sp.len, 12) - (w * h) / 8;
              if (!best || score < best.score) best = { score, x, y, w, h, partner: r };
            });
          }
        }
      });
      return best;
    };
    prog.outdoorBack.forEach((it) => {
      const spot = placeOutdoor(it);
      if (!spot) { notes.push(`There was no free spot next to a living space for the ${C.SUBTYPES[it.sub].label.toLowerCase()}.`); return; }
      const room = K.makeRoom(it.sub, spot.x, spot.y, spot.w, spot.h, it.name);
      rooms.push(room);
      K.doorBetween(spot.partner, room, "door", 3);
    });
    const frontEdge = frame.by + frame.bh;
    if (prog.porch && frame.sb.bottom >= 2) {
      const entry = rooms.find((r) => r.openings.some((o) => o.kind === "entrance" && o.side === "bottom") && r.y + r.h === frontEdge);
      if (entry) {
        const w = clamp(entry.w + 2, 3, frame.bw);
        rooms.push(K.makeRoom("porch", clamp(entry.x - 1, frame.bx, frame.bx + frame.bw - w), frontEdge, w, Math.min(3, frame.sb.bottom), "Front porch"));
      }
    } else if (prog.porch) notes.push("A porch needs a south setback of at least 4 ft.");
    K.addMissingWindows(rooms);
    K.connectUnreachable(rooms);
    rooms.forEach((r) => delete r._meta);
    return { rooms, dropped: res.dropped, kind: res.kind, notes };
  }

  // Score = hard rules first (all six checks must pass), then rooms kept, then wishes, then good proportions
  function scoreCandidate(cand, brief, wishes) {
    const project = { requirements: { width: brief.width, length: brief.length }, plot: K.plotDefaults({ setbacks: brief.setbacks }), rooms: cand.rooms, furniture: [] };
    const rules = K.validate(project);
    const fails = rules.filter((r) => r.status !== "pass").length;
    const droppedCost = cand.dropped.reduce((s, d) => s + (/squeezed out/.test(d) ? 6 : /instead/.test(d) ? 0.5 : 1), 0);
    const results = wishes.map((w) => ({ w, ...wishResult(cand.rooms, w) }));
    const wishScore = results.reduce((s, r) => s + (r.status === "met" ? 1 : r.status === "unmet" ? -1 : 0) * (r.w.source === "default" ? 6 : 30), 0);
    const skinny = cand.rooms.filter((r) => !["circulation", "garage", "outdoor"].includes(C.categoryOf(r)) && Math.max(r.w, r.h) / Math.min(r.w, r.h) > 2.2).length;
    return { total: -1000 * fails - 60 * droppedCost + wishScore - 6 * skinny, fails, rules, results };
  }

  function solve(brief, variant, { tries = 10 } = {}) {
    const cols = Math.floor(brief.width / FT), rows = Math.floor(brief.length / FT);
    const sb = K.setbackCells({ setbacks: brief.setbacks });
    const frame = { bx: sb.left, by: sb.top, bw: cols - sb.left - sb.right, bh: rows - sb.top - sb.bottom, style: brief.style, cols, rows, sb };
    if (frame.bw < 6 || frame.bh < 4) return { error: "The buildable area is too small for a home – try a bigger plot or smaller setbacks." };
    const base = program(brief, variant);
    const rand = rng(`${variant}|${brief.width}x${brief.length}|${brief.bedrooms}|${brief.bathrooms}|${[...brief.features].sort()}|${JSON.stringify(brief.adjacency || [])}`);
    // A wish that ties a shared room (office, laundry…) to the entrance or a front room may move it to the front row
    const alt = { ...base, back: [...base.back], front: [...base.front] };
    (brief.adjacency || []).filter((w) => w.want !== "far-from").forEach((w) => {
      const frontish = (k) => k === "entrance" || alt.front.some((it) => it.sub === k || C.SUBTYPES[it.sub].category === k);
      [[w.a, w.b], [w.b, w.a]].forEach(([mine, other]) => {
        if (!frontish(other)) return;
        const i = alt.back.findIndex((it) => (it.sub === mine || C.SUBTYPES[it.sub].category === mine) && !C.PRIVATE_CATEGORIES.includes(C.SUBTYPES[it.sub].category) && !it.attach);
        if (i >= 0) alt.front.push(alt.back.splice(i, 1)[0]);
      });
    });
    const bases = alt.front.length !== base.front.length ? [base, alt] : [base];
    const programs = bases.flatMap((b) => [b, ...Array.from({ length: Math.ceil(tries / bases.length) - 1 }, () => permuteProgram(b, variant, rand))]);
    const wishes = allWishes(brief);
    let best = null, tried = 0;
    programs.forEach((prog) => [rowLayout, spineLayout, linearLayout].forEach((strategy) => [false, true].forEach((flip) => {
      const cand = buildCandidate(brief, prog, frame, strategy, flip);
      if (!cand) return;
      tried++;
      const s = scoreCandidate(cand, brief, wishes);
      if (!best || s.total > best.score.total) best = { cand, score: s };
    })));
    if (!best) return { error: "The buildable area is too small for a home – try a bigger plot or smaller setbacks." };
    const { cand, score } = best;
    const notes0 = [];
    if (score.fails) { // safety net: let the repair loop fix what the search couldn't
      const plan = { requirements: { width: brief.width, length: brief.length }, plot: K.plotDefaults({ setbacks: brief.setbacks }), rooms: cand.rooms, furniture: [] };
      const fix = K.repairPlan(plan);
      cand.rooms = plan.rooms;
      if (fix.steps.length) notes0.push(`The engine then fixed: ${fix.steps.join("; ")}.`);
    }
    const furniture = cand.rooms.flatMap((r) => K.furnishRoom(r, cand.rooms));
    const notes = [...cand.notes, ...notes0];
    if (cand.dropped.length) notes.push(`Left out to fit the plot: ${cand.dropped.join(", ")}.`);
    const why = score.results.filter((r) => r.status !== "n/a").map((r) => ({ met: r.status === "met", yours: r.w.source !== "default", text: wishLabel(r.w) + (r.status === "unmet" && r.detail ? ` – ${r.detail}` : "") }));
    return { rooms: cand.rooms, furniture, notes, kind: cand.kind, why, tried };
  }

  const VARIANTS = [
    { id: "classic", name: "Classic", blurb: "Separate living, dining and kitchen, with bedrooms grouped at the back." },
    { id: "open", name: "Open plan", blurb: "One big great room with an island kitchen – bright and social." },
    { id: "split", name: "Split bedrooms", blurb: "Master suite at one end for privacy, other bedrooms at the other." },
  ];

  function generate(brief, count = 3) {
    return VARIANTS.slice(0, count).map((v) => {
      const res = solve(brief, v.id);
      if (res.error) return { ...v, error: res.error };
      const project = {
        requirements: { width: brief.width, length: brief.length, bedrooms: clamp(brief.bedrooms, 1, 3), bathrooms: clamp(brief.bathrooms, 1, 3), parking: brief.garage > 0 || brief.carport, balcony: false },
        plot: K.plotDefaults({ setbacks: brief.setbacks }),
        rooms: res.rooms, furniture: res.furniture,
      };
      const rules = K.validate(project);
      return { ...v, project, notes: res.notes, why: res.why, tried: res.tried, kind: res.kind, score: rules.filter((r) => r.status === "pass").length, total: rules.length, failing: rules.filter((r) => r.status !== "pass").map((r) => `${r.id} ${r.name.toLowerCase()}`), area: K.areas(project) };
    });
  }

  /* ===================== 4. chat commands ===================== */
  const norm = (s) => String(s || "").toLowerCase().replace(/[^a-z0-9 ]+/g, " ").replace(/\b(the|a|an|my|our|room)\b/g, " ").replace(/\s+/g, " ").trim();
  const ORD = { first: 1, second: 2, third: 3, fourth: 4, fifth: 5, main: 1, primary: 1, master: 1 };

  function findSubtype(phrase) {
    const p = norm(phrase).replace(/\bbath\b/, "bathroom");
    if (!p) return null;
    const all = Object.values(C.SUBTYPES);
    const synonyms = { office: "home-office", "work room": "home-office", toilet: "half-bath", wc: "half-bath", powder: "half-bath", lounge: "living-room", living: "living-room",
      closet: "walk-in-closet", "walk in closet": "walk-in-closet", gym: "home-gym", theater: "media-room", cinema: "media-room", garage: "single-garage", "double garage": "double-garage",
      "two car garage": "double-garage", carport: "carport", parking: "carport", entry: "foyer", hall: "hallway", corridor: "hallway", stairs: "staircase", yard: "garden", veranda: "porch",
      bathroom: "full-bath", bedroom: "bedroom", kitchen: "kitchen", dining: "dining-room", laundry: "laundry", utility: "laundry", ensuite: "ensuite", "en suite": "ensuite", nook: "breakfast-nook" };
    let best = all.find((s) => norm(s.label) === p) || all.find((s) => s.id.replace(/-/g, " ") === p);
    if (!best) { const key = Object.keys(synonyms).sort((a, b) => b.length - a.length).find((k) => p.includes(k)); if (key) best = C.SUBTYPES[synonyms[key]]; }
    if (!best) best = all.find((s) => p.includes(norm(s.label)) || norm(s.label).includes(p));
    return best || null;
  }

  function findRoom(rooms, phrase, last) {
    const p = norm(phrase);
    if (!p) return null;
    if (/^(it|that|this|that one|this one)$/.test(p) && last) return rooms.find((r) => r.id === last) || null;
    let r = rooms.find((x) => norm(x.name) === p);
    if (r) return r;
    const ord = p.match(/\b(first|second|third|fourth|fifth|main|primary|master)\b/);
    const n = p.match(/\b(\d)\b/);
    const sub = findSubtype(p.replace(/\b(first|second|third|fourth|fifth|main|primary|\d)\b/g, ""));
    if (sub) {
      const same = rooms.filter((x) => x.subtype === sub.id);
      const cat = rooms.filter((x) => C.categoryOf(x) === sub.category);
      const pool = same.length ? same : cat;
      if (ord && ORD[ord[1]] === 1 && /master|main|primary/.test(ord[1])) return cat.find((x) => x.subtype.startsWith("master")) || pool[0] || null;
      const index = n ? Number(n[1]) : ord ? ORD[ord[1]] : 1;
      const byName = pool.find((x) => norm(x.name).endsWith(` ${index}`));
      if (byName) return byName;
      return pool[index - 1] || pool[0] || null;
    }
    return rooms.find((x) => norm(x.name).includes(p) || p.includes(norm(x.name))) || null;
  }

  // Runs one or more plain-English commands. api = editor helpers.
  function runCommands(text, api) {
    const replies = [];
    let changed = false;
    let last = api.lastRoomId || null;
    const parts = String(text).split(/\s*(?:;|\.(?:\s|$)|,?\s+then\s+|\s+and then\s+|\s+and also\s+|\s+also\s+)\s*/i).flatMap((p) => p.split(/\s+and\s+(?=(?:add|remove|delete|make|move|rename|rotate|swap|furnish|lock|unlock|put|turn|shrink|enlarge)\b)/i)).filter(Boolean);
    const project = api.project;
    const say = (s) => replies.push(s);
    for (const raw of parts) {
      const t = raw.trim().replace(/[!?]+$/, "");
      const lower = t.toLowerCase();
      let m;
      if (/^(help|what can you do|commands)\b/.test(lower)) {
        say("Try: “add a home office next to the living room”, “make the kitchen bigger”, “move bedroom 2 left 4 ft”, “swap the kitchen and dining room”, “furnish everything”, “add a window to the study”, “rotate the garage”, “rename bedroom 2 to Guest room”, “fix all problems”, or “how much will it cost?”.");
        continue;
      }
      if (/\b(cost|price|budget|how much)\b/.test(lower)) {
        const est = estimateCost(project);
        say(`A rough estimate is ${est.fmt(est.low)} – ${est.fmt(est.high)} for ${est.builtUp.toLocaleString()} sq ft built-up (${est.qualityLabel}, ${est.rateLabel}). See the Plot tab for the breakdown.`);
        continue;
      }
      if (/^(check|what'?s wrong|any problems|validate|review)/.test(lower)) {
        const bad = K.validate(project).filter((r) => r.status !== "pass");
        say(bad.length ? `${bad.length} thing${bad.length > 1 ? "s" : ""} to look at: ${bad.map((r) => r.name.toLowerCase()).join(", ")}. Say “fix all problems” and I’ll sort them out.` : "Everything passes – your plan looks good!");
        continue;
      }
      if (/^(fix|solve|repair|clean up|sort out)\b/.test(lower)) {
        let fixed = 0;
        for (let pass = 0; pass < 3; pass++) {
          K.validate(project).filter((r) => r.status !== "pass").forEach((r) => { K.applyFix(r.action, project, { addRoom: (sub) => api.addRoom(sub, null, true) }); fixed++; });
        }
        const left = K.validate(project).filter((r) => r.status !== "pass");
        changed = true;
        say(left.length ? `I fixed what I could. Still open: ${left.map((r) => r.name.toLowerCase()).join(", ")}.` : "Done – all checks pass now.");
        continue;
      }
      if ((m = lower.match(/^(?:furnish|add furniture (?:to|in)|decorate)\s+(.+)$/))) {
        const target = m[1];
        if (/\b(all|everything|every room|house|home|plan|whole)\b/.test(target)) { api.furnish(null); say("Furnished every room."); changed = true; continue; }
        const room = findRoom(project.rooms, target, last);
        if (!room) { say(`I couldn’t find “${target}”.`); continue; }
        api.furnish(room); last = room.id; changed = true; say(`Furnished the ${room.name.toLowerCase()}.`);
        continue;
      }
      if ((m = lower.match(/^(?:clear|remove|delete) (?:all )?furniture(?: (?:from|in) (.+))?$/))) {
        const room = m[1] ? findRoom(project.rooms, m[1], last) : null;
        project.furniture = (project.furniture || []).filter((f) => room && K.roomContaining([room], f) === null);
        changed = true; say(room ? `Cleared the furniture in the ${room.name.toLowerCase()}.` : "Cleared all furniture.");
        continue;
      }
      if ((m = lower.match(/^add (?:an? )?(window|door|main entrance|entrance|archway|opening)s? (?:to|in|on) (.+?)(?: (?:on|facing) (?:the )?(north|south|east|west|top|bottom|left|right)(?: side| wall)?)?$/))) {
        const room = findRoom(project.rooms, m[2], last);
        if (!room) { say(`I couldn’t find “${m[2]}”.`); continue; }
        const kind = { window: "window", door: "door", "main entrance": "entrance", entrance: "entrance", archway: "opening", opening: "opening" }[m[1]];
        const sideWord = m[3];
        const side = sideWord ? ({ north: "top", south: "bottom", east: "right", west: "left" }[sideWord] || sideWord) : null;
        const o = K.placeOpening(project.rooms, room, kind, side); // only on a valid wall section
        if (!o) { say(`There’s no ${kind === "window" || kind === "entrance" ? "outside " : ""}wall section on the ${room.name.toLowerCase()}${side ? ` ${{ top: "north", bottom: "south", left: "west", right: "east" }[side]} side` : ""} long enough for that.`); continue; }
        if (kind === "entrance") project.rooms.forEach((r) => { r.openings = r.openings.filter((x) => x.kind !== "entrance" || x === o); });
        last = room.id; changed = true; say(`Added a ${C.OPENING_TYPES[kind].label.toLowerCase()} to the ${room.name.toLowerCase()} on the ${{ top: "north", bottom: "south", left: "west", right: "east" }[o.side]} wall.`);
        continue;
      }
      if ((m = lower.match(/^add (?:a )?door (?:between|from) (.+?) (?:and|to) (.+)$/))) {
        const a = findRoom(project.rooms, m[1], last), b = findRoom(project.rooms, m[2], last);
        if (!a || !b || !K.doorBetween(a, b, "door", 3)) { say("Those rooms don’t share a wall long enough for a door."); continue; }
        changed = true; say(`Added a door between the ${a.name.toLowerCase()} and the ${b.name.toLowerCase()}.`);
        continue;
      }
      if ((m = lower.match(/^(?:add|insert|create|put|include|i (?:want|need)|we need|give me)\s+(?:(\d|one|two|three)\s+)?(?:a |an |another |one more |more )?(.+?)(?:\s+(?:next to|beside|near|by|behind|in front of)\s+(.+))?$/))) {
        const count = clamp(num(m[1]) || 1, 1, 4);
        const sub = findSubtype(m[2].replace(/s$/, ""));
        if (!sub) { say(`I don’t know a room called “${m[2]}”. Try “help” for ideas.`); continue; }
        const near = m[3] ? findRoom(project.rooms, m[3], last) : null;
        for (let i = 0; i < count; i++) {
          const room = api.addRoom(sub.id, near, true);
          if (!room) { say(`There’s no free space for a ${sub.label.toLowerCase()}. Try making the plot bigger or removing a room.`); break; }
          last = room.id; changed = true;
          say(`Added ${room.name}${near ? ` near the ${near.name.toLowerCase()}` : ""}.`);
        }
        continue;
      }
      if ((m = lower.match(/^(?:remove|delete|drop|get rid of)\s+(.+)$/))) {
        const room = findRoom(project.rooms, m[1], last);
        if (!room) { say(`I couldn’t find “${m[1]}”.`); continue; }
        api.removeRoom(room); changed = true; say(`Removed the ${room.name.toLowerCase()}.`);
        continue;
      }
      if ((m = lower.match(/^(?:make\s+)?(.+?)\s+(bigger|larger|smaller|wider|narrower|longer|shorter|deeper)(?:\s+by\s+(\d+)\s*(?:ft|feet|foot|')?)?$/)) || (m = lower.match(/^(enlarge|expand|grow|shrink|reduce)\s+(.+?)(?:\s+by\s+(\d+)\s*(?:ft|feet|')?)?$/))) {
        let phrase = m[1], how = m[2];
        if (/^(enlarge|expand|grow|shrink|reduce)$/.test(m[1])) { phrase = m[2]; how = /shrink|reduce/.test(m[1]) ? "smaller" : "bigger"; }
        const room = findRoom(project.rooms, phrase, last);
        if (!room) { say(`I couldn’t find “${phrase}”.`); continue; }
        const cells = Math.max(1, Math.round((Number(m[3]) || 4) / FT));
        const res = api.resizeRoom(room, how, cells);
        last = room.id;
        if (res) { changed = true; say(`Made the ${room.name.toLowerCase()} ${how} – now ${room.w * FT}' × ${room.h * FT}'.`); }
        else say(`The ${room.name.toLowerCase()} can’t get ${how} there without hitting the plot edge or another room.`);
        continue;
      }
      if ((m = lower.match(/^move\s+(.+?)\s+(?:to the\s+)?(left|right|up|down|north|south|east|west)(?:\s+(?:by\s+)?(\d+)\s*(?:ft|feet|foot|')?)?$/))) {
        const room = findRoom(project.rooms, m[1], last);
        if (!room) { say(`I couldn’t find “${m[1]}”.`); continue; }
        const dir = { left: [-1, 0], west: [-1, 0], right: [1, 0], east: [1, 0], up: [0, -1], north: [0, -1], down: [0, 1], south: [0, 1] }[m[2]];
        const cells = Math.max(1, Math.round((Number(m[3]) || 4) / FT));
        api.moveRoomBy(room, dir[0] * cells, dir[1] * cells);
        last = room.id; changed = true; say(`Moved the ${room.name.toLowerCase()} ${m[2]}.`);
        continue;
      }
      if ((m = lower.match(/^move\s+(.+?)\s+(?:next to|beside|near)\s+(.+)$/))) {
        const room = findRoom(project.rooms, m[1], last), target = findRoom(project.rooms, m[2], last);
        if (!room || !target) { say("I couldn’t find one of those rooms."); continue; }
        if (api.placeNear(room, target)) { changed = true; say(`Moved the ${room.name.toLowerCase()} next to the ${target.name.toLowerCase()}.`); }
        else say(`There’s no free space next to the ${target.name.toLowerCase()}.`);
        last = room.id;
        continue;
      }
      if ((m = lower.match(/^swap\s+(.+?)\s+(?:and|with)\s+(.+)$/))) {
        const a = findRoom(project.rooms, m[1], last), b = findRoom(project.rooms, m[2], last);
        if (!a || !b || a === b) { say("I couldn’t find both rooms to swap."); continue; }
        api.swapRooms(a, b); changed = true; say(`Swapped the ${a.name.toLowerCase()} and the ${b.name.toLowerCase()}.`);
        continue;
      }
      if ((m = lower.match(/^rename\s+(.+?)\s+(?:to|as)\s+(.+)$/))) {
        const room = findRoom(project.rooms, m[1], last);
        if (!room) { say(`I couldn’t find “${m[1]}”.`); continue; }
        const name = t.slice(t.toLowerCase().lastIndexOf(m[2])).trim().slice(0, 40);
        room.name = name.charAt(0).toUpperCase() + name.slice(1);
        last = room.id; changed = true; say(`Renamed it to ${room.name}.`);
        continue;
      }
      if ((m = lower.match(/^(?:rotate|turn)\s+(.+)$/))) {
        const room = findRoom(project.rooms, m[1].replace(/\b(90|degrees?|around)\b/g, ""), last);
        if (!room) { say(`I couldn’t find “${m[1]}”.`); continue; }
        api.rotateRoom(room); last = room.id; changed = true; say(`Rotated the ${room.name.toLowerCase()}.`);
        continue;
      }
      if ((m = lower.match(/^(lock|unlock)\s+(.+)$/))) {
        const room = findRoom(project.rooms, m[2], last);
        if (!room) { say(`I couldn’t find “${m[2]}”.`); continue; }
        room.locked = m[1] === "lock"; changed = true; say(`${m[1] === "lock" ? "Locked" : "Unlocked"} the ${room.name.toLowerCase()}.`);
        continue;
      }
      say(`Sorry, I didn’t understand “${t}”. Type “help” to see what I can do.`);
    }
    return { reply: replies.join(" "), changed, lastRoomId: last };
  }

  /* ===================== 5. explain a failed check ===================== */
  const DIR = (dx, dy) => [dx ? `${Math.abs(dx)} ft ${dx > 0 ? "east" : "west"}` : "", dy ? `${Math.abs(dy)} ft ${dy > 0 ? "south" : "north"}` : ""].filter(Boolean).join(" and ");
  function explain(rule, project) {
    const why = {
      A: "Rooms are measured in whole grid cells (2 ft × 2 ft = 4 sq ft each), so every size and area in the plan can be counted exactly.",
      B: "Two rooms can’t use the same floor space – in a real building one room’s wall would cut through the other.",
      C: "Below the minimum set for its type, a room is hard to furnish and use. These minimums are this app’s sample values, not building-code rules.",
      D: "A room with no door, entrance or archway can’t be entered at all – a window doesn’t count as a way in.",
      E: "Anything past the plot edge would be built on land outside your plot.",
      F: "People should be able to walk from the front door to every room without going through someone’s bedroom or a bathroom.",
    }[rule.id] || "";
    // Simulate the fix on a copy and describe what it would change
    const copy = JSON.parse(JSON.stringify(project));
    const added = [];
    K.applyFix(rule.action, copy, { addRoom: (sub) => {
      const s = C.SUBTYPES[sub];
      const cols = Math.floor(copy.requirements.width / FT), rows = Math.floor(copy.requirements.length / FT);
      const spot = K.findOpenSpot(copy.rooms, s.size[0], s.size[1], K.buildableRect(copy.plot, cols, rows));
      if (!spot) return null;
      const r = K.makeRoom(sub, spot.x, spot.y);
      copy.rooms.push(r); added.push(r.name); return r;
    } });
    const changes = [];
    copy.rooms.forEach((r) => {
      const o = project.rooms.find((x) => x.id === r.id);
      if (!o) return;
      if (o.x !== r.x || o.y !== r.y) changes.push(`move the ${r.name.toLowerCase()} ${DIR((r.x - o.x) * FT, (r.y - o.y) * FT)}`);
      if (o.w !== r.w || o.h !== r.h) changes.push(`resize the ${r.name.toLowerCase()} to ${r.w * FT}' × ${r.h * FT}'`);
      const newOps = r.openings.filter((op) => !o.openings.some((p) => p.id === op.id));
      newOps.forEach((op) => changes.push(`add a ${C.OPENING_TYPES[op.kind].label.toLowerCase()} on the ${{ top: "north", bottom: "south", left: "west", right: "east" }[op.side]} wall of the ${r.name.toLowerCase()}`));
      const gone = o.openings.filter((op) => !r.openings.some((p) => p.id === op.id));
      gone.forEach((op) => changes.push(`remove the ${C.OPENING_TYPES[op.kind].label.toLowerCase()} from the ${r.name.toLowerCase()}`));
    });
    added.forEach((n) => changes.push(`add a ${n.toLowerCase()}`));
    const suggestion = changes.length ? `Suggested fix: ${changes.slice(0, 4).join("; ")}${changes.length > 4 ? `; plus ${changes.length - 4} more change${changes.length - 4 > 1 ? "s" : ""}` : ""}.` : "I couldn’t find an automatic fix – try moving or resizing the rooms by hand.";
    return { text: `${rule.detail} ${why}`, suggestion, canFix: changes.length > 0, source: "built-in" };
  }

  /* ===================== 6. cost estimate ===================== */
  // Sample rates per sq ft – placeholders to edit for your area, not real quotes.
  const RATES = {
    USD: { symbol: "$", basic: 150, standard: 220, premium: 350 },
    EUR: { symbol: "€", basic: 140, standard: 200, premium: 320 },
    GBP: { symbol: "£", basic: 130, standard: 190, premium: 300 },
    INR: { symbol: "₹", basic: 1800, standard: 2500, premium: 3800 },
    AUD: { symbol: "A$", basic: 220, standard: 320, premium: 480 },
  };
  function estimateCost(project) {
    const plot = K.plotDefaults(project.plot);
    const cur = RATES[plot.currency] || RATES.USD;
    const rate = Number(plot.rate) > 0 ? Number(plot.rate) : cur[plot.quality] || cur.standard;
    const a = K.areas(project);
    const kitchens = project.rooms.filter((r) => C.categoryOf(r) === "kitchen").length;
    const fullBaths = project.rooms.filter((r) => C.categoryOf(r) === "bathroom" && r.subtype !== "half-bath").length;
    const halfBaths = project.rooms.filter((r) => r.subtype === "half-bath").length;
    const lines = [
      { label: "Living spaces", value: a.living * rate },
      { label: "Garage", value: a.garage * rate * 0.6 },
      { label: "Outdoor areas", value: a.outdoor * rate * 0.35 },
      { label: "Kitchen fit-out", value: kitchens * rate * 60 },
      { label: "Bathroom fit-out", value: fullBaths * rate * 35 + halfBaths * rate * 18 },
    ].filter((l) => l.value > 0);
    const total = lines.reduce((s, l) => s + l.value, 0);
    const fmt = (v) => cur.symbol + Math.round(v).toLocaleString(plot.currency === "INR" ? "en-IN" : "en-US");
    return {
      lines, total, low: total * 0.88, high: total * 1.12, rate, builtUp: a.builtUp, fmt,
      shares: [["Structure & shell", 0.42], ["Finishes", 0.25], ["Plumbing, electrical & HVAC", 0.2], ["Fees & contingency", 0.13]].map(([l, p]) => ({ label: l, value: total * p })),
      qualityLabel: `${plot.quality} quality`, rateLabel: `${fmt(rate)}/sq ft`,
    };
  }

  /* ===================== 7. optional real AI model ===================== */
  const endpoint = () => (window.BP_CONFIG && window.BP_CONFIG.aiEndpoint) || "";
  async function remote(task, payload) {
    if (!endpoint() || window.navigator?.onLine === false) return null;
    try {
      const headers = { "Content-Type": "application/json" };
      await window.BPBackend?.ready;
      const token = await window.BPBackend?.accessToken?.().catch(() => null);
      if (token) headers.Authorization = `Bearer ${token}`; // lets the server check the login and daily allowance
      const res = await fetch(endpoint(), { signal: AbortSignal.timeout(29000), method: "POST", headers, body: JSON.stringify({ task, ...payload }) });
      if (!res.ok) {
        if (task !== "render") {
          const msg = (await res.json().catch(() => ({}))).error;
          if (msg) { window.BP?.toast?.(`${msg} Using the built-in AI for now.`); }
        }
        return null;
      }
      return await res.json();
    } catch {
      return null;
    }
  }
  // Uses the language model to rewrite free text into the brief format, falling back to the built-in parser
  // Only the text the person typed is sent – never account details, project ids or saved data.
  async function understand(text, defaults) {
    const local = parseBrief(text, defaults);
    const out = await remote("brief", { text: String(text).slice(0, 800) });
    if (!out || typeof out !== "object") return { brief: local, source: "built-in" };
    const b = { ...local };
    const LIMITS = { width: [15, 200], length: [15, 200], bedrooms: [0, 6], bathrooms: [1, 5], garage: [0, 2] };
    Object.entries(LIMITS).forEach(([k, [lo, hi]]) => { if (Number.isFinite(out[k])) b[k] = clamp(Math.round(out[k]), lo, hi); });
    if (typeof out.halfBath === "boolean") b.halfBath = out.halfBath;
    if (typeof out.openPlan === "boolean") b.openPlan = out.openPlan;
    if (["compact", "standard", "spacious"].includes(out.style)) b.style = out.style;
    const FEATURES = ["office", "study", "library", "laundry", "pantry", "mudroom", "storage", "gym", "media", "playroom", "nursery", "kids", "guest", "walkin", "ensuite", "patio", "deck", "porch", "garden", "island", "foyer", "dining", "family", "nook"];
    if (Array.isArray(out.features)) out.features.map(String).filter((f) => FEATURES.includes(f)).forEach((f) => b.features.add(f));
    if (out.setbacks && typeof out.setbacks === "object") ["north", "south", "east", "west"].forEach((k) => { if (Number.isFinite(out.setbacks[k])) b.setbacks[k] = clamp(out.setbacks[k], 0, 40); });
    const KEYS = ROOM_WORDS.map(([k]) => k);
    if (Array.isArray(out.adjacency)) {
      const wishes = out.adjacency.filter((w) => w && KEYS.includes(w.a) && KEYS.includes(w.b) && w.a !== w.b && ["next-to", "near", "far-from"].includes(w.want)).slice(0, 10).map((w) => ({ a: w.a, b: w.b, want: w.want, source: "you" }));
      wishes.forEach((w) => { if (!b.adjacency.some((x) => x.a === w.a && x.b === w.b)) b.adjacency.push(w); });
    }
    if (Array.isArray(out.understood)) b.understood = out.understood.slice(0, 12).map((x) => String(x).slice(0, 80));
    return { brief: b, source: "Qwen" };
  }
  /* The model chooses actions from a fixed list (a JSON schema, like function calling). Each action is turned
   * into one of the editor's own commands, run by the built-in command engine, and the editor then checks
   * the result with the plan engine before keeping it. Only room names, types and sizes are sent. */
  const clean = (v) => String(v ?? "").replace(/[.;\n]+/g, " ").trim().slice(0, 40);
  function actionToCommand(a) {
    if (!a || typeof a !== "object") return null;
    const room = clean(a.room), target = clean(a.target), amount = Number.isFinite(a.amountFt) ? Math.round(clamp(a.amountFt, 1, 60)) : 4;
    switch (a.action) {
      case "add_room": return a.roomType ? `add a ${clean(a.roomType)}${target ? ` next to ${target}` : ""}` : null;
      case "remove_room": return room && `remove ${room}`;
      case "resize_room": return room && ["bigger", "smaller", "wider", "narrower", "longer", "shorter"].includes(a.direction) && `make ${room} ${a.direction} by ${amount} ft`;
      case "move_room": return room && ["north", "south", "east", "west"].includes(a.direction) && `move ${room} ${a.direction} ${amount} ft`;
      case "move_next_to": return room && target && `move ${room} next to ${target}`;
      case "swap_rooms": return room && target && `swap ${room} and ${target}`;
      case "rename_room": return room && a.newName && `rename ${room} to ${clean(a.newName)}`;
      case "rotate_room": return room && `rotate ${room}`;
      case "furnish": return `furnish ${room || "everything"}`;
      case "add_opening": return room && ["door", "window", "archway", "main entrance"].includes(a.openingKind) && `add a ${a.openingKind} to ${room}${["north", "south", "east", "west"].includes(a.side) ? ` on the ${a.side} side` : ""}`;
      case "add_door_between": return room && target && `add a door between ${room} and ${target}`;
      case "lock_room": return room && `lock ${room}`;
      case "fix_all": return "fix all problems";
      case "check": return "check";
      case "cost": return "how much will it cost";
      default: return null;
    }
  }
  const planSummary = (project) => project.rooms.map((r) => ({ name: r.name, type: C.subtypeOf(r).label, x: r.x * FT, y: r.y * FT, w: r.w * FT, h: r.h * FT }));
  async function command(text, api) {
    const out = await remote("command", { text: String(text).slice(0, 500), plan: planSummary(api.project) });
    let commands = Array.isArray(out?.actions) ? out.actions.slice(0, 8).map(actionToCommand).filter(Boolean) : [];
    if (!commands.length && Array.isArray(out?.commands)) commands = out.commands.filter((c) => typeof c === "string" && c.trim()).slice(0, 8).map((c) => c.replace(/[.;]+/g, " ").slice(0, 200)); // older server
    const res = runCommands(commands.length ? commands.join(". ") : text, api);
    return { ...res, source: commands.length ? "Qwen" : "built-in", commands };
  }
  // Ask the model for repair ideas; each idea comes back as editor commands for the editor to test
  async function repairIdeas(failing, project) {
    const out = await remote("repair", {
      rule: failing.map((r) => ({ id: r.id, name: r.name, detail: r.detail, items: (r.items || []).slice(0, 6).map((i) => i.text) })),
      rooms: planSummary(project), plot: { width: project.requirements.width, length: project.requirements.length },
    });
    if (!Array.isArray(out?.ideas)) return [];
    return out.ideas.slice(0, 3).map((i) => ({ why: String(i?.why || "").slice(0, 200), commands: (Array.isArray(i?.actions) ? i.actions : []).slice(0, 6).map(actionToCommand).filter(Boolean) })).filter((i) => i.commands.length);
  }
  async function explainRemote(rule, project) {
    const local = explain(rule, project);
    const out = await remote("explain", { rule: { id: rule.id, name: rule.name, detail: rule.detail, items: (rule.items || []).slice(0, 8).map((i) => i.text) }, rooms: project.rooms.map((r) => ({ name: r.name, type: C.subtypeOf(r).label, w: r.w * FT, h: r.h * FT })) });
    if (out && typeof out.text === "string" && out.text.trim()) return { ...local, text: out.text.slice(0, 600), source: "Qwen" };
    return local;
  }
  async function renderStyle(payload) {
    if (!endpoint()) return { error: "Connect an AI image service to enable style renders (see README)." };
    const out = await remote("render", payload);
    return out?.image ? { image: out.image } : { error: out?.error || "The AI service didn’t return an image." };
  }

  window.BPAI = { parseWishes, wishResult, wishLabel, actionToCommand, repairIdeas, parseBrief, understand, generate, solve, runCommands, command, findRoom, findSubtype, explain: explainRemote, explainLocal: explain, estimateCost, RATES, renderStyle, hasRemote: () => Boolean(endpoint()), VARIANTS };
})();
