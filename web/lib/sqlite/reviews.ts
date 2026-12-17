import type { DatabaseSync } from "node:sqlite";
import { transaction } from "./database";

// Review access never confers lesson access, even for another render of the same script.
const activeReview = `
  FROM draft_reviews r
  JOIN entries v ON v.id=r.video_id AND v.kind='video'
  JOIN lessons l ON l.id=v.lesson_id
  JOIN accounts o ON o.id=v.owner_id
  JOIN accounts a ON a.id=r.reviewer
  WHERE o.suspended=0 AND a.suspended=0 AND o.approved=1 AND a.approved=1
  AND json_extract(l.body,'$.final_video_id') IS NOT v.id
      AND NOT (json_type(l.body,'$.final_video_id') IS NULL AND json_extract(l.body,'$.stage')='published')`;

export class Reviews {
  constructor(private db: DatabaseSync, private actor: string) {}

  inbox() {
    return this.db.prepare(`SELECT v.id, r.title
      ${activeReview} AND r.reviewer=? ORDER BY v.created_at DESC`).all(this.actor)
      .map(row => ({ id: String(row.id), title: String(row.title) }));
  }

  reviewer(video: string) {
    const row = this.db.prepare(`SELECT a.email, r.review_id FROM draft_reviews r JOIN accounts a ON a.id=r.reviewer
      JOIN entries v ON v.id=r.video_id WHERE v.owner_id=? AND v.id=?`).get(this.actor, video);
    return row ? { email: String(row.email), review: String(row.review_id) } : undefined;
  }

  invite(video: string, email: string) {
    return this.db.prepare(`INSERT INTO draft_reviews(video_id,review_id,title,reviewer)
      SELECT v.id,?,json_extract(l.body,'$.title'),a.id FROM entries v JOIN lessons l ON l.id=v.lesson_id
      JOIN accounts o ON o.id=v.owner_id JOIN accounts a ON a.email=?
      WHERE v.id=? AND v.kind='video' AND v.owner_id=? AND o.id<>a.id
      AND a.suspended=0 AND a.approved=1 AND o.suspended=0 AND o.approved=1
      AND json_extract(l.body,'$.final_video_id') IS NOT v.id
      AND NOT (json_type(l.body,'$.final_video_id') IS NULL AND json_extract(l.body,'$.stage')='published')
      ON CONFLICT DO NOTHING`).run(crypto.randomUUID(), email.trim(), video, this.actor).changes > 0;
  }

  close(video: string, review: string) {
    return this.db.prepare(`DELETE FROM draft_reviews WHERE video_id=? AND review_id=?
      AND EXISTS (SELECT 1 FROM entries WHERE id=video_id AND owner_id=?)`).run(video, review, this.actor).changes > 0;
  }

  access(video: string) {
    const row = this.db.prepare(`SELECT v.lesson_id, v.owner_id, r.title, r.review_id,
      json_extract(v.body,'$.storage_path') path, json_extract(v.body,'$.seconds') seconds
      ${activeReview} AND v.id=? AND (v.owner_id=? OR r.reviewer=?)`).get(video, this.actor, this.actor);
    return row ? {
      review: String(row.review_id), lesson: String(row.lesson_id), title: String(row.title), path: String(row.path),
      seconds: Number(row.seconds), owner: this.actor === row.owner_id,
    } : null;
  }

  notes(video: string) {
    return this.db.prepare(`SELECT n.rowid id, n.author, n.seconds, n.note FROM draft_notes n
      WHERE n.video_id=? AND EXISTS (SELECT 1 ${activeReview} AND v.id=n.video_id AND (v.owner_id=? OR r.reviewer=?))
      ORDER BY n.seconds,n.rowid`).all(video, this.actor, this.actor).map(row => ({
        id: Number(row.id), mine: row.author === this.actor, seconds: Number(row.seconds), note: String(row.note),
      }));
  }

  comment(video: string, review: string, seconds: number, text: string) {
    return transaction(this.db, () => {
      const info = this.access(video);
      const note = text.trim();
      if (!info || info.review !== review || !note || note.length > 1000 || !Number.isFinite(seconds) || seconds < 0 || seconds > info.seconds) return false;
      this.db.prepare("INSERT INTO draft_notes VALUES(?,?,?,?)").run(video, this.actor, seconds, note);
      return true;
    });
  }
}
