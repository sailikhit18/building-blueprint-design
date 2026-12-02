/* Public configuration for the browser, read from environment variables.
 * Only PUBLIC values are returned: the Supabase URL and anon (publishable) key are designed to be
 * shown to browsers – row-level security protects the data. The Qwen key is never returned.
 */
export default function handler(req, res) {
  res.setHeader("Cache-Control", "no-store");
  res.status(200).json({
    supabaseUrl: process.env.SUPABASE_URL || "",
    supabaseAnonKey: process.env.SUPABASE_ANON_KEY || "",
    aiEnabled: Boolean(process.env.QWEN_API_KEY && process.env.QWEN_BASE_URL && process.env.SUPABASE_URL && process.env.SUPABASE_ANON_KEY),
    aiEndpoint: "/api/ai",
  });
}
