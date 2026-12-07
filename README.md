# Daily Game Stack

The Daily Game Stack website: all your daily games in one place. Live at https://dailygamestack.com (www. redirects there).

- Hosting: Cloudflare. Every push to `main` is published by the GitHub Action in `.github/workflows/deploy.yml`; no build step. The site is the `public/` folder.
- Database and sign-in: Supabase. Database changes (`schema.sql`) are run by hand in the Supabase SQL Editor.
- `public/index.html` holds the whole app. Only the Supabase **publishable** key goes in it, never a secret key.
