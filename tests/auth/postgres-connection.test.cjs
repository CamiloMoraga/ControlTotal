const { test } = require("node:test");
const assert = require("node:assert/strict");
const { moduleLoader } = require("./load-module.cjs");

const helper = "src/lib/postgres-connection.ts";
const factory = "src/lib/prisma-client.ts";
const singleton = "src/lib/prisma.ts";
const { parsePostgresConnectionUrl: parse } = moduleLoader()(helper);

const local = "postgresql://qa-user:qa%40secret@LOCALHOST:5434/controltotal_dev";
const direct = "postgres://cli-user:cli-secret@[::1]/cli_db?schema=public";
const remote = "postgres://qa-user:qa-secret@pool.example.test/qa_db";
const keys = ["DATABASE_URL", "DIRECT_URL", "PGOPTIONS", "PGREPLICATION", "NODE_ENV"];

async function withEnv(values, fn) {
  const before = Object.fromEntries(keys.map((key) => [key, process.env[key]]));
  function set(env) {
    for (const key of keys) {
      if (env[key] === undefined) delete process.env[key];
      else process.env[key] = env[key];
    }
  }
  set(values);
  try {
    await fn();
  } finally {
    set(before);
  }
}

function safeError(expected) {
  return (error) => {
    assert.match(error.message, expected);
    assert.doesNotMatch(String(error.stack), /qa-user|qa-secret|qa%40secret|qa@secret|cli-secret|pool\.example\.test|postgres(?:ql)?:\/\//);
    return true;
  };
}

function doubles() {
  const calls = { adapter: [], clients: [], connects: 0 };
  const overrides = {
    "@prisma/adapter-pg": { PrismaPg: class {
      constructor(config, options) { calls.adapter.push({ config, options }); }
      async connect() { calls.connects++; }
    } },
    "@/generated/prisma/client": { PrismaClient: class {
      constructor({ adapter }) { this.adapter = adapter; calls.clients.push(this); }
    } },
    "dotenv/config": {},
  };
  return { calls, load: () => moduleLoader(overrides) };
}

test("URL PostgreSQL: normaliza host, puerto por defecto y componentes codificados", () => {
  const actual = parse(`  ${local}?schema=public  `, "DATABASE_URL");
  assert.equal(actual.host, "localhost");
  assert.equal(actual.port, 5434);
  assert.equal(actual.user, "qa-user");
  assert.equal(actual.password, "qa@secret");
  assert.equal(actual.database, "controltotal_dev");
  assert.equal(actual.loopback, true);
  const cli = parse(direct, "DIRECT_URL");
  assert.equal(cli.host, "::1");
  assert.equal(cli.port, 5432);
  assert.equal(cli.loopback, true);
  assert.equal(new URL(cli.url).searchParams.get("sslmode"), "disable");
  for (const absent of [undefined, "", " \t "]) {
    assert.equal(parse(absent, "DATABASE_URL"), undefined);
    assert.equal(parse(absent, "DIRECT_URL"), undefined);
  }
  for (const port of [1, 65535]) {
    assert.equal(parse(local.replace(":5434", `:${port}`), "DATABASE_URL").port, port);
  }
});

const invalid = {
  sintaxis: "no es una URL",
  protocolo: local.replace("postgresql:", "https:"),
  host: "postgresql:///qa_db",
  DNS: local.replace("LOCALHOST", "-bad.example.test"),
  "puerto cero": local.replace(":5434", ":0"),
  "puerto fuera de rango": local.replace(":5434", ":65536"),
  usuario: "postgresql://:qa-secret@localhost/qa_db",
  contraseña: "postgresql://qa-user@localhost/qa_db",
  base: "postgresql://qa-user:qa-secret@localhost/",
  "base con separador codificado": `${local}%2Fother`,
  "escape inválido": local.replace("%40", "%XY"),
  "control codificado": local.replace("%40", "%00"),
  "espacio interno": local.replace("qa-user", "qa user"),
  fragmento: `${local}#qa-secret`,
};

for (const [name, value] of Object.entries(invalid)) {
  test(`URL inválida (${name}): ambos drivers rechazan sin divulgar la entrada`, () => {
    for (const key of ["DATABASE_URL", "DIRECT_URL"]) {
      assert.throws(() => parse(value, key), safeError(new RegExp(`^${key} debe ser`)));
    }
  });
}

test("Query allowlist: schema=public, sin parámetros repetidos ni overrides del driver", () => {
  for (const key of ["DATABASE_URL", "DIRECT_URL"]) {
    for (const query of ["schema=other", "schema=", "schema=public&schema=public", "schema=public&%73chema=public",
      "options=-c", "host=example.test", "user=other", "ssl=1", "sslnegotiation=direct", "connect_timeout=10",
      "connection_limit=10", "sslrootcert=somepath"]) {
      assert.throws(() => parse(`${local}?${query}`, key), safeError(/parámetros no permitidos|sólo admite schema=public/));
    }
  }
  assert.throws(() => parse(`${local}?sslaccept=strict`, "DATABASE_URL"), safeError(/parámetros no permitidos/));
});

test("TLS sintético: perfil loopback sin TLS y perfiles estrictos distintos fuera de loopback", () => {
  for (const key of ["DATABASE_URL", "DIRECT_URL"]) {
    assert.equal(parse(`${local}?sslmode=disable`, key).loopback, true);
    assert.throws(() => parse(`${local}?sslmode=require`, key), safeError(/loopback/));
  }
  assert.throws(() => parse(`${local}?sslaccept=strict`, "DIRECT_URL"), safeError(/loopback/));
  assert.equal(parse(`${remote}?sslmode=verify-full`, "DATABASE_URL").loopback, false);
  const cli = new URL(parse(`${remote}?sslmode=require&sslaccept=strict`, "DIRECT_URL").url);
  assert.equal(cli.searchParams.get("sslmode"), "require");
  assert.equal(cli.searchParams.get("sslaccept"), "strict");
  for (const query of ["", "?sslmode=disable", "?sslmode=require", "?sslmode=verify-ca"]) {
    assert.throws(() => parse(remote + query, "DATABASE_URL"), safeError(/exige sslmode=verify-full/));
  }
  for (const query of ["", "?sslmode=require", "?sslmode=require&sslaccept=accept_invalid_certs", "?sslmode=verify-full&sslaccept=strict"]) {
    assert.throws(() => parse(remote + query, "DIRECT_URL"), safeError(/exige sslmode=require y sslaccept=strict/));
  }
});

test("Runtime usa sólo DATABASE_URL y entrega pg estructurado, pool fijo y schema público", async () => {
  for (const [value, host, port, password, database, ssl] of [
    [local, "localhost", 5434, "qa@secret", "controltotal_dev", false],
    [`${remote}?sslmode=verify-full`, "pool.example.test", 5432, "qa-secret", "qa_db", { rejectUnauthorized: true }],
  ]) {
    await withEnv({ DATABASE_URL: value, DIRECT_URL: direct }, () => {
      const { calls, load } = doubles();
      load()(factory).createPrismaClient();
      assert.deepEqual(calls.adapter, [{
        config: { host, port, user: "qa-user", password, database, ssl, sslnegotiation: "postgres",
          max: 2, connectionTimeoutMillis: 5000, idleTimeoutMillis: 5000 },
        options: { schema: "public" },
      }]);
      assert.equal(calls.connects, 0);
    });
  }
  for (const value of [undefined, "", " \t ", "invalid"]) {
    await withEnv({ DATABASE_URL: value, DIRECT_URL: direct }, () => {
      const { calls, load } = doubles();
      assert.throws(() => load()(factory).createPrismaClient(), safeError(/^DATABASE_URL/));
      assert.equal(calls.adapter.length, 0);
    });
  }
});

test("CLI usa sólo DIRECT_URL; ausencia permite config sin datasource, URL inválida falla sin fallback", async () => {
  for (const value of [direct, undefined, "", " \t ", "invalid"]) {
    await withEnv({ DATABASE_URL: local, DIRECT_URL: value }, () => {
      const { load } = doubles();
      const config = () => load()("prisma.config.ts").default;
      if (value === "invalid") assert.throws(config, safeError(/^DIRECT_URL/));
      else assert.equal(config().datasource?.url, value === direct ? parse(direct, "DIRECT_URL").url : undefined);
    });
  }
});

test("PGOPTIONS y PGREPLICATION se rechazan en runtime antes de construir pg", async () => {
  for (const key of ["PGOPTIONS", "PGREPLICATION"]) {
    await withEnv({ DATABASE_URL: local, [key]: "qa-secret" }, () => {
      const { calls, load } = doubles();
      assert.throws(() => load()(factory).createPrismaClient(), safeError(/PGOPTIONS ni PGREPLICATION/));
      assert.equal(calls.adapter.length, 0);
    });
  }
});

test("Singleton de servidor: recarga conserva cliente; conexión diferida lee DATABASE_URL en primer uso", async () => {
  const globalKey = "controlTotalPrisma";
  const before = Object.getOwnPropertyDescriptor(globalThis, globalKey);
  delete globalThis[globalKey];
  try {
    await withEnv({ NODE_ENV: "development", DIRECT_URL: direct }, async () => {
      const { calls, load } = doubles();
      const { prisma } = load()(singleton);
      assert.equal(load()(singleton).prisma, prisma);
      assert.equal(calls.clients.length, 1);
      assert.equal(calls.adapter.length, 0);
      assert.equal(calls.connects, 0);
      await assert.rejects(prisma.adapter.connect(), safeError(/^DATABASE_URL/));
      process.env.DATABASE_URL = local;
      await prisma.adapter.connect();
      assert.equal(calls.adapter.length, 1);
      assert.equal(calls.connects, 1);
    });
  } finally {
    if (before) Object.defineProperty(globalThis, globalKey, before);
    else delete globalThis[globalKey];
  }
});
