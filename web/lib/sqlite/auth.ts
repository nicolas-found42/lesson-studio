import { createHash, randomBytes, scrypt, timingSafeEqual } from "node:crypto";
import type { DatabaseSync } from "node:sqlite";
import { requireApproval } from "@/lib/config";
import type { Choice } from "@/lib/ai/catalog/types";

export type Profile = {
  id: string;
  email: string;
  display_name: string | null;
  writing_model: Choice | null;
  approved: boolean;
  suspended: boolean;
  daily_render_limit: number;
};

const digest = (s: string) => createHash("sha256").update(s).digest("hex");
export const randomToken = () => randomBytes(32).toString("base64url");
export const lifetime = 7 * 24 * 60 * 60;

export async function passwordHash(password: string, salt = randomToken()): Promise<string> {
  const key = await new Promise<Buffer>((resolve, reject) => {
    scrypt(password, salt, 64, { N: 131072, r: 8, p: 1, maxmem: 160 * 1024 ** 2 }, (error, result) =>
      error ? reject(error) : resolve(result),
    );
  });
  return salt + "." + key.toString("hex");
}

export async function authenticate(db: DatabaseSync, email: string, password: string) {
  const row = db.prepare("SELECT id,password_hash FROM accounts WHERE email=?").get(email);
  const hash = String(row?.password_hash || "");
  const candidate = await passwordHash(password, hash.split(".")[0] || randomToken());
  if (!row || !hash || hash.length !== candidate.length || !timingSafeEqual(Buffer.from(hash), Buffer.from(candidate))) return null;
  return String(row.id);
}

export function register(db: DatabaseSync, email: string, name: string, credential: { password: string } | { google: string }) {
  const google = "google" in credential ? credential.google : null;
  if (google) {
    const existing = db.prepare("SELECT id FROM accounts WHERE google_id=?").get(google);
    if (existing) return String(existing.id);
  }
  const id = crypto.randomUUID();
  const written = db
    .prepare(
      `INSERT INTO accounts(id,email,display_name,password_hash,google_id,approved)
    VALUES(?,?,?,?,?,?) ON CONFLICT DO NOTHING`,
    )
    .run(id, email, name, "password" in credential ? credential.password : null, google, +!requireApproval());
  return written.changes ? id : null;
}

export function newSession(db: DatabaseSync, user: string) {
  const token = randomToken();
  db.prepare("DELETE FROM sessions WHERE expires<=?").run(Date.now());
  db.prepare("INSERT INTO sessions VALUES(?,?,?)").run(digest(token), user, Date.now() + lifetime * 1000);
  return token;
}

export function revoke(db: DatabaseSync, token: string) {
  db.prepare("DELETE FROM sessions WHERE digest=?").run(digest(token));
}

export function sessionProfile(db: DatabaseSync, token: string): Profile | null {
  const row = db
    .prepare(
      `SELECT id,email,display_name,writing_model,approved,suspended,daily_render_limit
    FROM accounts JOIN sessions ON accounts.id=sessions.owner_id WHERE digest=? AND expires>?`,
    )
    .get(digest(token), Date.now());
  return row
    ? {
        id: String(row.id),
        email: String(row.email),
        display_name: row.display_name ? String(row.display_name) : null,
        writing_model: row.writing_model ? JSON.parse(String(row.writing_model)) : null,
        approved: !!row.approved,
        suspended: !!row.suspended,
        daily_render_limit: Number(row.daily_render_limit),
      }
    : null;
}
