/* Blueprint Designer – simple 3D view (no libraries).
 * Draws floors, walls (with door gaps) and furniture as boxes, sorted back to front.
 */
(() => {
  "use strict";
  const C = window.BPCatalog;
  const K = window.BPCore;
  const FT = K.FT;
  const COLORS = { bedroom: "#e8e1ed", bathroom: "#deebea", kitchen: "#f0e7d6", living: "#e2ebdc", dining: "#efe6d3", work: "#e3e6f0", utility: "#ecebe3", circulation: "#f3f1e8", leisure: "#f1e3e3", outdoor: "#dce8d5", garage: "#e9e8df" };
  const FURN = "#b9a48d";

  function shade(hex, f) {
    const n = parseInt(hex.slice(1), 16);
    const ch = (s) => Math.max(0, Math.min(255, Math.round(((n >> s) & 255) * f)));
    return `rgb(${ch(16)},${ch(8)},${ch(0)})`;
  }

  function draw(canvas, project, view) {
    const ctx = canvas.getContext("2d");
    const dpr = window.devicePixelRatio || 1;
    const cssW = canvas.clientWidth || canvas.width, cssH = canvas.clientHeight || canvas.height;
    if (canvas.width !== Math.round(cssW * dpr)) { canvas.width = Math.round(cssW * dpr); canvas.height = Math.round(cssH * dpr); }
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, cssW, cssH);
    const W = project.requirements.width, L = project.requirements.length;
    const cx = W / 2, cy = L / 2;
    const yaw = (view.yaw * Math.PI) / 180, pitch = (view.pitch * Math.PI) / 180;
    const cos = Math.cos(yaw), sin = Math.sin(yaw);
    const size = Math.max(W, L);
    const s = (Math.min(cssW, cssH) / (size * 1.25)) * view.zoom;
    const ox = cssW / 2, oy = cssH / 2 + size * s * 0.05;
    const P = (x, y, z) => {
      const X = (x - cx) * cos - (y - cy) * sin;
      const Y = (x - cx) * sin + (y - cy) * cos;
      return { x: ox + X * s, y: oy + Y * s * Math.sin(pitch) - z * s * Math.cos(pitch), d: Y };
    };
    const faces = [];
    const quad = (pts, fill, stroke, bias = 0) => {
      const proj = pts.map((p) => P(...p));
      faces.push({ proj, fill, stroke, depth: proj.reduce((a, p) => a + p.d, 0) / proj.length + bias });
    };

    // ground (plot)
    const ground = [[0, 0, 0], [W, 0, 0], [W, L, 0], [0, L, 0]].map((p) => P(...p));
    ctx.fillStyle = "#e7ecdf";
    ctx.strokeStyle = "#b8c4b0";
    ctx.beginPath(); ground.forEach((p, i) => (i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y))); ctx.closePath(); ctx.fill(); ctx.stroke();

    // floors
    project.rooms.forEach((room) => {
      const r = K.ftRect(room);
      const color = COLORS[C.categoryOf(room)] || "#eee";
      const pts = [[r.x, r.y, 0.05], [r.x + r.w, r.y, 0.05], [r.x + r.w, r.y + r.h, 0.05], [r.x, r.y + r.h, 0.05]].map((p) => P(...p));
      ctx.fillStyle = color;
      ctx.strokeStyle = "rgba(80,95,82,.35)";
      ctx.beginPath(); pts.forEach((p, i) => (i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y))); ctx.closePath(); ctx.fill(); ctx.stroke();
    });

    // walls, split around doors (gaps) and windows (low wall + lintel)
    const H = view.cutaway ? 3.2 : 9;
    const T = 0.35;
    const wallColor = "#f4f1e8";
    const seen = new Set();
    project.rooms.forEach((room) => {
      if (K.isOutdoor(room)) return;
      K.SIDES.forEach((side) => {
        const e = K.edge(room, side);
        const key = `${e.orient}:${e.line}:${e.a}:${e.b}`;
        if (seen.has(key)) return;
        seen.add(key);
        // openings on this wall, from this room or the room on the other side
        const cuts = [];
        project.rooms.forEach((other) => other.openings.forEach((o) => {
          const sgm = K.openingSegment(other, o);
          if (sgm.orient === e.orient && sgm.line === e.line && sgm.b > e.a && sgm.a < e.b) cuts.push({ a: Math.max(e.a, sgm.a), b: Math.min(e.b, sgm.b), kind: o.kind });
        }));
        cuts.sort((p, q) => p.a - q.a);
        const pieces = [];
        let pos = e.a;
        cuts.forEach((c) => {
          if (c.a > pos) pieces.push({ a: pos, b: c.a, z0: 0, z1: H });
          if (K.isWindow(c.kind)) { pieces.push({ a: c.a, b: c.b, z0: 0, z1: Math.min(H, 3) }); if (H > 7) pieces.push({ a: c.a, b: c.b, z0: 7, z1: H, glass: true }); }
          else if (H > 7) pieces.push({ a: c.a, b: c.b, z0: 7, z1: H });
          pos = Math.max(pos, c.b);
        });
        if (pos < e.b) pieces.push({ a: pos, b: e.b, z0: 0, z1: H });
        pieces.forEach((pc) => {
          if (pc.z1 <= pc.z0) return;
          const shadeF = e.orient === "h" ? 0.97 : 0.9;
          if (e.orient === "h") {
            const y0 = e.line - T / 2, y1 = e.line + T / 2;
            quad([[pc.a, y0, pc.z0], [pc.b, y0, pc.z0], [pc.b, y0, pc.z1], [pc.a, y0, pc.z1]], shade("#f4f1e8", shadeF), "rgba(90,100,90,.35)");
            quad([[pc.a, y1, pc.z0], [pc.b, y1, pc.z0], [pc.b, y1, pc.z1], [pc.a, y1, pc.z1]], shade("#f4f1e8", shadeF), "rgba(90,100,90,.35)");
            quad([[pc.a, y0, pc.z1], [pc.b, y0, pc.z1], [pc.b, y1, pc.z1], [pc.a, y1, pc.z1]], "#6e7c6f", null, 0.01);
          } else {
            const x0 = e.line - T / 2, x1 = e.line + T / 2;
            quad([[x0, pc.a, pc.z0], [x0, pc.b, pc.z0], [x0, pc.b, pc.z1], [x0, pc.a, pc.z1]], shade(wallColor, shadeF), "rgba(90,100,90,.35)");
            quad([[x1, pc.a, pc.z0], [x1, pc.b, pc.z0], [x1, pc.b, pc.z1], [x1, pc.a, pc.z1]], shade(wallColor, shadeF), "rgba(90,100,90,.35)");
            quad([[x0, pc.a, pc.z1], [x1, pc.a, pc.z1], [x1, pc.b, pc.z1], [x0, pc.b, pc.z1]], "#6e7c6f", null, 0.01);
          }
        });
      });
    });

    // furniture boxes
    if (view.furniture) {
      (project.furniture || []).forEach((f) => {
        const h = Math.min((C.FURNITURE_BY_ID[f.kind]?.h || 2), H + 2);
        const corners = window.BPPlanFiles.fixtureCorners(f);
        const bottom = corners.map(([x,y]) => [x,y,0]);
        const top = corners.map(([x,y]) => [x,y,h]);
        const base = f.kind === "car" ? "#8a9bb0" : f.kind === "plant" ? "#7fa274" : FURN;
        quad(top, shade(base, 1.12), "rgba(60,50,40,.35)", 0.02);
        for (let i = 0; i < corners.length; i++) {
          const j = (i + 1) % corners.length;
          quad([bottom[i],bottom[j],top[j],top[i]], shade(base, i % 2 ? .75 : .85), "rgba(60,50,40,.3)");
        }
      });
    }

    faces.sort((a, b) => a.depth - b.depth);
    faces.forEach((f) => {
      ctx.beginPath();
      f.proj.forEach((p, i) => (i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y)));
      ctx.closePath();
      ctx.fillStyle = f.fill;
      ctx.fill();
      if (f.stroke) { ctx.strokeStyle = f.stroke; ctx.lineWidth = 0.6; ctx.stroke(); }
    });

    // room labels on top
    ctx.font = "600 12px 'DM Sans', sans-serif";
    ctx.textAlign = "center";
    project.rooms.forEach((room) => {
      const r = K.ftRect(room);
      const p = P(r.x + r.w / 2, r.y + r.h / 2, H + 0.5);
      ctx.fillStyle = "rgba(255,254,250,.85)";
      const w = ctx.measureText(room.name).width + 10;
      ctx.fillRect(p.x - w / 2, p.y - 9, w, 17);
      ctx.fillStyle = "#3d4a40";
      ctx.fillText(room.name, p.x, p.y + 3);
    });
    // north arrow
    const n0 = P(cx, -size * 0.12, 0), n1 = P(cx, -size * 0.2, 0);
    ctx.strokeStyle = "#6e7c6f"; ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo(n0.x, n0.y); ctx.lineTo(n1.x, n1.y); ctx.stroke();
    ctx.fillStyle = "#4b5c50"; ctx.font = "700 13px 'DM Sans', sans-serif"; ctx.fillText("N", n1.x, n1.y - 6);
  }

  window.BP3D = { draw };
})();
