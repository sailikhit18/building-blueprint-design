# Deploy Blueprint Designer with Qwen and Supabase

## Connect the database

1. Create a Supabase project. Open SQL Editor and run the full contents of supabase/migrations/20261129000000_blueprint_init.sql, then 20261203000000_qwen.sql. If the initial migration already ran, run only the second file. It preserves saved plans, supports nine checks, and adds the Qwen quota function.
2. Enable the Email provider under Authentication. Copy the project URL and publishable key (or legacy anon key) from Connect or Project Settings. Keep row-level security enabled. The app uses the Supabase HTTP API and needs no database password or service-role key.

## Configure Qwen

In Alibaba Cloud Model Studio, activate model access and create an API key in your chosen workspace. Copy the matching regional OpenAI-compatible base URL ending in /compatible-mode/v1. The server appends /chat/completions. Confirm qwen-plus is available in that workspace or choose another Qwen model supporting non-thinking JSON mode. Usage may incur charges.

## Deploy on Vercel

Import your Git repository and select the folder containing index.html, api and vercel.json as Root Directory. Choose Other as the framework, leave the build command empty and use the project root as the output directory. Vercel serves the HTML and runs api/*.js as functions. npm start serves only the static local demo.

Add these variables under Settings → Environment Variables for Production. Use separate credentials for previews if needed.

| Name | Value |
| --- | --- |
| SUPABASE_URL | Supabase project URL |
| SUPABASE_ANON_KEY | Supabase publishable or legacy anon key only |
| QWEN_API_KEY | Model Studio key, marked Sensitive |
| QWEN_BASE_URL | Compatible base URL from the same region and workspace as the key |
| QWEN_MODEL | Optional, defaults to qwen-plus |
| AI_DAILY_LIMIT | Optional, defaults to 100 attempts per user in 24 hours, maximum 1000 |

Deploy or redeploy after changing variables. Keep secrets out of the repository and browser configuration. In Supabase Authentication → URL Configuration, set Site URL to your production origin. Add these redirect URLs with your own domain.

- https://YOUR-DOMAIN/login.html?confirmed=1
- https://YOUR-DOMAIN/login.html?reset=1

## Verify

1. Open /api/health and check ok is true. This checks configuration and access to the projects table. It does not call Qwen or consume quota.
2. Sign up, confirm your email, sign in, edit a plan and check the projects row in Supabase. Sign in from a second browser to verify sync.
3. In AI architect generate layouts from a brief or chat “Rename Kitchen to Pantry”. Check for a Qwen source label and an ai_usage row with provider qwen. The badge shows configuration. The individual response label identifies the assistant used.
4. If the built-in assistant takes over, check sign-in, both migrations, the allowance, and Vercel function logs. Provider HTTP 401 or 403 can indicate a key or region mismatch. Check model access for 400 or 404 and provider limits for 429.

Qwen receives request text and relevant plan or validation context. The browser generates layouts and checks proposed edits. Guests and offline users have the built-in assistant. Qwen handles text tasks only. Allowance is reserved before contacting the provider, so unsuccessful attempts also count.
