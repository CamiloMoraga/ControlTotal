import "dotenv/config";
import { defineConfig } from "prisma/config";
import { parsePostgresConnectionUrl } from "./src/lib/postgres-connection";

const directConnection = parsePostgresConnectionUrl(process.env.DIRECT_URL, "DIRECT_URL");

export default defineConfig({
  schema: "prisma/schema.prisma",
  migrations: {
    path: "prisma/migrations",
    seed: "prisma db execute --file prisma/seed.sql",
  },
  // Schema-only commands work without a datasource URL; data commands fail without it.
  ...(directConnection ? { datasource: { url: directConnection.url } } : {}),
});
