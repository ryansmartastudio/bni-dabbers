function getNestedMessage(error: unknown): string {
  if (!(error instanceof Error)) return "Could not connect to the database.";

  const parts = [error.message];
  let current: unknown = error;

  while (current && typeof current === "object" && "cause" in current) {
    current = (current as { cause?: unknown }).cause;
    if (current instanceof Error) {
      parts.push(current.message);
    }
  }

  return parts.join(" ");
}

/**
 * "The database is not set up for this yet", said explicitly.
 *
 * Everything else in this file guesses from the wording of somebody else's
 * error. When we are the ones throwing, we can simply say so, and the guess
 * does not have to be made to cover us.
 */
export class DatabaseSetupError extends Error {
  readonly isDatabaseSetupError = true;

  constructor(message: string) {
    super(message);
    this.name = "DatabaseSetupError";
  }
}

export function isDatabaseSetupError(error: unknown): boolean {
  if (error instanceof DatabaseSetupError) return true;

  const message = getNestedMessage(error).toLowerCase();

  return (
    message.includes("database_url") ||
    message.includes("connection string") ||
    message.includes("password authentication failed") ||
    message.includes("failed query") ||
    message.includes("relation") ||
    message.includes("does not exist")
  );
}

export type DatabaseLoadResult<T> =
  | { ok: true; data: T }
  | { ok: false; setupError: string };

export async function loadWithDatabaseSetupFallback<T>(
  loader: () => Promise<T>,
): Promise<DatabaseLoadResult<T>> {
  try {
    const data = await loader();
    return { ok: true, data };
  } catch (error) {
    if (isDatabaseSetupError(error)) {
      return { ok: false, setupError: getDatabaseSetupMessage(error) };
    }

    throw error;
  }
}

export function getDatabaseSetupMessage(error: unknown): string {
  const message = getNestedMessage(error);

  if (message.toLowerCase().includes("password authentication failed")) {
    return "Neon rejected the database password. Copy a fresh connection string from the Neon dashboard into Vercel's DATABASE_URL. If your password contains special characters (@, #, /, etc.), URL-encode them or reset the password in Neon.";
  }

  if (message.toLowerCase().includes("does not exist")) {
    if (message.toLowerCase().includes("column")) {
      return "The database schema is out of date. Run npm run db:push against production to apply the latest migrations.";
    }

    return "Database tables have not been created yet. Run npm run db:push against production, then npm run db:seed.";
  }

  return message;
}
