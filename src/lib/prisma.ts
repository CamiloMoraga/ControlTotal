import "server-only";
import { createPrismaClient } from "@/lib/prisma-client";

const globalForPrisma = globalThis as unknown as {
  controlTotalPrisma?: ReturnType<typeof createPrismaClient>;
};

// Next evaluates this module during build; require the database only on first use.
export const prisma = globalForPrisma.controlTotalPrisma
  ?? createPrismaClient({ deferAdapter: true });

if (process.env.NODE_ENV !== "production") {
  globalForPrisma.controlTotalPrisma = prisma;
}
