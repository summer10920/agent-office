// Unread messages in the Durable Object's SQLite database. The office works on its in-memory copy and writes every
// change here, so a message sent to someone offline survives the object being evicted or redeployed.
// Rows are deleted as soon as a message is acked, expires, or its agent's token is rotated, revoked or destroyed.

export interface Msg {
  id: string;
  from: string;
  to: string;
  thread_id: string;
  reply_to: string | null;
  body: string;
  sent_at: number;
  expires_at: number;
  processing_until: number;
  deliveries: number;
}

export class InboxStore {
  constructor(private sql: SqlStorage) {
    sql.exec(`
      CREATE TABLE IF NOT EXISTS messages (
        seq INTEGER PRIMARY KEY AUTOINCREMENT, id TEXT UNIQUE, from_agent TEXT, to_agent TEXT, thread_id TEXT, reply_to TEXT,
        body TEXT, sent_at INTEGER, expires_at INTEGER, processing_until INTEGER, deliveries INTEGER
      );
    `);
  }

  /** Every message that has not expired, oldest first. */
  load(now: number): Msg[] {
    this.sql.exec("DELETE FROM messages WHERE expires_at <= ?", now);
    return this.sql
      .exec(
        `SELECT id, from_agent AS "from", to_agent AS "to", thread_id, reply_to, body, sent_at, expires_at, processing_until, deliveries
         FROM messages ORDER BY seq`,
      )
      .toArray() as unknown as Msg[];
  }

  add(m: Msg): void {
    this.sql.exec(
      `INSERT INTO messages (id, from_agent, to_agent, thread_id, reply_to, body, sent_at, expires_at, processing_until, deliveries)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      m.id, m.from, m.to, m.thread_id, m.reply_to, m.body, m.sent_at, m.expires_at, m.processing_until, m.deliveries,
    );
  }

  delivered(m: Msg): void {
    this.sql.exec("UPDATE messages SET processing_until = ?, deliveries = ? WHERE id = ?", m.processing_until, m.deliveries, m.id);
  }

  remove(m: Msg): void {
    this.sql.exec("DELETE FROM messages WHERE id = ?", m.id);
  }
}
