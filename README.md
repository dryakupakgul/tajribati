# tajribati

Lightweight feedback/contact app with admin UI

Features
- Node.js + Express backend
- SQLite (better-sqlite3)
- hCaptcha server-side verification
- Generic SMTP email via nodemailer
- bcrypt admin with session-based auth
- CSRF protection
- Rate limiting
- Honeypot anti-spam
- Admin UI with paging/filter/export-to-CSV
- Dockerfile and docker-compose
- nginx example + certbot instructions
- GitHub Actions workflow that builds/tests and publishes Docker image to GitHub Container Registry (GHCR)

Quick start
1. Copy .env.sample to .env and adjust values.
2. Build and run with Docker (recommended):
   docker-compose up --build -d
3. The app will auto-create an admin user at first run if ADMIN_INITIAL_PASSWORD is set.
   - Login at /admin with username `admin` and the password you provided.

Environment variables (see .env.sample)
- PORT (default 3000)
- SESSION_SECRET (required for production)
- ADMIN_INITIAL_PASSWORD (optional; creates initial admin if no admin exists)
- HCAPTCHA_SECRET (optional; if set, server will verify hCaptcha)
- SMTP_HOST, SMTP_PORT, SMTP_USER, SMTP_PASS, SMTP_SECURE (optional; for outgoing email)
- NODE_ENV

Docker & Deployment
- Dockerfile and docker-compose.yml provided.
- Example nginx config included in /nginx and certbot instructions below.

nginx and certbot (example)
1. Use the provided nginx/nginx.conf as a starting point.
2. Use certbot to obtain certs (example):
   sudo certbot --nginx -d example.com -d www.example.com
3. Reload/nginx restart after cert renewal is configured.

GitHub Actions
- The workflow builds and tests the app, then builds and publishes a Docker image to GHCR on push to main.
- Set secrets.GITHUB_TOKEN (automatically provided) and optionally CR_PAT if you need different permissions.

Security notes
- Use a strong SESSION_SECRET in production.
- Use a proper session store for scaling (redis-backed sessions) instead of the default memory store.

License: MIT
