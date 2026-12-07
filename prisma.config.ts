import "dotenv/config";
import { defineConfig } from "prisma/config";

const databaseUrl = process.env.DATABASE_URL?.trim();

export default defineConfig({
  schema: "prisma/schema.prisma",
  migrations: {
    path: "prisma/migrations",
    seed: "prisma db execute --file prisma/seed.sql",
  },
  // Generation and validation only need the schema. Data commands require a URL.
  ...(databaseUrl ? { datasource: { url: databaseUrl } } : {}),
});
