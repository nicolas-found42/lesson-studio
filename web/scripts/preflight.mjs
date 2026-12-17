import { readFileSync, accessSync, constants } from "node:fs";
import { parseEnv } from "node:util";
import { isAbsolute } from "node:path";
import { DatabaseSync } from "node:sqlite";

const [web, worker] = process.argv.slice(2).map((path) => parseEnv(readFileSync(path, "utf8")));
if (!web || !worker) throw Error("Pass web.env and worker.env paths");
if (!web.RENDER_TOKEN || web.RENDER_TOKEN.length < 16 || web.RENDER_TOKEN !== worker.RENDER_TOKEN)
  throw Error("Use the same private RENDER_TOKEN of at least 16 characters for both services.");
if (!isAbsolute(web.STUDIO_DATA_DIR || "") || web.STUDIO_DATA_DIR !== worker.STUDIO_DATA_DIR)
  throw Error("Both services need the same absolute STUDIO_DATA_DIR.");
accessSync(web.STUDIO_DATA_DIR, constants.R_OK | constants.W_OK | constants.X_OK);
if (web.REQUIRE_APPROVAL !== "true" || new URL(web.STUDIO_ORIGIN).protocol !== "https:")
  throw Error("The team service requires HTTPS and REQUIRE_APPROVAL=true.");
if (worker.APP_URL !== "http://127.0.0.1:3000") throw Error("The worker must point to the web service on port 3000.");
if ((web.AI_PROVIDER === "openrouter" || web.IMAGE_PROVIDER === "openrouter") && !web.OPENROUTER_API_KEY)
  throw Error("Set OPENROUTER_API_KEY.");
if (web.AI_PROVIDER === "openrouter" && !web.AI_MODEL) throw Error("Choose an AI_MODEL.");
if (!!web.GOOGLE_CLIENT_ID !== !!web.GOOGLE_CLIENT_SECRET) throw Error("Set both Google sign-in options or omit both.");
const db = new DatabaseSync(":memory:");
db.exec(readFileSync("lib/sqlite/schema.sql", "utf8"));
db.close();
console.log("Configuration and SQLite schema checked. Provider connectivity still needs a live run.");
