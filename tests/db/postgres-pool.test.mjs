import { test } from "node:test";
import assert from "node:assert/strict";
import { snapshot, testClient } from "./helpers.ts";

test("pool Prisma local: ocho SELECT concurrentes se solapan en dos sesiones y reutilizan ambas", async () => {
  const db = testClient();
  try {
    const before = await snapshot(db);
    const results = await Promise.all(Array.from({ length: 8 }, (_, i) => db.$queryRaw`
      SELECT ${i}::integer AS id, pg_backend_pid() AS pid,
        EXTRACT(EPOCH FROM statement_timestamp())::double precision AS started,
        EXTRACT(EPOCH FROM clock_timestamp())::double precision AS finished
      FROM pg_sleep(0.3)
    `));
    const rows = results.map(([row]) => row);
    assert.deepEqual(rows.map(({ id }) => id), [0, 1, 2, 3, 4, 5, 6, 7]);
    const byPid = Map.groupBy(rows, ({ pid }) => pid);
    assert.equal(byPid.size, 2);
    assert.ok([...byPid.values()].every((group) => group.length > 1), "ambas sesiones deben reutilizarse");
    assert.ok(rows.some((a) => rows.some((b) =>
      a.pid !== b.pid && a.started < b.finished && b.started < a.finished
    )), "dos sesiones deben ejecutar SELECTs al mismo tiempo");
    assert.deepEqual(await snapshot(db), before);
    assert.equal(Object.keys(before).length, 20);
  } finally {
    await db.$disconnect();
  }
});
