import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "@/generated/prisma/client";
import { parsePostgresConnectionUrl } from "./postgres-connection";

function createPgAdapter() {
  const connection = parsePostgresConnectionUrl(process.env.DATABASE_URL, "DATABASE_URL");
  if (!connection) {
    throw new Error("DATABASE_URL es obligatoria para conectar Prisma a PostgreSQL");
  }
  // pg otherwise inherits these session startup settings even with a structured config.
  if (process.env.PGOPTIONS || process.env.PGREPLICATION) {
    throw new Error("Prisma no admite PGOPTIONS ni PGREPLICATION");
  }
  const { host, port, user, password, database, loopback } = connection;
  return new PrismaPg({
    host,
    port,
    user,
    password,
    database,
    ssl: loopback ? false : { rejectUnauthorized: true },
    sslnegotiation: "postgres",
    max: 2,
    connectionTimeoutMillis: 5_000,
    idleTimeoutMillis: 5_000,
  }, { schema: "public" });
}

// Scripts and tests own this client and must call $disconnect() in finally.
export function createPrismaClient({ deferAdapter = false } = {}) {
  if (typeof window !== "undefined") {
    throw new Error("Prisma sólo puede ejecutarse en el servidor Node.js");
  }

  return new PrismaClient({
    // Keep Prisma's client and methods intact; resolve the runtime URL on connect.
    adapter: deferAdapter
      ? {
          provider: "postgres",
          adapterName: "@prisma/adapter-pg",
          connect: async () => createPgAdapter().connect(),
        }
      : createPgAdapter(),
  });
}
