/* Blueprint Designer – backend connection (Supabase).
 *
 * Without configuration the app runs exactly as before: everything stays in this browser.
 * With Supabase configured it adds:
 *   - real accounts (Supabase Auth: sign-up with email confirmation, log-in, log-out, password reset)
 *   - cloud saving: projects are kept in localStorage for speed and synced to the `projects` table
 *   - the user's access token for the AI endpoint (so only signed-in users can use Qwen)
 *
 * Configuration comes from js/config.js (supabaseUrl, supabaseAnonKey) or, on Vercel, from /api/config,
 * which reads the SUPABASE_URL and SUPABASE_ANON_KEY environment variables. The anon (publishable) key is
 * meant to be public; row-level security in the database decides what each user can read or write.
 * Never put the service-role key or the Qwen key in browser code.
 */
(() => {
  "use strict";
  const LS = { projects: "blueprint-projects", user: "blueprint-user", session: "blueprint-session", synced: "blueprint-synced", deletes: "blueprint-pending-deletes" };
  const read = (k, f) => { try { return JSON.parse(localStorage.getItem(k)) ?? f; } catch { return f; } };
  const write = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* storage full */ } };
  const SUPABASE_JS = "https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2/dist/umd/supabase.min.js";

  let client = null;
  let resolveReady;
  const api = {
    enabled: false,
    ready: new Promise((r) => { resolveReady = r; }),
    status: "local", // local | saved | saving | offline | error
  };
  window.BPBackend = api;

  const emit = (status, detail = "") => { api.status = status; document.dispatchEvent(new CustomEvent("bp:sync", { detail: { status, detail } })); };
  const loadScript = (src) => new Promise((resolve, reject) => {
    const s = document.createElement("script");
    s.src = src; s.async = true; s.onload = resolve; s.onerror = () => reject(new Error("Could not load the Supabase library"));
    document.head.append(s);
  });

  async function configure() {
    const cfg = window.BP_CONFIG || (window.BP_CONFIG = {});
    if ( /^https?:$/.test(location.protocol) && sessionStorage.getItem("bp-no-api") !== "1") {
      try {
        const res = await fetch("/api/config", { headers: { Accept: "application/json" } });
        if (!res.ok) sessionStorage.setItem("bp-no-api", "1"); // plain static hosting: don't ask again this session
        if (res.ok) {
          const remote = await res.json();
          if (remote.supabaseUrl) { cfg.supabaseUrl = remote.supabaseUrl; cfg.supabaseAnonKey = remote.supabaseAnonKey; }
          if (remote.aiEnabled && !cfg.aiEndpoint) cfg.aiEndpoint = remote.aiEndpoint || "/api/ai";
          document.dispatchEvent(new CustomEvent("bp:config"));
        }
      } catch { /* static hosting without /api – stay local */ }
    }
    if (!cfg.supabaseUrl || !cfg.supabaseAnonKey) return false;
    if (!window.supabase?.createClient) await loadScript(SUPABASE_JS);
    client = window.supabase.createClient(cfg.supabaseUrl, cfg.supabaseAnonKey, { auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true } });
    api.client = client;
    api.enabled = true;
    return true;
  }

  /* ---------- auth ---------- */
  const here = (path) => new URL(path, location.href).href;
  api.signUp = async ({ name, email, password }) => {
    const { data, error } = await client.auth.signUp({ email, password, options: { data: { name }, emailRedirectTo: here("login.html?confirmed=1") } });
    if (error) throw error;
    return { user: data.user, needsConfirmation: !data.session };
  };
  api.signIn = async ({ email, password }) => {
    const { data, error } = await client.auth.signInWithPassword({ email, password });
    if (error) throw error;
    return data.user;
  };
  api.signOut = async () => { try { await client.auth.signOut(); } catch { /* already signed out */ } };
  api.resetPassword = async (email) => {
    const { error } = await client.auth.resetPasswordForEmail(email, { redirectTo: here("login.html?reset=1") });
    if (error) throw error;
  };
  api.updatePassword = async (password) => {
    const { error } = await client.auth.updateUser({ password });
    if (error) throw error;
  };
  api.currentUser = async () => {
    if (!client) return null;
    const { data } = await client.auth.getSession();
    return data.session?.user || null;
  };
  api.accessToken = async () => {
    if (!client) return null;
    const { data } = await client.auth.getSession();
    return data.session?.access_token || null;
  };
  api.onPasswordRecovery = (fn) => { client?.auth.onAuthStateChange((event) => { if (event === "PASSWORD_RECOVERY") fn(); }); };
  // Store the signed-in user the way the rest of the app expects
  api.rememberUser = (user, remember = true) => {
    const name = user.user_metadata?.name || user.email.split("@")[0];
    write(LS.user, { name, email: user.email, id: user.id, cloud: true, created: user.created_at });
    write(LS.session, { email: user.email, since: new Date().toISOString(), remember, cloud: true });
  };

  /* ---------- project sync ---------- */
  const toRow = (p) => ({
    id: p.id, title: String(p.title || "My home design").slice(0, 80), template: p.template == null ? null : String(p.template).slice(0, 40), version: p.version || 3,
    data: { requirements: p.requirements, plot: p.plot || null, rooms: p.rooms || [], furniture: p.furniture || [] },
    score: Number.isInteger(p.score) ? p.score : null, checks: Number.isInteger(p.checks) ? p.checks : null, valid: Boolean(p.valid),
    created_at: p.created || new Date().toISOString(), updated_at: p.updated || new Date().toISOString(),
  });
  const fromRow = (r, owner) => ({
    id: r.id, title: r.title, template: r.template, version: r.version, ...r.data, score: r.score, checks: r.checks, valid: r.valid,
    created: r.created_at, updated: r.updated_at, owner,
  });
  const newer = (a, b) => new Date(a || 0).getTime() > new Date(b || 0).getTime();
  let timer = null, flushing = false;

  // Called by app.js after every local save of the signed-in user's projects
  api.onLocalSave = (mine, previousIds = []) => {
    if (!api.enabled || !read(LS.session, null)?.cloud) return;
    const ids = new Set(mine.map((p) => p.id));
    const gone = previousIds.filter((id) => !ids.has(id));
    if (gone.length) write(LS.deletes, [...new Set([...read(LS.deletes, []), ...gone])]);
    emit("saving");
    clearTimeout(timer);
    timer = setTimeout(flush, 1200);
  };
  async function flush() {
    if (flushing) { clearTimeout(timer); timer = setTimeout(flush, 800); return; }
    const session = read(LS.session, null);
    if (!api.enabled || !session?.cloud) return;
    flushing = true;
    try {
      const synced = read(LS.synced, {});
      const mine = read(LS.projects, []).filter((p) => p.owner === session.email);
      const changed = mine.filter((p) => synced[p.id] !== p.updated);
      if (changed.length) {
        const { error } = await client.from("projects").upsert(changed.map(toRow), { onConflict: "id" });
        if (error) throw error;
        changed.forEach((p) => { synced[p.id] = p.updated; });
      }
      const deletes = read(LS.deletes, []);
      if (deletes.length) {
        const { error } = await client.from("projects").delete().in("id", deletes);
        if (error) throw error;
        deletes.forEach((id) => delete synced[id]);
        write(LS.deletes, []);
      }
      write(LS.synced, synced);
      emit("saved");
    } catch (err) {
      emit(navigator.onLine === false ? "offline" : "error", String(err.message || err));
      clearTimeout(timer);
      timer = setTimeout(flush, 15000); // try again later; local copies are safe meanwhile
    } finally {
      flushing = false;
    }
  }
  // Two-way sync: newest copy of each project wins. Returns true if local projects changed.
  api.syncAll = async () => {
    const session = read(LS.session, null);
    if (!api.enabled || !session?.cloud) return false;
    emit("saving");
    const { data, error } = await client.from("projects").select("*").order("updated_at", { ascending: false });
    if (error) { emit("error", error.message); return false; }
    const all = read(LS.projects, []);
    const others = all.filter((p) => p.owner !== session.email);
    const mine = all.filter((p) => p.owner === session.email);
    const pendingDeletes = new Set(read(LS.deletes, []));
    const synced = read(LS.synced, {});
    const byId = new Map(mine.map((p) => [p.id, p]));
    let changed = false;
    data.forEach((row) => {
      if (pendingDeletes.has(row.id)) return;
      const local = byId.get(row.id);
      if (!local) {
        if (synced[row.id]) return; // deleted on this device since the last sync – keep it deleted (flush removes it)
        byId.set(row.id, fromRow(row, session.email)); synced[row.id] = row.updated_at; changed = true;
      } else if (newer(row.updated_at, local.updated)) { byId.set(row.id, fromRow(row, session.email)); synced[row.id] = row.updated_at; changed = true; }
    });
    // projects deleted on another device: in our "synced" list but no longer in the cloud, and not edited here since
    const remoteIds = new Set(data.map((r) => r.id));
    [...byId.values()].forEach((p) => { if (synced[p.id] && !remoteIds.has(p.id) && synced[p.id] === p.updated) { byId.delete(p.id); delete synced[p.id]; changed = true; } });
    // local deletions of things the cloud still has
    data.forEach((row) => { if (!byId.has(row.id) && synced[row.id]) pendingDeletes.add(row.id); });
    write(LS.deletes, [...pendingDeletes]);
    write(LS.synced, synced);
    if (changed) write(LS.projects, [...[...byId.values()].sort((a, b) => (newer(a.updated, b.updated) ? -1 : 1)), ...others]);
    await flush();
    return changed;
  };

  /* ---------- start-up ---------- */
  configure().then(async (ok) => {
    if (!ok) { resolveReady(false); return; }
    const session = read(LS.session, null);
    const user = await api.currentUser();
    if (session?.cloud && !user) {
      // the cloud session ended (signed out elsewhere or expired): go back to guest mode
      localStorage.removeItem(LS.session);
      resolveReady(true);
      if (!document.body.classList.contains("auth-page")) location.reload();
      return;
    }
    resolveReady(true);
    if (session?.cloud && user) {
      const changed = await api.syncAll();
      // show projects that arrived from another device (only on pages that list them)
      if (changed && document.querySelector("[data-project-grid]") && !sessionStorage.getItem("bp-synced-reload")) {
        sessionStorage.setItem("bp-synced-reload", "1");
        location.reload();
      } else sessionStorage.removeItem("bp-synced-reload");
    }
  }).catch((err) => { console.warn("Backend unavailable – working locally.", err); emit("local"); resolveReady(false); });
})();
