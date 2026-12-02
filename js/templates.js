/* Blueprint Designer – template library.
 *
 * Each template is structured data, not a picture:
 *   size      footprint in grid cells [width, depth] (1 cell = 2 ft), drawn with the main entrance on the south (bottom) side
 *   rooms     [key, subtype, x, y, w, h, name?]  – cells, relative to the footprint's top-left corner
 *   doors     [keyA, keyB, kind?, width?]       – a door (or "opening" = archway) centred on the wall the two rooms share
 *   entrance  [key, side]                       – the main entrance, centred on that wall (must be an outside wall)
 *   extra     [key, kind, side]                 – other outside openings, e.g. a garage door
 * Windows are added automatically on outside walls, and furniture is placed by the plan engine.
 *
 * These are CONCEPTUAL starting layouts for early planning. They are not certified,
 * engineered or checked against any building code.
 */
(() => {
  "use strict";
  const C = window.BPCatalog, K = window.BPCore;
  if (!C || !K) return;
  const FT = K.FT;

  const TEMPLATES = [
    {
      id: "compact-studio", title: "Compact Studio", tag: "COMPACT", beds: 0, baths: 1,
      tags: ["compact", "starter"],
      blurb: "One bright room for living and sleeping, a kitchenette behind an archway, a shower room and a storage room.",
      size: [12, 10],
      rooms: [["studio", "studio-room", 0, 0, 8, 10, "Living & sleeping"], ["kit", "kitchenette", 8, 0, 4, 4], ["bath", "shower-room", 8, 4, 4, 3], ["store", "storage", 8, 7, 4, 3]],
      doors: [["studio", "kit", "opening"], ["studio", "bath"], ["studio", "store"]],
      entrance: ["studio", "bottom"],
    },
    {
      id: "one-bed-starter", title: "One-Bedroom Starter", tag: "FIRST HOME", beds: 1, baths: 1,
      tags: ["starter", "compact"],
      blurb: "A short hall keeps the bedroom and bathroom away from the living room. Laundry sits off the kitchen.",
      size: [14, 12],
      rooms: [["bed", "bedroom", 0, 0, 7, 6], ["hall", "hallway", 7, 0, 2, 6], ["bath", "full-bath", 9, 0, 5, 4], ["laundry", "laundry", 9, 4, 5, 2],
        ["living", "living-room", 0, 6, 9, 6], ["kitchen", "kitchen", 9, 6, 5, 6]],
      doors: [["bed", "hall"], ["bath", "hall"], ["hall", "living"], ["living", "kitchen", "opening"], ["laundry", "kitchen"]],
      entrance: ["living", "bottom"],
    },
    {
      id: "two-bed-single", title: "Two-Bedroom Single-Storey", tag: "ROOM TO GROW", beds: 2, baths: 1,
      tags: ["family", "starter"],
      blurb: "Bedrooms and bathroom along the back off one straight hallway. Living room, kitchen and dining room across the front.",
      size: [18, 14],
      rooms: [["bed1", "master-bedroom", 0, 0, 7, 6, "Main bedroom"], ["bath", "full-bath", 7, 0, 4, 6], ["bed2", "bedroom", 11, 0, 7, 6, "Bedroom 2"],
        ["hall", "hallway", 0, 6, 18, 2], ["living", "living-room", 0, 8, 9, 6], ["kitchen", "kitchen", 9, 8, 4, 6], ["dining", "dining-room", 13, 8, 5, 6]],
      doors: [["bed1", "hall"], ["bath", "hall"], ["bed2", "hall"], ["hall", "living"], ["living", "kitchen", "opening"], ["kitchen", "dining", "opening"]],
      entrance: ["living", "bottom"],
    },
    {
      id: "three-bed-family", title: "Three-Bedroom Family Home", tag: "FAMILY", beds: 3, baths: 2,
      tags: ["family"],
      blurb: "Main suite with an en-suite and walk-in closet, two more bedrooms and a family bathroom off the hall, open kitchen and dining room.",
      size: [22, 18],
      rooms: [["master", "master-bedroom", 0, 0, 8, 7, "Main bedroom"], ["ensuite", "ensuite", 8, 0, 4, 4], ["wic", "walk-in-closet", 8, 4, 4, 3],
        ["bath", "full-bath", 12, 0, 4, 7], ["bed2", "bedroom", 16, 0, 6, 7, "Bedroom 2"], ["hall", "hallway", 0, 7, 22, 2],
        ["living", "living-room", 0, 9, 8, 9], ["kitchen", "kitchen", 8, 9, 8, 5], ["dining", "dining-room", 8, 14, 8, 4],
        ["bed3", "bedroom", 16, 9, 6, 6, "Bedroom 3"], ["laundry", "laundry", 16, 15, 6, 3]],
      doors: [["master", "hall"], ["ensuite", "master"], ["wic", "master"], ["bath", "hall"], ["bed2", "hall"], ["bed3", "hall"],
        ["hall", "living"], ["hall", "kitchen", "opening"], ["living", "dining", "opening"], ["kitchen", "dining", "opening"], ["laundry", "dining"]],
      entrance: ["living", "bottom"],
    },
    {
      id: "open-great-room", title: "Open-Plan Great Room", tag: "OPEN PLAN", beds: 2, baths: 1,
      tags: ["open", "family"],
      blurb: "One large great room joined to an island kitchen by a wide archway. Bedrooms, bathroom and laundry sit behind a hallway.",
      size: [20, 16],
      rooms: [["master", "master-bedroom", 0, 0, 7, 6, "Main bedroom"], ["bath", "full-bath", 7, 0, 4, 6], ["bed2", "bedroom", 11, 0, 6, 6, "Bedroom 2"],
        ["laundry", "laundry", 17, 0, 3, 6], ["hall", "hallway", 0, 6, 20, 2], ["great", "great-room", 0, 8, 13, 8], ["kitchen", "island-kitchen", 13, 8, 7, 8]],
      doors: [["master", "hall"], ["bath", "hall"], ["bed2", "hall"], ["laundry", "hall"], ["hall", "great", "opening", 8], ["great", "kitchen", "opening", 10]],
      entrance: ["great", "bottom"],
    },
    {
      id: "split-bedroom", title: "Split-Bedroom Layout", tag: "PRIVACY", beds: 3, baths: 2,
      tags: ["split", "family"],
      blurb: "The main suite sits at one end and the other bedrooms at the far end, with the living areas in between.",
      size: [27, 14],
      rooms: [["ensuite", "ensuite", 0, 0, 4, 6], ["wic", "walk-in-closet", 4, 0, 4, 6], ["master", "master-bedroom", 0, 6, 8, 8, "Main bedroom"],
        ["kitchen", "kitchen", 8, 0, 6, 6], ["dining", "dining-room", 14, 0, 5, 6], ["great", "great-room", 8, 6, 11, 8],
        ["hall", "hallway", 19, 0, 2, 14], ["bed2", "bedroom", 21, 0, 6, 5, "Bedroom 2"], ["bath", "full-bath", 21, 5, 6, 4], ["bed3", "bedroom", 21, 9, 6, 5, "Bedroom 3"]],
      doors: [["ensuite", "master"], ["wic", "master"], ["master", "great"], ["kitchen", "great", "opening"], ["kitchen", "dining", "opening"],
        ["hall", "great"], ["hall", "dining"], ["bed2", "hall"], ["bath", "hall"], ["bed3", "hall"]],
      entrance: ["great", "bottom"],
    },
    {
      id: "narrow-urban", title: "Narrow Urban Plot", tag: "NARROW LOT", beds: 2, baths: 1,
      tags: ["narrow", "compact"],
      blurb: "Only 18 ft wide. Rooms are lined up front to back along a side hall, with the living room at the entrance end.",
      size: [9, 28],
      rooms: [["master", "master-bedroom", 0, 0, 9, 6, "Main bedroom"], ["hall", "hallway", 0, 6, 2, 16], ["bed2", "bedroom", 2, 6, 7, 5, "Bedroom 2"],
        ["bath", "full-bath", 2, 11, 7, 3], ["dining", "dining-room", 2, 14, 7, 4], ["kitchen", "kitchen", 2, 18, 7, 4], ["living", "living-room", 0, 22, 9, 6]],
      doors: [["master", "hall"], ["bed2", "hall"], ["bath", "hall"], ["dining", "hall"], ["kitchen", "dining", "opening"], ["kitchen", "living", "opening"], ["hall", "living"]],
      entrance: ["living", "bottom"],
    },
    {
      id: "courtyard", title: "Courtyard Home", tag: "COURTYARD", beds: 2, baths: 1,
      tags: ["courtyard", "office", "family"],
      blurb: "A U-shaped home around a private courtyard. Two galleries lead to the bedroom wing and the work wing.",
      size: [24, 18],
      rooms: [["master", "master-bedroom", 0, 0, 7, 7, "Main bedroom"], ["bath", "full-bath", 0, 7, 7, 4], ["gal1", "hallway", 7, 0, 2, 11, "West gallery"],
        ["court", "courtyard", 9, 0, 6, 11], ["gal2", "hallway", 15, 0, 2, 11, "East gallery"], ["bed2", "bedroom", 17, 0, 7, 6, "Bedroom 2"],
        ["office", "home-office", 17, 6, 7, 5], ["living", "living-room", 0, 11, 10, 7], ["foyer", "foyer", 10, 11, 4, 7], ["kitchen", "island-kitchen", 14, 11, 10, 7]],
      doors: [["master", "gal1"], ["bath", "gal1"], ["gal1", "living"], ["foyer", "court"], ["living", "foyer", "opening"], ["foyer", "kitchen", "opening"],
        ["gal2", "kitchen"], ["bed2", "gal2"], ["office", "gal2"]],
      entrance: ["foyer", "bottom"],
    },
    {
      id: "l-shaped", title: "L-Shaped Home", tag: "L-SHAPE", beds: 2, baths: 1,
      tags: ["l-shape", "family"],
      blurb: "Bedrooms in one wing and the living areas in the other. A patio fills the corner of the L, off the dining room.",
      size: [22, 18],
      rooms: [["master", "master-bedroom", 0, 0, 7, 6, "Main bedroom"], ["bath", "full-bath", 0, 6, 7, 4], ["hall", "hallway", 7, 0, 2, 10],
        ["bed2", "bedroom", 9, 0, 5, 6, "Bedroom 2"], ["laundry", "laundry", 9, 6, 5, 4], ["patio", "patio", 14, 4, 8, 6],
        ["living", "living-room", 0, 10, 9, 8], ["kitchen", "kitchen", 9, 10, 6, 8], ["dining", "dining-room", 15, 10, 7, 8]],
      doors: [["master", "hall"], ["bath", "hall"], ["bed2", "hall"], ["laundry", "hall"], ["hall", "living"], ["living", "kitchen", "opening"],
        ["kitchen", "dining", "opening"], ["dining", "patio"]],
      entrance: ["living", "bottom"],
    },
    {
      id: "guest-suite", title: "Guest-Suite Layout", tag: "GUEST SUITE", beds: 3, baths: 3,
      tags: ["guest", "family"],
      blurb: "A self-contained guest bedroom with its own en-suite at the end of the hall, away from the family bedrooms.",
      size: [24, 16],
      rooms: [["master", "master-bedroom", 0, 0, 8, 6, "Main bedroom"], ["ensuite", "ensuite", 8, 0, 4, 6], ["bath", "full-bath", 12, 0, 3, 6],
        ["bed2", "bedroom", 15, 0, 9, 6, "Bedroom 2"], ["hall", "hallway", 0, 6, 17, 2], ["living", "living-room", 0, 8, 9, 8],
        ["kitchen", "island-kitchen", 9, 8, 8, 8], ["guest", "guest-bedroom", 17, 6, 7, 6, "Guest suite"], ["gensuite", "ensuite", 17, 12, 7, 4, "Guest en-suite"]],
      doors: [["master", "hall"], ["ensuite", "master"], ["bath", "hall"], ["bed2", "hall"], ["guest", "hall"], ["gensuite", "guest"],
        ["hall", "living", "opening"], ["living", "kitchen", "opening"]],
      entrance: ["living", "bottom"],
    },
    {
      id: "home-office", title: "Home with a Dedicated Office", tag: "WORK FROM HOME", beds: 2, baths: 1,
      tags: ["office", "family"],
      blurb: "The office opens off the entry foyer, so visitors never pass the bedrooms. Living and dining share one room.",
      size: [20, 17],
      rooms: [["master", "master-bedroom", 0, 0, 7, 6, "Main bedroom"], ["bath", "full-bath", 7, 0, 4, 6], ["bed2", "bedroom", 11, 0, 5, 6, "Bedroom 2"],
        ["kitchen", "galley-kitchen", 16, 0, 4, 6], ["hall", "hallway", 0, 6, 20, 2], ["office", "home-office", 0, 8, 6, 9],
        ["foyer", "foyer", 6, 8, 4, 9], ["living", "great-room", 10, 8, 10, 9, "Living & dining"]],
      doors: [["master", "hall"], ["bath", "hall"], ["bed2", "hall"], ["kitchen", "hall"], ["foyer", "hall"], ["office", "foyer"],
        ["foyer", "living", "opening"], ["hall", "living", "opening"]],
      entrance: ["foyer", "bottom"],
    },
    {
      id: "accessible", title: "Accessible Single-Storey", tag: "STEP-FREE INTENT", beds: 2, baths: 1,
      tags: ["accessible", "family"],
      blurb: "Everything on one level, a 6 ft hallway, 3.5 ft doors, a large bathroom and wide archways between living spaces. This is the design intent only, not certified to any accessibility standard.",
      size: [24, 18], doorWidth: 3.5,
      rooms: [["master", "master-bedroom", 0, 0, 8, 7, "Main bedroom"], ["bath", "full-bath", 8, 0, 5, 7, "Large bathroom"], ["bed2", "bedroom", 13, 0, 7, 7, "Bedroom 2"],
        ["laundry", "laundry", 20, 0, 4, 7], ["hall", "hallway", 0, 7, 24, 3, "Wide hallway"], ["living", "living-room", 0, 10, 10, 8],
        ["kitchen", "kitchen", 10, 10, 8, 8], ["dining", "dining-room", 18, 10, 6, 8]],
      doors: [["master", "hall"], ["bath", "hall"], ["bed2", "hall"], ["laundry", "hall"], ["hall", "living", "opening", 8],
        ["living", "kitchen", "opening", 8], ["kitchen", "dining", "opening", 8]],
      entrance: ["living", "bottom"],
    },
    {
      id: "garage-family", title: "Family Home with Garage", tag: "WITH GARAGE", beds: 3, baths: 2,
      tags: ["garage", "family"],
      blurb: "A double garage leads into a mudroom, so you enter straight from the car. Three bedrooms sit across the back.",
      size: [28, 18],
      rooms: [["master", "master-bedroom", 0, 0, 8, 6, "Main bedroom"], ["ensuite", "ensuite", 8, 0, 4, 6], ["bed2", "bedroom", 12, 0, 6, 6, "Bedroom 2"],
        ["bath", "full-bath", 18, 0, 4, 6], ["bed3", "bedroom", 22, 0, 6, 6, "Bedroom 3"], ["hall", "hallway", 0, 6, 28, 2],
        ["garage", "double-garage", 0, 8, 10, 10], ["mud", "mudroom", 10, 8, 3, 5], ["store", "storage", 10, 13, 3, 5],
        ["living", "living-room", 13, 8, 8, 10], ["kitchen", "kitchen", 21, 8, 7, 6], ["dining", "dining-room", 21, 14, 7, 4]],
      doors: [["master", "hall"], ["ensuite", "master"], ["bed2", "hall"], ["bath", "hall"], ["bed3", "hall"], ["mud", "garage"], ["mud", "hall"],
        ["store", "living"], ["hall", "living"], ["living", "kitchen", "opening"], ["kitchen", "dining", "opening"]],
      entrance: ["living", "bottom"],
      extra: [["garage", "garage-door", "bottom"]],
    },
  ];

  const footprintFt = (t) => ({ width: t.size[0] * FT, length: t.size[1] * FT });
  const builtArea = (t) => t.rooms.reduce((s, r) => s + (C.SUBTYPES[r[1]].outdoor ? 0 : r[4] * r[5] * K.CELL_AREA), 0);

  // Turn a template into editable rooms on the given plot. Returns { fits, need, rooms, furniture, project, rules }.
  function instantiate(t, requirements, plot = {}) {
    const req = { ...requirements };
    const cols = Math.floor(req.width / FT), rows = Math.floor(req.length / FT);
    const build = K.buildableRect(plot, cols, rows);
    const [w, h] = t.size;
    const need = footprintFt(t);
    const fits = w <= build.w && h <= build.h;
    if (!fits) return { fits, need, rooms: [], furniture: [] };
    const slackY = build.h - h;
    const ox = build.x + Math.floor((build.w - w) / 2);
    const oy = build.y + slackY - Math.min(Math.floor(slackY / 2), 3); // a small strip in front of the entrance, the rest behind
    const byKey = {};
    const rooms = t.rooms.map(([key, sub, x, y, rw, rh, name]) => {
      const room = K.makeRoom(sub, ox + x, oy + y, rw, rh, name);
      byKey[key] = room;
      return room;
    });
    // number repeated default names ("Bedroom", "Bedroom 2", …)
    const seen = {};
    rooms.forEach((r) => { seen[r.name] = (seen[r.name] || 0) + 1; if (seen[r.name] > 1) r.name = `${r.name} ${seen[r.name]}`; });
    (t.doors || []).forEach(([a, b, kind = "door", width]) => K.doorBetween(byKey[a], byKey[b], kind, width ?? (kind === "door" ? t.doorWidth || 3 : null)));
    if (t.entrance) { const [key, side] = t.entrance; K.addOpening(byKey[key], "entrance", side, null, Math.max(3.5, t.doorWidth || 0)); }
    (t.extra || []).forEach(([key, kind, side]) => K.addOpening(byKey[key], kind, side));
    K.addMissingWindows(rooms);
    const furniture = rooms.flatMap((r) => K.furnishRoom(r, rooms));
    const project = { requirements: req, plot: K.plotDefaults(plot), rooms, furniture };
    return { fits, need, rooms, furniture, project, rules: K.validate(project) };
  }

  // Rank templates for a brief: bedroom match first, then bathrooms, garage, outdoor space and plot shape
  function recommend(req) {
    const beds = Number(req.bedrooms) || 1, baths = Number(req.bathrooms) || 1;
    const cols = Math.floor(req.width / FT), rows = Math.floor(req.length / FT);
    return TEMPLATES.map((t) => {
      const fits = t.size[0] <= cols && t.size[1] <= rows;
      let score = fits ? 100 : 0;
      score -= Math.abs((t.beds || 0) - beds) * 18 + (t.beds === 0 && beds === 1 ? -8 : 0);
      score -= Math.abs(t.baths - baths) * 5;
      if (req.parking) score += t.tags.includes("garage") ? 12 : 0; else if (t.tags.includes("garage")) score -= 6;
      if (req.balcony && t.rooms.some((r) => C.SUBTYPES[r[1]].outdoor)) score += 4;
      if (req.width <= 26 && t.tags.includes("narrow")) score += 25;
      // prefer templates that use the plot well without being cramped
      if (fits) score += Math.min(10, (t.size[0] * t.size[1]) / (cols * rows) * 20);
      return { template: t, fits, score };
    }).sort((a, b) => b.score - a.score);
  }

  window.BPTemplates = { TEMPLATES, instantiate, recommend, footprintFt, builtArea };
})();
