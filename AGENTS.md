# Instructions for coding agents

- Treat this as a working production application. Inspect current code and tests before changing behavior; preserve the existing Vite/React/Supabase architecture and avoid aesthetic rewrites.
- Preserve English and Arabic functionality, language selection, accessibility, and right-to-left layout behavior.
- Protect private budget data. Raw individual budgets, edit-token hashes, and submission-token hashes must remain in protected database logic and must not be added to browser DTOs, analytics, logs, or error messages. Review RPCs, RLS policies, and Edge Function validation together.
- Never fabricate plans, votes, availability, budgets, or other real-looking application data. Test fixtures must be clearly disposable and used only in tests or local development.
- Never place a service-role key, database password, Vercel credential, SMTP credential, or cron secret in source code, documentation, `.env.example`, or a `VITE_` variable. Keep local env files and `.supabase-db-password` untracked.
- Do not edit migrations that may already be applied. Inspect migration history first and create new files with `supabase migration new <descriptive-name>` using the installed CLI's current help.
- Do not link GitHub to Vercel, deploy, promote, alter production auth, or modify production databases without explicit approval for that operation.
- Keep changes focused. Update documentation when runtime or operational behavior changes.
- Run relevant typecheck, lint, unit tests, and build checks. Production audit scripts may require privileged credentials or create test records; inspect their targets before running them.
- Report assumptions and unverified production state plainly. Historical reports are snapshots, not current proof.