# Lesson Studio: how to work in this repository

Turns Claude skills and plugins into how-to lesson videos and slides. `web/` is the Next.js app. `worker/` is the Python video maker. Both use SQLite on one persistent host. `deploy/` holds hosting notes. Read `web/AGENTS.md` before writing
Next.js code: this Next.js version differs from what you may remember.

## Branches and pull requests (always)
- **Never commit or push to `main`.** Every change is made on a feature branch cut from an up-to-date `main`:
  `git checkout main && git pull --ff-only && git checkout -b feature/<short-name>` (use `fix/`, `chore/` or `docs/` where it fits).
- Commit and push only when the user asks. Push the branch, then open a pull request into `main` (`gh pr create` if `gh` is installed,
  otherwise give the user the compare link `https://github.com/adejokeolaosebikan/lesson-studio/compare/<branch>`). Never merge it yourself.
- Before opening the PR run, in `web/`: `npm run lint`, `npx tsc --noEmit`, `npm test`. Say plainly if any step could not be run.
- Treat a merge as a release. Confirm any old automatic rollout from main is paused before a hosting change.
- **After the user says the PR is merged:** `git checkout main && git pull --ff-only`, delete the branch locally (`git branch -d <branch>`) and on
  GitHub (`git push origin --delete <branch>`, skip if GitHub already removed it), then `git fetch --prune`. Finish on an up-to-date `main`.
- Never force-push, never rewrite `main`, never skip hooks.

## Database changes

The app and worker initialize the same schema in `web/lib/sqlite/schema.sql`. Plan upgrades for existing databases and describe backup and rollout steps in the PR.

## Secrets and settings

Never commit or print keys. Use environment variables or ignored web/.env.local and keep the private data directory outside the repository.

## Working with the owner
- The owner is learning: explain why each step is done, in plain language, and say what is verified and what is not.
- Test real flows in Chrome, not the built-in browser pane (it froze on this site).
