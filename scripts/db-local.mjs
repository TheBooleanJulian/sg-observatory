// Local Postgres for tests, without installing a server: uses a folder of Postgres binaries (PG_BIN, e.g. the
// ones shipped in the pgserver Python package). Creates the cluster in .pgdata on first run, starts it on
// port 54330, creates the database and applies db/migrations in order.
//
//   PG_BIN=/path/to/pginstall/bin npm run db:local          start (and migrate)
//   PG_BIN=/path/to/pginstall/bin npm run db:local -- stop  stop
//
// Then: TEST_DATABASE_URL=postgres://postgres@127.0.0.1:54330/sg_observatory npm test

import { execFileSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { createRequire } from "node:module";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const binDir = process.env.PG_BIN;
if (!binDir) {
  console.error("Set PG_BIN to a folder containing initdb, pg_ctl and postgres.");
  process.exit(1);
}
const exe = (name) => join(binDir, process.platform === "win32" ? `${name}.exe` : name);
const dataDir = join(root, ".pgdata");
const port = "54330";
const run = (name, args) => execFileSync(exe(name), args, { stdio: "inherit" });

if (process.argv[2] === "stop") {
  run("pg_ctl", ["-D", dataDir, "stop", "-m", "fast"]);
  process.exit(0);
}

if (!existsSync(join(dataDir, "PG_VERSION"))) {
  run("initdb", ["-D", dataDir, "-U", "postgres", "--auth=trust", "--encoding=UTF8", "--no-locale"]);
}
try {
  execFileSync(exe("pg_ctl"), ["-D", dataDir, "status"], { stdio: "ignore" });
} catch {
  // stdio "ignore": the server inherits pg_ctl's handles, and an inherited pipe would keep this script waiting.
  execFileSync(exe("pg_ctl"), ["-D", dataDir, "-l", join(dataDir, "server.log"), "-o", `-p ${port} -h 127.0.0.1`, "-w", "start"], {
    stdio: "ignore",
  });
}

const require = createRequire(join(root, "apps/worker/package.json"));
const postgres = require("postgres");
const admin = postgres(`postgres://postgres@127.0.0.1:${port}/postgres`, { max: 1, onnotice: () => {} });
const [{ exists }] = await admin`select exists (select 1 from pg_database where datname = 'sg_observatory') as exists`;
if (!exists) await admin`create database sg_observatory`;
await admin.end();

const sql = postgres(`postgres://postgres@127.0.0.1:${port}/sg_observatory`, { max: 1, onnotice: () => {} });
const migrations = readdirSync(join(root, "db/migrations")).filter((f) => f.endsWith(".sql")).sort();
for (const file of migrations) {
  await sql.unsafe(readFileSync(join(root, "db/migrations", file), "utf8"));
  console.log(`applied ${file}`);
}
await sql.end();
console.log(`TEST_DATABASE_URL=postgres://postgres@127.0.0.1:${port}/sg_observatory`);
