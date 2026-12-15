# Single-host deployment

The web process and video worker share one persistent local filesystem. Keep the SQLite file, its journal and the private videos together. Do not run multiple independent instances or place the database on a network share.

## Before merging

Pause any automatic deployment of main to the previous web host first. This branch starts a new database. It does not import old accounts, password hashes, lessons or files. Keep the old service and a backup available until the team verifies data transfer or accepts a fresh start. Never repoint an existing database at the new schema. A local trial needs only the [quick start](../README.md).

## Team host

1. On a fresh Ubuntu 24.04 host, review [setup-server.sh](setup-server.sh) before running it with sudo. It updates system packages, configures a firewall, installs Node 24, Python, browser dependencies and Caddy, and creates a dedicated lesson user. Confirm SSH access and firewall rules first. Register the generated public deploy key read-only if needed.
2. As the lesson user, clone the repository into /opt/lesson-studio. For a pre-merge test use a separate host with the PR checked out. The update script tracks main, so run the install and build commands manually for that test.
3. Copy [web.env.example](web.env.example) and [worker.env.example](worker.env.example) to /etc/lesson-studio/web.env and worker.env. Set ownership to root:lesson and mode 0640. Generate a shared random RENDER_TOKEN with a password manager. Set the public HTTPS origin, the provider key and model. Keep provider keys scoped to the process that uses them. Keep the worker user's home persistent for Kokoro's verified 142 MB voice files. If overriding KOKORO_MODEL_DIR, export the same path when provisioning.
4. From web/ as lesson, run the following before publishing traffic.

```sh
node scripts/preflight.mjs /etc/lesson-studio/web.env /etc/lesson-studio/worker.env
npm ci
npm run build
/opt/venv/bin/pip install -r ../worker/requirements.txt ../worker/fastframes
/opt/venv/bin/python -c "import lesson_frames"
/opt/venv/bin/playwright install chromium
(cd ../worker && /opt/venv/bin/python -m render.model)
```

5. Install the two lesson-*.service files under /etc/systemd/system, run systemctl daemon-reload and enable both services with systemctl enable --now lesson-web lesson-worker. Replace the example hostname in [Caddyfile](Caddyfile) with the domain pointing at the machine. Install it under /etc/caddy and reload Caddy. Expose only the HTTPS site. Restrict sign-ups at the network boundary for a team trial.
6. Create an account. From web/ as lesson, run `STUDIO_DATA_DIR=/var/lib/lesson-studio node scripts/approve.mjs` to list pending requests. Verify the identity directly with the team member before passing their account ID as the last argument to the same command. Password signup does not verify email ownership. To enable [Google login](https://developers.google.com/identity/protocols/oauth2/web-server), configure both client values and register the exact public origin followed by /auth/callback.
7. Create a lesson with synthetic references and a screenshot. Generate and approve the slides. Make a video, play, seek, download and approve it. Restart both services and confirm the video is still available. Check a second account cannot access it. Review disk space and journalctl output before admitting more testers.

## Updates and recovery

Allow queued jobs to finish. Stop both services and take a consistent backup of /var/lib/lesson-studio including SQLite journal files, videos and work. Protect backups like the original data. For main updates use deploy/deploy.sh as lesson during a maintenance window. Restore both code and matching data together if the release fails. Changes made after the backup require reconciliation. Keep any previous hosting database separate until cutover is complete.
