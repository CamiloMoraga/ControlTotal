import { isIP } from "node:net";

type PostgresUrlVariable = "DATABASE_URL" | "DIRECT_URL";

const loopbackHosts = new Set(["localhost", "127.0.0.1", "::1"]);
const dnsLabel = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/i;

export function parsePostgresConnectionUrl(value: string | undefined, variable: PostgresUrlVariable) {
  const connectionString = value?.trim();
  if (!connectionString) return undefined;

  const invalidUrl = `${variable} debe ser una URL PostgreSQL válida con host, usuario, contraseña y base`;
  const url = URL.parse(connectionString);
  if (!url?.hostname || (url.protocol !== "postgres:" && url.protocol !== "postgresql:")
    || /[\s#\\\p{Cc}]/u.test(connectionString)) {
    throw new Error(invalidUrl);
  }

  const host = (url.hostname.startsWith("[") ? url.hostname.slice(1, -1) : url.hostname).toLowerCase();
  const port = Number(url.port || "5432");
  if ((!isIP(host) && (host.length > 253 || !host.split(".").every((label) => dnsLabel.test(label))))
    || port < 1 || port > 65_535) {
    throw new Error(invalidUrl);
  }

  // WHATWG URL accepts malformed percent escapes that PostgreSQL clients may reject.
  let user: string;
  let password: string;
  let database: string;
  try {
    user = decodeURIComponent(url.username);
    password = decodeURIComponent(url.password);
    database = decodeURIComponent(url.pathname.slice(1));
  } catch {
    throw new Error(invalidUrl);
  }
  if ([user, password, database].some((part) => !part || /\p{Cc}/u.test(part)) || database.includes("/")) {
    throw new Error(invalidUrl);
  }

  const direct = variable === "DIRECT_URL";
  const loopback = loopbackHosts.has(host);
  const allowed = new Set(direct ? ["schema", "sslmode", "sslaccept"] : ["schema", "sslmode"]);
  const seen = new Set<string>();
  for (const key of url.searchParams.keys()) {
    if (!allowed.has(key) || seen.has(key)) {
      throw new Error(`${variable} contiene parámetros no permitidos o repetidos`);
    }
    seen.add(key);
  }
  const schema = url.searchParams.get("schema");
  if (schema !== null && schema !== "public") {
    throw new Error(`${variable} sólo admite schema=public`);
  }

  const sslmode = url.searchParams.get("sslmode");
  const sslaccept = url.searchParams.get("sslaccept");
  if (loopback) {
    if ((sslmode !== null && sslmode !== "disable") || sslaccept !== null) {
      throw new Error(`${variable} en loopback sólo admite el perfil local sin TLS`);
    }
    if (direct) url.searchParams.set("sslmode", "disable");
  } else if (direct) {
    if (sslmode !== "require" || sslaccept !== "strict") {
      throw new Error("DIRECT_URL fuera de loopback exige sslmode=require y sslaccept=strict");
    }
  } else if (sslmode !== "verify-full") {
    throw new Error("DATABASE_URL fuera de loopback exige sslmode=verify-full");
  }

  url.port = String(port);
  return { url: url.href, host, port, user, password, database, loopback };
}
