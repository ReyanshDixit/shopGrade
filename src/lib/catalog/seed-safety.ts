const LOCAL_DATABASE_HOSTS = new Set(["localhost", "127.0.0.1", "::1", "postgres"]);

export function assertSafeSeedTarget(env: NodeJS.ProcessEnv = process.env): void {
  if (env.NODE_ENV === "production") {
    throw new Error("Demo seeding is disabled in production");
  }
  if (!env.DATABASE_URL) {
    throw new Error("DATABASE_URL is required to seed the local database");
  }

  let hostname: string;
  try {
    hostname = new URL(env.DATABASE_URL).hostname.replace(/^\[|\]$/g, "");
  } catch {
    throw new Error("DATABASE_URL must be a valid PostgreSQL connection URL");
  }

  if (
    !LOCAL_DATABASE_HOSTS.has(hostname) &&
    env.SEED_ALLOW_REMOTE_DATABASE !== "true"
  ) {
    throw new Error(
      "Refusing to seed a non-local database; set SEED_ALLOW_REMOTE_DATABASE=true only for an intentional non-production demo database",
    );
  }
}
