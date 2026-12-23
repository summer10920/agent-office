/** Rows of a query, typed by the caller: SQLite does not know our row types. */
export const rows = <T>(sql: SqlStorage, query: string, ...bindings: unknown[]): T[] => sql.exec(query, ...bindings).toArray() as unknown as T[];

export const hex = (bytes: Uint8Array | ArrayBuffer): string => [...new Uint8Array(bytes)].map((b) => b.toString(16).padStart(2, "0")).join("");

/** Text from untrusted JSON; anything else becomes "". */
export const text = (v: unknown): string => (typeof v === "string" ? v : "");
