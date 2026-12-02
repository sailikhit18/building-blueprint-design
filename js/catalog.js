/* Blueprint Designer – room and furniture catalog.
 * Rooms are measured in grid cells (1 cell = 2 ft). Furniture is measured in feet.
 */
(() => {
  "use strict";

  /* ---------- minimum room sizes (used by design check C) ----------
   * Edit this table to change the minimums – every room type reads its minimum area and width from here.
   *
   * Rows marked NBC come from the National Building Code of India 2016 (Part 3/4, minimum sizes of
   * building components), entered in metric exactly as the code states them and converted to feet below:
   *   habitable room 9.5 m², width 2.4 m · kitchen 5.0 m², width 1.8 m · bathroom 1.8 m², width 1.2 m
   *   water closet (WC) 1.1 m², width 0.9 m · combined bath + WC 2.8 m², width 1.2 m
   * Not modelled: the code's 7.5 m² allowance for the second room of a two-room unit, ceiling heights,
   * ventilation areas, and any state or city bye-law that changes these values. Check the exact document
   * your course or authority uses. Passing check C is NOT building-code approval of the whole plan.
   *
   * Rows marked "app" are this app's own planning defaults (sq ft / ft) for spaces the code above doesn't size.
   */
  const NBC = "NBC 2016";
  const HABITABLE = { m2: 9.5, m: 2.4, source: NBC, rule: "habitable room" };
  const KITCHEN = { m2: 5.0, m: 1.8, source: NBC, rule: "kitchen" };
  const BATH_WC = { m2: 2.8, m: 1.2, source: NBC, rule: "combined bath and WC" };
  const WC = { m2: 1.1, m: 0.9, source: NBC, rule: "water closet" };
  const app = (sqft, ft) => ({ sqft, ft, source: "app default" });
  const ROOM_MINIMUMS = {
    "master-bedroom": HABITABLE, bedroom: HABITABLE, "kids-bedroom": HABITABLE, "guest-bedroom": HABITABLE, nursery: HABITABLE,
    "living-room": HABITABLE, "great-room": HABITABLE, "family-room": HABITABLE, den: HABITABLE, "studio-room": HABITABLE,
    "dining-room": HABITABLE, "home-office": HABITABLE, study: HABITABLE, library: HABITABLE,
    "home-gym": HABITABLE, "media-room": HABITABLE, playroom: HABITABLE,
    kitchen: KITCHEN, "galley-kitchen": KITCHEN, "island-kitchen": KITCHEN, kitchenette: KITCHEN,
    "full-bath": BATH_WC, ensuite: BATH_WC, "shower-room": BATH_WC, "half-bath": WC,
    "breakfast-nook": app(50, 6), laundry: app(30, 4), pantry: app(20, 4), storage: app(20, 4), "walk-in-closet": app(30, 4), mudroom: app(30, 4),
    hallway: app(0, 3.5), foyer: app(30, 5), staircase: app(36, 3),
    balcony: app(25, 4), patio: app(60, 6), deck: app(60, 6), porch: app(30, 5), garden: app(0, 0), courtyard: app(64, 8),
    "single-garage": app(200, 10), "double-garage": app(380, 18), carport: app(160, 10),
  };
  const SQFT_PER_M2 = 10.7639, FT_PER_M = 3.28084;
  // { area (sq ft), width (ft), source, label shown in the checks }
  function minimumFor(id) {
    const m = ROOM_MINIMUMS[id] || app(0, 0);
    if (m.m2 != null) return { area: Math.round(m.m2 * SQFT_PER_M2 * 10) / 10, width: Math.round(m.m * FT_PER_M * 10) / 10, source: m.source, label: `${m.m2.toFixed(1)} m² and ${m.m.toFixed(1)} m wide (${m.source}, ${m.rule})` };
    return { area: m.sqft, width: m.ft, source: m.source, label: `${m.sqft} sq ft and ${m.ft} ft wide (${m.source})` };
  }

  // size in cells (1 cell = 2 ft), minWidth in ft. Habitable rooms get a window automatically.
  const ROOM_CATEGORIES = [
    { id: "bedroom", label: "Bedroom", icon: "▤", hint: "Rest & recharge", subtypes: [
      { id: "master-bedroom", label: "Master bedroom", size: [7, 7], habitable: true },
      { id: "bedroom", label: "Bedroom", size: [6, 6], habitable: true },
      { id: "kids-bedroom", label: "Kids’ bedroom", size: [5, 6], habitable: true },
      { id: "guest-bedroom", label: "Guest bedroom", size: [6, 5], habitable: true },
      { id: "nursery", label: "Nursery", size: [5, 5], habitable: true },
    ] },
    { id: "bathroom", label: "Bathroom", icon: "◍", hint: "A moment to yourself", subtypes: [
      { id: "full-bath", label: "Full bathroom", size: [4, 4] },
      { id: "ensuite", label: "En-suite bathroom", size: [4, 5] },
      { id: "half-bath", label: "Half bath (WC)", size: [2, 3] },
      { id: "shower-room", label: "Shower room", size: [3, 3] },
    ] },
    { id: "kitchen", label: "Kitchen", icon: "◌", hint: "Gather & make", subtypes: [
      { id: "kitchen", label: "Kitchen", size: [5, 5] },
      { id: "galley-kitchen", label: "Galley kitchen", size: [4, 6] },
      { id: "island-kitchen", label: "Island kitchen", size: [6, 6] },
      { id: "kitchenette", label: "Kitchenette", size: [3, 4] },
    ] },
    { id: "living", label: "Living", icon: "⌂", hint: "Relax together", subtypes: [
      { id: "living-room", label: "Living room", size: [8, 6], habitable: true },
      { id: "great-room", label: "Great room", size: [10, 7], habitable: true },
      { id: "family-room", label: "Family room", size: [7, 6], habitable: true },
      { id: "den", label: "Den", size: [5, 5], habitable: true },
      { id: "studio-room", label: "Studio living & sleeping", size: [8, 9], habitable: true },
    ] },
    { id: "dining", label: "Dining", icon: "◫", hint: "Share a meal", subtypes: [
      { id: "dining-room", label: "Dining room", size: [6, 5], habitable: true },
      { id: "breakfast-nook", label: "Breakfast nook", size: [4, 4], habitable: true },
    ] },
    { id: "work", label: "Work & study", icon: "✎", hint: "Focus time", subtypes: [
      { id: "home-office", label: "Home office", size: [5, 5], habitable: true },
      { id: "study", label: "Study", size: [4, 5], habitable: true },
      { id: "library", label: "Library", size: [6, 5], habitable: true },
    ] },
    { id: "utility", label: "Utility", icon: "⚙", hint: "Behind the scenes", subtypes: [
      { id: "laundry", label: "Laundry room", size: [3, 4] },
      { id: "pantry", label: "Pantry", size: [3, 3] },
      { id: "storage", label: "Storage room", size: [3, 3] },
      { id: "walk-in-closet", label: "Walk-in closet", size: [3, 4] },
      { id: "mudroom", label: "Mudroom", size: [3, 4] },
    ] },
    { id: "circulation", label: "Circulation", icon: "⇆", hint: "Getting around", subtypes: [
      { id: "hallway", label: "Hallway", size: [8, 2] },
      { id: "foyer", label: "Entry foyer", size: [4, 4] },
      { id: "staircase", label: "Staircase", size: [2, 6] },
    ] },
    { id: "leisure", label: "Leisure", icon: "♪", hint: "Play & unwind", subtypes: [
      { id: "home-gym", label: "Home gym", size: [5, 5], habitable: true },
      { id: "media-room", label: "Media room", size: [6, 6], habitable: true },
      { id: "playroom", label: "Playroom", size: [5, 5], habitable: true },
    ] },
    { id: "outdoor", label: "Outdoor", icon: "▱", hint: "Step outside", outdoor: true, subtypes: [
      { id: "balcony", label: "Balcony", size: [5, 3] },
      { id: "patio", label: "Patio", size: [6, 4] },
      { id: "deck", label: "Deck", size: [6, 4] },
      { id: "porch", label: "Front porch", size: [5, 3] },
      { id: "garden", label: "Garden", size: [8, 6] },
      { id: "courtyard", label: "Courtyard", size: [6, 6] },
    ] },
    { id: "garage", label: "Garage", icon: "⌑", hint: "Space for your car", subtypes: [
      { id: "single-garage", label: "Single garage", size: [6, 10] },
      { id: "double-garage", label: "Double garage", size: [10, 10] },
      { id: "carport", label: "Carport", size: [5, 9] },
    ] },
  ];

  const SUBTYPES = {};
  ROOM_CATEGORIES.forEach((cat) => cat.subtypes.forEach((s) => {
    const m = minimumFor(s.id);
    s.minArea = m.area; s.minWidth = m.width; s.minSource = m.source; s.minLabel = m.label;
    // default sizes (cells) always meet the minimum, so a newly added room passes check C
    const cell = 2, need = Math.ceil(m.width / cell);
    let [w, h] = s.size;
    if (w <= h) w = Math.max(w, need); else h = Math.max(h, need);
    w = Math.max(w, Math.min(need, w)); h = Math.max(h, Math.min(need, h));
    while (w * h * cell * cell < m.area) { if (w <= h) w++; else h++; }
    s.size = [w, h];
    SUBTYPES[s.id] = { ...s, category: cat.id, outdoor: Boolean(cat.outdoor) };
  }));
  // Rooms you may only reach through another private room (e.g. an en-suite through its bedroom)
  const PRIVATE_CATEGORIES = ["bedroom", "bathroom"];
  const ATTACHED_SUBTYPES = ["ensuite", "walk-in-closet"];

  // Old projects used simple types; map them to a sub-type
  const LEGACY_TYPE = { living: "living-room", kitchen: "kitchen", bedroom: "bedroom", bathroom: "full-bath", balcony: "balcony", parking: "carport" };

  const subtypeOf = (room) => SUBTYPES[room.subtype] || SUBTYPES[LEGACY_TYPE[room.type]] || SUBTYPES.bedroom;
  const categoryOf = (room) => subtypeOf(room).category;

  /* Furniture – sizes in feet (w = along the wall it backs onto, d = depth) */
  const FURNITURE = [
    { id: "king-bed", label: "King bed", w: 6.5, d: 7, h: 2, group: "Bedroom", icon: "▭" },
    { id: "queen-bed", label: "Queen bed", w: 5, d: 7, h: 2, group: "Bedroom", icon: "▭" },
    { id: "single-bed", label: "Single bed", w: 3.5, d: 6.5, h: 2, group: "Bedroom", icon: "▭" },
    { id: "crib", label: "Crib", w: 2.5, d: 4.5, h: 3, group: "Bedroom", icon: "▭" },
    { id: "nightstand", label: "Nightstand", w: 1.5, d: 1.5, h: 2, group: "Bedroom", icon: "▪" },
    { id: "wardrobe", label: "Hinged wardrobe", w: 4, d: 2, h: 7, group: "Bedroom", icon: "▥" },
    { id: "dresser", label: "Dresser", w: 4, d: 1.5, h: 3, group: "Bedroom", icon: "▥" },
    { id: "sofa", label: "3-seater sofa", w: 7, d: 3, h: 2.5, group: "Living", icon: "▬" },
    { id: "armchair", label: "Armchair", w: 3, d: 3, h: 2.5, group: "Living", icon: "▪" },
    { id: "coffee-table", label: "Coffee table", w: 4, d: 2, h: 1.5, group: "Living", icon: "▫" },
    { id: "tv-unit", label: "TV unit", w: 5, d: 1.5, h: 2, group: "Living", icon: "▬" },
    { id: "bookshelf", label: "Bookshelf", w: 3, d: 1, h: 6, group: "Living", icon: "▥" },
    { id: "dining-4", label: "Dining table (4)", w: 5, d: 6, h: 2.5, group: "Dining", icon: "◫" },
    { id: "dining-6", label: "Dining table (6)", w: 6, d: 7.5, h: 2.5, group: "Dining", icon: "◫" },
    { id: "counter", label: "Straight counter", w: 8, d: 2, h: 3, group: "Kitchen", icon: "▬" },
    { id: "island", label: "Island counter", w: 6, d: 3, h: 3, group: "Kitchen", icon: "▭" },
    { id: "fridge", label: "Refrigerator", w: 3, d: 2.5, h: 6, group: "Kitchen", icon: "▯" },
    { id: "stove", label: "Stove / hob", w: 2.5, d: 2, h: 3, group: "Kitchen", icon: "▦" },
    { id: "toilet", label: "WC / toilet", w: 1.5, d: 2.5, h: 2.5, group: "Bathroom", icon: "◖" },
    { id: "vanity", label: "Vanity basin", w: 3, d: 1.75, h: 3, group: "Bathroom", icon: "▭" },
    { id: "shower", label: "Shower enclosure", w: 3, d: 3, h: 7, group: "Bathroom", icon: "▣" },
    { id: "bathtub", label: "Bathtub", w: 5, d: 2.5, h: 2, group: "Bathroom", icon: "▭" },
    { id: "washer", label: "Washer/dryer", w: 2.5, d: 2.5, h: 3, group: "Utility", icon: "◎" },
    { id: "shelves", label: "Shelving", w: 4, d: 1.5, h: 6, group: "Utility", icon: "▥" },
    { id: "desk", label: "Desk", w: 4, d: 2, h: 2.5, group: "Work", icon: "▬" },
    { id: "office-chair", label: "Desk chair", w: 2, d: 2, h: 3, group: "Work", icon: "▪" },
    { id: "treadmill", label: "Treadmill", w: 3, d: 6, h: 4, group: "Leisure", icon: "▭" },
    { id: "car", label: "Car", w: 6.5, d: 15, h: 5, group: "Garage", icon: "▭" },
    { id: "outdoor-table", label: "Outdoor table", w: 4, d: 4, h: 2.5, group: "Outdoor", icon: "◫" },
    { id: "lounger", label: "Sun lounger", w: 2.5, d: 6, h: 1.5, group: "Outdoor", icon: "▭" },
    {"id":"sectional","label":"L-shaped sectional","w":8,"d":6,"h":2.5,"group":"Living","icon":"▭"},
    {"id":"rug","label":"Area rug","w":6,"d":8,"h":0.05,"group":"Living","icon":"▭"},
    {"id":"sliding-wardrobe","label":"Sliding wardrobe","w":5,"d":2,"h":7,"group":"Bedroom","icon":"▭"},
    {"id":"study-set","label":"Study desk + chair","w":4,"d":4,"h":3,"group":"Bedroom","icon":"▭"},
    {"id":"l-counter","label":"L-shaped counter","w":8,"d":6,"h":3,"group":"Kitchen","icon":"▭"},
    {"id":"u-counter","label":"U-shaped counter","w":9,"d":7,"h":3,"group":"Kitchen","icon":"▭"},
    {"id":"sink","label":"Kitchen sink","w":3,"d":2,"h":3,"group":"Kitchen","icon":"▭"},
    { id: "plant", label: "Plant", w: 1.5, d: 1.5, h: 4, group: "Outdoor", icon: "✿" },
  ];
  const FURNITURE_BY_ID = Object.fromEntries(FURNITURE.map((f) => [f.id, f]));

  // Auto-furnish rules: where each item goes, relative to the wall opposite the door ("back" wall)
  const FURNISH = {
    "master-bedroom": [["king-bed", "back-center"], ["nightstand", "back-beside-left"], ["nightstand", "back-beside-right"], ["wardrobe", "front-left"], ["dresser", "front-right"]],
    bedroom: [["queen-bed", "back-center"], ["nightstand", "back-beside-left"], ["wardrobe", "front-left"]],
    "guest-bedroom": [["queen-bed", "back-center"], ["nightstand", "back-beside-right"], ["dresser", "front-left"]],
    "kids-bedroom": [["single-bed", "back-left"], ["desk", "back-right"], ["wardrobe", "front-left"]],
    nursery: [["crib", "back-center"], ["dresser", "front-left"], ["armchair", "front-right"]],
    "studio-room": [["queen-bed", "back-left"], ["nightstand", "back-beside-right"], ["sofa", "front-right"], ["coffee-table", "middle-right"], ["wardrobe", "side-left"]],
    courtyard: [["outdoor-table", "middle"], ["plant", "back-corner-left"], ["plant", "back-corner-right"]],
    "living-room": [["sofa", "back-center"], ["coffee-table", "middle"], ["tv-unit", "front-center"], ["armchair", "side-left"]],
    "great-room": [["sofa", "back-left"], ["coffee-table", "middle-left"], ["dining-6", "middle-right"], ["tv-unit", "front-left"], ["bookshelf", "back-right"]],
    "family-room": [["sofa", "back-center"], ["coffee-table", "middle"], ["tv-unit", "front-center"]],
    den: [["armchair", "back-left"], ["bookshelf", "back-right"], ["coffee-table", "middle"]],
    "dining-room": [["dining-6", "middle"], ["bookshelf", "back-right"]],
    "breakfast-nook": [["dining-4", "middle"]],
    kitchen: [["counter", "back-center"], ["fridge", "back-corner-right"], ["stove", "side-left"]],
    "galley-kitchen": [["counter", "back-center"], ["counter", "front-center"], ["fridge", "back-corner-right"]],
    "island-kitchen": [["counter", "back-center"], ["island", "middle"], ["fridge", "back-corner-right"]],
    kitchenette: [["counter", "back-center"], ["fridge", "back-corner-right"]],
    "full-bath": [["bathtub", "back-center"], ["toilet", "front-left"], ["vanity", "front-right"]],
    ensuite: [["shower", "back-corner-left"], ["toilet", "back-right"], ["vanity", "front-right"]],
    "half-bath": [["toilet", "back-center"], ["vanity", "front-left"]],
    "shower-room": [["shower", "back-corner-left"], ["toilet", "back-right"], ["vanity", "front-left"]],
    "home-office": [["desk", "back-center"], ["office-chair", "middle"], ["bookshelf", "side-left"]],
    study: [["desk", "back-center"], ["office-chair", "middle"], ["bookshelf", "front-left"]],
    library: [["bookshelf", "back-left"], ["bookshelf", "back-right"], ["armchair", "middle"]],
    laundry: [["washer", "back-left"], ["washer", "back-right"], ["shelves", "front-left"]],
    pantry: [["shelves", "back-center"]],
    storage: [["shelves", "back-left"], ["shelves", "back-right"]],
    "walk-in-closet": [["wardrobe", "back-center"], ["shelves", "front-left"]],
    mudroom: [["shelves", "back-center"]],
    "home-gym": [["treadmill", "back-left"], ["shelves", "front-right"]],
    "media-room": [["sofa", "back-center"], ["tv-unit", "front-center"], ["armchair", "side-left"]],
    playroom: [["shelves", "back-left"], ["coffee-table", "middle"]],
    patio: [["outdoor-table", "middle"], ["plant", "back-corner-left"]],
    deck: [["lounger", "back-left"], ["outdoor-table", "middle-right"]],
    balcony: [["plant", "back-corner-left"], ["armchair", "back-right"]],
    porch: [["plant", "back-corner-right"]],
    garden: [["plant", "back-corner-left"], ["plant", "back-corner-right"], ["outdoor-table", "middle"]],
    "single-garage": [["car", "middle"]],
    "double-garage": [["car", "middle-left"], ["car", "middle-right"]],
    carport: [["car", "middle"]],
  };

  const OPENING_TYPES = {
    door: { label: "Single door", width: 3 },
    "double-door": { label: "Double door", width: 6 },
    "sliding-door": { label: "Sliding door", width: 5 },
    entrance: { label: "Main entrance", width: 3.5 },
    window: { label: "Standard window", width: 4 },
    "bay-window": { label: "Bay window", width: 5 },
    opening: { label: "Open archway", width: 6 },
    "garage-door": { label: "Garage door", width: 9 },
  };

  window.BPCatalog = { ROOM_MINIMUMS, minimumFor, PRIVATE_CATEGORIES, ATTACHED_SUBTYPES, ROOM_CATEGORIES, SUBTYPES, LEGACY_TYPE, subtypeOf, categoryOf, FURNITURE, FURNITURE_BY_ID, FURNISH, OPENING_TYPES };
})();
