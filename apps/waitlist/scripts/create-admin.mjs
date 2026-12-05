// Creates a staff login for /admin in the D1 database.
//   ADMIN_EMAIL=you@company.ng ADMIN_NAME="Your Name" ADMIN_PASSWORD='12+ characters' pnpm create-admin -- --remote --env production
// Without --remote it writes to the local wrangler D1.
import { execFileSync } from "node:child_process";
import { webcrypto as crypto } from "node:crypto";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const { ADMIN_EMAIL, ADMIN_NAME, ADMIN_PASSWORD, ADMIN_ROLE = "super_admin" } = process.env;
if (!ADMIN_EMAIL || !ADMIN_NAME || !ADMIN_PASSWORD || ADMIN_PASSWORD.length < 12) {
  console.error("Set ADMIN_EMAIL, ADMIN_NAME and ADMIN_PASSWORD (12+ characters).");
  process.exit(1);
}
if (!["super_admin", "operations_admin", "customer_support"].includes(ADMIN_ROLE)) {
  console.error("ADMIN_ROLE must be super_admin, operations_admin or customer_support.");
  process.exit(1);
}

const iterations = 100_000;
const salt = crypto.getRandomValues(new Uint8Array(16));
const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(ADMIN_PASSWORD), "PBKDF2", false, ["deriveBits"]);
const bits = new Uint8Array(await crypto.subtle.deriveBits({ name: "PBKDF2", salt, iterations, hash: "SHA-256" }, key, 256));
const b64 = (bytes) => Buffer.from(bytes).toString("base64");
const hash = `pbkdf2-sha256$${iterations}$${b64(salt)}$${b64(bits)}`;

const q = (value) => `'${String(value).replace(/'/g, "''")}'`;
const sql = `insert into staff_users (id, email, name, password_hash, role) values (${q(crypto.randomUUID())}, ${q(
  ADMIN_EMAIL.trim().toLowerCase(),
)}, ${q(ADMIN_NAME)}, ${q(hash)}, ${q(ADMIN_ROLE)}) on conflict(email) do update set password_hash = excluded.password_hash, role = excluded.role, name = excluded.name, failed_login_attempts = 0, locked_until = null;`;

const extra = process.argv.slice(2).filter((arg) => arg !== "--");
const remote = extra.includes("--remote");
// Passed as a file: on Windows the command shell splits a --command string into pieces.
const file = join(mkdtempSync(join(tmpdir(), "creditpay-admin-")), "admin.sql");
writeFileSync(file, sql);
try {
  execFileSync("npx", ["wrangler", "d1", "execute", "DB", remote ? "--remote" : "--local", "--file", file, ...extra.filter((arg) => arg !== "--remote")], {
    stdio: "inherit",
    shell: process.platform === "win32",
  });
} finally {
  rmSync(file, { force: true });
}
console.log(`Staff login ready for ${ADMIN_EMAIL}.`);
