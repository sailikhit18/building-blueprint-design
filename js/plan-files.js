/* Shared plan graphics and offline file handling. */
(() => {
  "use strict";
  const K = window.BPCore, C = window.BPCatalog;
  const swingKinds = new Set(["door", "double-door", "entrance"]);
  const palette = { bedroom:"#e8e1ed", bathroom:"#deebea", kitchen:"#f0e7d6", living:"#e2ebdc", dining:"#efe6d3", work:"#e3e6f0", utility:"#ecebe3", circulation:"#f6f4ec", leisure:"#f1e3e3", outdoor:"#dce8d5", garage:"#e9e8df" };
  const escape = (value) => String(value).replace(/[&<>"']/g, (c) => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&apos;"})[c]);
  const theme = (blueprint) => blueprint
    ? {paper:"#102d4d", room:"#173c62", ink:"#c2e0fa", glass:"#80d5f8", fixture:"#235380"}
    : {paper:"#faf9f2", ink:"#52685d", glass:"#28748c", fixture:"#cec4ad"};

  function doorLeaves(o) {
    if (!swingKinds.has(o.kind)) return [];
    if (o.kind === "double-door") return [[0, 1, o.width / 2], [o.width, -1, o.width / 2]];
    return o.swing === "right" ? [[o.width, -1, o.width]] : [[0, 1, o.width]];
  }

  function swingNormal(o) {
    const inward = o.side === "bottom" || o.side === "left" ? -1 : 1;
    return o.kind === "double-door" && o.swing === "right" ? -inward : inward;
  }
  function fixtureCorners(f) {
    const radians = (f.angle || 0) * Math.PI / 180;
    const cos = Math.cos(radians), sin = Math.sin(radians);
    return [[-f.w,-f.h],[f.w,-f.h],[f.w,f.h],[-f.w,f.h]].map(([x,y]) =>
      [f.x + (f.w + x*cos-y*sin)/2, f.y + (f.h + x*sin+y*cos)/2]);
  }
  function swingSectors(room, o) {
    const {a, line, orient} = K.openingSegment(room,o);
    const normal = swingNormal(o);
    const point = (along, depth) => orient === "h" ? [a+along,line+depth*normal] : [line-depth*normal,a+along];
    return doorLeaves(o).map(([hinge, direction, radius]) => [
      point(hinge,0),
      ...Array.from({length:17}, (_,i) => point(hinge + direction*radius*Math.cos(i*Math.PI/32),radius*Math.sin(i*Math.PI/32)))
    ]);
  }
  function polygonsOverlap(a,b) {
    return [a,b].every((polygon) => polygon.every(([x,y],i) => {
      const [nextX,nextY] = polygon[(i+1)%polygon.length];
      const project = ([px,py]) => px*(nextY-y)-py*(nextX-x);
      const p = a.map(project), q = b.map(project);
      return Math.min(Math.max(...p),Math.max(...q))-Math.max(Math.min(...p),Math.min(...q)) > 1e-7;
    }));
  }
  function secondOpinion(project) {
    const rooms = project.rooms;
    const fixtures = project.furniture.filter((f) => f.kind !== "rug").map((f) => [f,fixtureCorners(f)]);
    const collisions = [], windows = [], privacy = [];
    const item = (room, text, fixture) => ({room:room.id,text,bad:true,fixture});
    for (const room of rooms) {
      if (C.categoryOf(room) === "bedroom" && !room.openings.some((o) => {
        const placement = K.openingPlacement(rooms,room,o);
        return K.isWindow(o.kind) && placement.outside && placement.within;
      })) windows.push(item(room,room.name + " needs an exterior window."));
      for (const opening of room.openings) {
        const sectors = swingSectors(room,opening);
        for (const [fixture,corners] of fixtures) {
          if (sectors.some((s) => polygonsOverlap(s,corners))) {
            collisions.push(item(room,room.name + " · " + C.OPENING_TYPES[opening.kind].label + " hits " + (C.FURNITURE_BY_ID[fixture.kind]?.label || "a fixture") + ".",fixture.id));
          }
        }
      }
    }
    for (const {a,b} of K.passageLinks(rooms)) {
      if (!b) continue;
      const bath = [a,b].find((room) => C.categoryOf(room) === "bathroom");
      const food = [a,b].find((room) => ["kitchen","dining"].includes(C.categoryOf(room)));
      if (bath && food) privacy.push(item(bath,bath.name + " opens directly into " + food.name + "."));
    }
    const rule = (id,name,items,pass,threshold) => ({
      id,name,items,status:items.length ? "fail" : "pass",detail:items.length ? threshold : pass,
      threshold:"",offenders:[...new Set(items.map((entry) => entry.room))]
    });
    return [
      rule("G","Clear door swings",collisions,"Every hinged door has a clear swing.","Move the marked furniture or flip the door swing."),
      rule("H","Exterior bedroom windows",windows,"Every bedroom has an exterior window.","Place a standard or bay window on an exposed bedroom wall."),
      rule("I","Bathroom access",privacy,"Bathrooms have no direct opening into a kitchen or dining room.","Use a hall or other intervening space for bathroom access.")
    ];
  }

  function openingGraphics(room, o, colors) {
    const {a, line, orient} = K.openingSegment(room, o);
    const w = o.width;
    const rotation = orient === "v" ? " rotate(90)" : "";
    const reverse = swingNormal(o) < 0 ? " scale(1 -1)" : "";
    let marks = doorLeaves(o).map(([hinge, direction, length]) =>
      '<path transform="translate('+hinge+' 0) scale('+direction+' 1)" d="M0 0v'+length+' M'+length+' 0A'+length+' '+length+' 0 0 1 0 '+length+'"/>').join("");
    if (K.isWindow(o.kind)) marks = o.kind === "bay-window"
      ? '<path stroke="'+colors.glass+'" d="M0 0l'+w/4+' -0.8h'+w/2+'l'+w/4+' 0.8M0 0h'+w+'"/>'
      : '<path stroke="'+colors.glass+'" d="M0 -.13h'+w+'M0 .13h'+w+'"/>';
    if (o.kind === "sliding-door") marks = '<path d="M0 -.12h'+w*.65+'M'+w*.35+' .12h'+w*.65+'"/>';
    return '<g transform="translate('+(orient === "h" ? a+" "+line : line+" "+a)+')'+rotation+reverse+'" fill="none" stroke="'+colors.ink+'" stroke-width=".10"><path d="M0 0h'+w+'" stroke="'+colors.paper+'" stroke-width=".9"/><path d="M0 -.45v.9M'+w+' -.45v.9"/>'+marks+'</g>';
  }

  function furnitureShape(f, color, ink) {
    const {w,h} = f;
    let path = "";
    if (f.kind === "sectional" || f.kind === "l-counter") path = "M0 0H"+w+"V"+h/3+"H"+w/3+"V"+h+"H0Z";
    if (f.kind === "u-counter") path = "M0 0H"+w+"V"+h+"H"+w*.75+"V"+h*.35+"H"+w*.25+"V"+h+"H0Z";
    if (f.kind === "study-set") path = "M0 0H"+w+"V"+h/2+"H0ZM"+w*.28+" "+h*.58+"H"+w*.72+"V"+h+"H"+w*.28+"Z";
    const shape = path ? '<path d="'+path+'"/>' : '<rect width="'+w+'" height="'+h+'" rx=".12"/>';
    return '<svg class="fixture-symbol" viewBox="0 0 '+w+' '+h+'" width="'+w+'" height="'+h+'" aria-hidden="true"><g fill="'+color+'" stroke="'+ink+'" stroke-width=".12">'+shape+'</g></svg>';
  }

  function planSVG(project, {blueprint = false, dimensions = true, furniture = true} = {}) {
    const {width:w, length:h} = project.requirements;
    const colors = theme(blueprint);
    const rooms = project.rooms.map(K.normalizeRoom);
    const walls = rooms.map((room) => {
      const r = K.ftRect(room);
      return '<rect x="'+r.x+'" y="'+r.y+'" width="'+r.w+'" height="'+r.h+'" fill="'+(colors.room || palette[C.categoryOf(room)] || "#ecebe3")+'" stroke="'+colors.ink+'" stroke-width=".42"/>';
    }).join("");
    const openings = rooms.flatMap((room) => room.openings.map((o) => openingGraphics(room,o,colors))).join("");
    const fixtures = furniture ? (project.furniture || []).map((f) => '<g transform="translate('+f.x+' '+f.y+') rotate('+(f.angle || 0)+' '+f.w/2+' '+f.h/2+')">'+furnitureShape(f,colors.fixture,colors.ink)+'</g>').join("") : "";
    const labels = rooms.map((room) => {
      const {x,y,w,h} = K.ftRect(room);
      const size = Math.min(1.25, w / Math.max(5, room.name.length * .65), h / 3);
      return '<text x="'+(x+w/2)+'" y="'+(y+size*1.35)+'" font-size="'+size+'" text-anchor="middle" fill="'+colors.ink+'">'+escape(room.name)+'<tspan x="'+(x+w/2)+'" dy="1.2em">'+w+'′ × '+h+'′ · '+(w*h)+' sq ft</tspan></text>';
    }).join("");
    const dims = dimensions ? '<g stroke="'+colors.ink+'" stroke-width=".10"><path d="M0 -2H'+w+' M0 -2.6v1.2 M'+w+' -2.6v1.2 M'+(w+2)+' 0v'+h+' M'+(w+1.4)+' 0h1.2 M'+(w+1.4)+' '+h+'h1.2"/></g><g font-size="1.4" text-anchor="middle" fill="'+colors.ink+'"><text x="'+w/2+'" y="-2.4">'+w+' ft</text><text transform="translate('+(w+3.6)+' '+h/2+') rotate(90)">'+h+' ft</text></g>' : "";
    return '<svg xmlns="http://www.w3.org/2000/svg" width="'+(w+10)+'" height="'+(h+12)+'" viewBox="-3 -8 '+(w+10)+' '+(h+12)+'" font-family="sans-serif"><rect x="-3" y="-8" width="'+(w+10)+'" height="'+(h+12)+'" fill="'+colors.paper+'"/><text x="0" y="-5" font-size="2" fill="'+colors.ink+'">'+escape(project.title)+'</text>'+walls+fixtures+openings+labels+dims+'</svg>';
  }

  function download(blob, name) {
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = name;
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  function pdfFromJPEG(bytes, width, height) {
    const w = width * Math.min(540 / width, 740 / height);
    const h = height * w / width;
    const draw = "q\n"+w+" 0 0 "+h+" 36 36 cm\n/Plan Do\nQ\n";
    const parts = ["%PDF-1.4\n"];
    const offsets = [0];
    let length = parts[0].length;
    const append = (part) => { parts.push(part); length += part.length; };
    const object = (...segments) => {
      offsets.push(length);
      append((offsets.length - 1)+" 0 obj\n");
      segments.forEach(append);
      append("\nendobj\n");
    };
    object("<< /Type /Catalog /Pages 2 0 R >>");
    object("<< /Type /Pages /Kids [3 0 R] /Count 1 >>");
    object("<< /Type /Page /Parent 2 0 R /MediaBox [0 0 "+(w+72)+" "+(h+72)+"] /Resources << /XObject << /Plan 4 0 R >> >> /Contents 5 0 R >>");
    object("<< /Type /XObject /Subtype /Image /Width "+width+" /Height "+height+" /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length "+bytes.length+" >>\nstream\n", bytes, "\nendstream");
    object("<< /Length "+draw.length+" >>\nstream\n", draw, "endstream");
    const xref = length;
    append("xref\n0 6\n0000000000 65535 f \n"+offsets.slice(1).map((n) => String(n).padStart(10,"0")+" 00000 n \n").join("")+"trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n"+xref+"\n%%EOF\n");
    return new Blob(parts, {type:"application/pdf"});
  }

  async function exportPlan(project, format, options) {
    const filename = project.title.replace(/[^\p{L}\p{N} _-]/gu,"").trim() || "floor-plan";
    if (format === "JSON") {
      const {owner, ...plan} = project;
      download(new Blob([JSON.stringify(plan,null,2)], {type:"application/json"}), filename+".json");
      return;
    }
    const svg = planSVG(project, options);
    const image = new Image();
    const url = URL.createObjectURL(new Blob([svg], {type:"image/svg+xml;charset=utf-8"}));
    try {
      image.src = url;
      await image.decode();
      const canvas = document.createElement("canvas");
      const scale = 2200 / Math.max(image.naturalWidth,image.naturalHeight);
      canvas.width = Math.round(image.naturalWidth * scale);
      canvas.height = Math.round(image.naturalHeight * scale);
      canvas.getContext("2d").drawImage(image, 0, 0, canvas.width, canvas.height);
      const blob = await new Promise((resolve) => canvas.toBlob(resolve, format === "PDF" ? "image/jpeg" : "image/png", .95));
      if (!blob) throw new Error("Could not render the plan.");
      const result = format === "PDF" ? pdfFromJPEG(new Uint8Array(await blob.arrayBuffer()),canvas.width,canvas.height) : blob;
      download(result, filename+"."+format.toLowerCase());
    } finally { URL.revokeObjectURL(url); }
  }

  async function importPlan(file, sanitizeRequirements) {
    if (file.size > 5_000_000) throw new Error("Pick a JSON plan smaller than 5 MB.");
    const value = JSON.parse(await file.text());
    const validRect = (r) => r && [r.x,r.y,r.w,r.h].every((v) => Number.isFinite(v) && Math.abs(v) <= 1000) && r.w > 0 && r.h > 0;
    if (!value || typeof value.title !== "string" || !value.requirements || !Array.isArray(value.rooms) || !value.rooms.every(validRect) ||
        (value.furniture !== undefined && (!Array.isArray(value.furniture) || !value.furniture.every(validRect)))) {
      throw new Error("Choose a valid Blueprint Designer JSON plan.");
    }
    const rooms = value.rooms.map((r) => K.normalizeRoom({...r, id:K.newId("room"), name:String(r.name || "Room").slice(0,40)}));
    rooms.forEach((r) => r.openings.forEach((o) => { o.id = K.newId("op"); }));
    const furniture = (value.furniture || []).filter((f) => Object.hasOwn(C.FURNITURE_BY_ID,f.kind)).map((f) => ({
      id:K.newId("fu"), kind:f.kind, x:f.x, y:f.y, w:f.w, h:f.h, back:K.SIDES.includes(f.back) ? f.back : "top",
      angle:Number.isFinite(f.angle) ? f.angle % 360 : 0, locked:Boolean(f.locked)
    }));
    return {title:value.title.trim().slice(0,60) || "Imported plan", rooms, furniture, requirements:sanitizeRequirements(value.requirements), plot:K.plotDefaults(value.plot), version:3, template:"imported"};
  }

  window.BPPlanFiles = {secondOpinion, fixtureCorners,doorLeaves, openingGraphics, furnitureShape, theme, exportPlan, importPlan};
})();
