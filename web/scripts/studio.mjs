import { spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { existsSync } from "node:fs";
import { homedir } from "node:os";
import { join, resolve } from "node:path";
import { setTimeout as pause } from "node:timers/promises";

if (existsSync(".env.local")) process.loadEnvFile(".env.local");
const env = process.env;
const host = "127.0.0.1";
const port = env.PORT || "3100";
const origin = `http://${host}:${port}`;
const home = join(homedir(), ".lesson-studio");
const python = env.STUDIO_PYTHON || join(home, "venv", process.platform === "win32" ? "Scripts/python.exe" : "bin/python");
if (!existsSync(python)) throw Error("Install the video worker first. See README.md or set STUDIO_PYTHON to its Python executable.");
const worker = resolve("../worker");
const common = {
  STUDIO_DATA_DIR: resolve(env.STUDIO_DATA_DIR || join(home, "data")),
  RENDER_TOKEN: randomBytes(32).toString("hex"),
};
const children = new Set();
let stopping = false;
function stop(code) {
  if (stopping) return;
  stopping = true;
  process.exitCode = code;
  for (const child of children) child.kill();
}
function start(program, args, cwd, env) {
  const child = spawn(program, args, { cwd, env, stdio: "inherit" });
  children.add(child);
  child.on("error", (error) => {
    console.error(error.message);
    stop(1);
  });
  child.on("exit", (code) => {
    children.delete(child);
    stop(code || 1);
  });
}
process.on("SIGINT", () => stop(0));
process.on("SIGTERM", () => stop(0));

const mode = process.argv.includes("--dev") ? "dev" : "start";
start(process.execPath, ["node_modules/next/dist/bin/next", mode, "-H", host, "-p", port], process.cwd(), {
  ...env,
  ...common,
  STUDIO_ORIGIN: env.STUDIO_ORIGIN || origin,
});

// Avoid claiming queued jobs while Next is still starting up.
for (let i = 0; !stopping; i++) {
  if (i === 90) {
    console.error("Studio could not start at " + origin);
    stop(1);
    break;
  }
  await pause(500);
  const response = await fetch(origin + "/login", { signal: AbortSignal.timeout(2000) }).catch(() => null);
  await response?.body?.cancel();
  if (!response?.ok || stopping) continue;
  const workerEnv = { ...common, APP_URL: origin };
  for (const name of [
    "PATH",
    "HOME",
    "TMPDIR",
    "TEMP",
    "TMP",
    "USERPROFILE",
    "LOCALAPPDATA",
    "APPDATA",
    "SYSTEMROOT",
    "CAPTION_FONT",
    "PLAYWRIGHT_BROWSERS_PATH",
    "KOKORO_MODEL_DIR",
    "RENDER_WORKERS",
  ]) {
    if (env[name]) workerEnv[name] = env[name];
  }
  start(python, ["-u", "-m", "render.worker"], worker, workerEnv);
  console.log("Lesson Studio at " + origin);
  break;
}
