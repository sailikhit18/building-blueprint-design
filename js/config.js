/* Blueprint Designer – optional settings.
 *
 * On Vercel you don't need to edit this file: /api/config reads the environment variables
 * (SUPABASE_URL, SUPABASE_ANON_KEY, QWEN_API_KEY) and turns the cloud features on automatically.
 *
 * For local testing against Supabase (e.g. `npx serve .`), you can paste the PUBLIC values here:
 *   supabaseUrl      Supabase → Project Settings → API → Project URL
 *   supabaseAnonKey  Supabase → Project Settings → API → anon / publishable key (safe in the browser: RLS protects the data)
 * Never put the service-role key or the Qwen key in this file.
 * Leave everything empty to run fully in this browser (local demo mode, built-in AI).
 */
window.BP_CONFIG = {
  supabaseUrl: "",
  supabaseAnonKey: "",
  aiEndpoint: "", // set automatically on Vercel when QWEN_API_KEY is present; or "/api/ai"
};
