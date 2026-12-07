import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "@/generated/prisma/client";

function createPgAdapter() {
  const connectionString = process.env.DATABASE_URL?.trim();
  if (!connectionString) {
    throw new Error("DATABASE_URL es obligatoria para conectar Prisma a PostgreSQL local");
  }
  const url = URL.parse(connectionString);
  if (!url?.hostname || (url.protocol !== "postgres:" && url.protocol !== "postgresql:")) {
    throw new Error("DATABASE_URL debe ser una URL PostgreSQL válida con host");
  }
  return new PrismaPg({ connectionString });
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
