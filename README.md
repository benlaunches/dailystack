# Daily Stack

The Daily Stack website: all your daily games in one place.

- Hosting: Cloudflare (Workers Builds). Every push to `main` is published automatically; no build step.
- Database and sign-in: Supabase. Database changes (`schema.sql`) are run by hand in the Supabase SQL Editor.
- `index.html` holds the whole app. Only the Supabase **publishable** key goes in it, never a secret key.
