/* Deployment check: open /api/health after deploying.
 * Reports which settings are present (never their values) and whether Supabase answers.
 */
export default async function handler(req, res) {
  const out = {
    ok: true,
    qwen: { endpointSet: Boolean(process.env.QWEN_BASE_URL), keySet: Boolean(process.env.QWEN_API_KEY), model: process.env.QWEN_MODEL || "qwen-plus (default)" },
    supabase: { urlSet: Boolean(process.env.SUPABASE_URL), anonKeySet: Boolean(process.env.SUPABASE_ANON_KEY), reachable: null, schema: null },
    aiDailyLimit: Number(process.env.AI_DAILY_LIMIT) || 100,
  };
  if (out.supabase.urlSet && out.supabase.anonKeySet) {
    try {
      const r = await fetch(`${process.env.SUPABASE_URL}/auth/v1/health`, { headers: { apikey: process.env.SUPABASE_ANON_KEY } });
      out.supabase.reachable = r.ok;
      // the projects table exists if the REST API knows it (RLS returns an empty list to anonymous callers)
      const t = await fetch(`${process.env.SUPABASE_URL}/rest/v1/projects?select=id&limit=1`, { headers: { apikey: process.env.SUPABASE_ANON_KEY } });
      out.supabase.schema = t.ok ? "projects table found" : `projects table missing – run the SQL in supabase/migrations (HTTP ${t.status})`;
    } catch (e) { out.supabase.reachable = false; out.supabase.schema = String(e.message || e); }
  }
  out.ok = out.qwen.keySet && out.qwen.endpointSet && out.supabase.reachable === true && out.supabase.schema === "projects table found";
  res.setHeader("Cache-Control", "no-store");
  res.status(200).json(out);
}
