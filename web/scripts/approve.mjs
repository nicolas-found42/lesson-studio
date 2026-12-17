import { DatabaseSync } from "node:sqlite";
import { join } from "node:path";
import { homedir } from "node:os";
import { existsSync } from "node:fs";

if (existsSync(".env.local")) process.loadEnvFile(".env.local");
const path = join(process.env.STUDIO_DATA_DIR || join(homedir(), ".lesson-studio/data"), "studio.sqlite");
if (!existsSync(path)) throw Error("Database not found. Check STUDIO_DATA_DIR.");
const db = new DatabaseSync(path);
const id = process.argv[2];
if (!id) {
  console.table(db.prepare("SELECT id,email,display_name FROM accounts WHERE approved=0 AND suspended=0").all());
} else {
  const row = db.prepare("UPDATE accounts SET approved=1 WHERE id=? AND suspended=0 RETURNING email").get(id);
  if (!row) throw Error("No active account with that ID.");
  console.log("Approved", row.email);
}
db.close();
