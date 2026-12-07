import { afterEach, beforeEach, expect, it } from "vitest";
import { createTestContext, newDevice, type TestContext, type TestDevice } from "./harness";

/**
 * The full passkey round trip through the real SimpleWebAuthn checks, with a software authenticator:
 * a P-256 key that builds attestation and assertion data the way a phone does.
 */

let ctx: TestContext;
beforeEach(async () => {
  ctx = await createTestContext();
  ctx.deps.passkeys = undefined; // the real verifier
});
afterEach(async () => ctx.close());

const enc = new TextEncoder();
const b64url = (bytes: Uint8Array) => Buffer.from(bytes).toString("base64url");
const sha256 = async (bytes: Uint8Array) => new Uint8Array(await crypto.subtle.digest("SHA-256", bytes));
const concat = (...parts: Uint8Array[]) => {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of parts) (out.set(p, at), (at += p.length));
  return out;
};

/* Just enough CBOR for an attestation object and a COSE key. */
function head(major: number, n: number): Uint8Array {
  if (n < 24) return Uint8Array.of((major << 5) | n);
  if (n < 256) return Uint8Array.of((major << 5) | 24, n);
  return Uint8Array.of((major << 5) | 25, n >> 8, n & 255);
}
type Cbor = number | string | Uint8Array | Map<Cbor, Cbor>;
function cbor(value: Cbor): Uint8Array {
  if (typeof value === "number") return value >= 0 ? head(0, value) : head(1, -1 - value);
  if (typeof value === "string") return concat(head(3, enc.encode(value).length), enc.encode(value));
  if (value instanceof Uint8Array) return concat(head(2, value.length), value);
  return concat(head(5, value.size), ...[...value].flatMap(([k, v]) => [cbor(k), cbor(v)]));
}

/** WebCrypto signs as r||s; WebAuthn wants DER. */
function der(raw: Uint8Array): Uint8Array {
  const int = (b: Uint8Array) => {
    let i = 0;
    while (i < b.length - 1 && b[i] === 0) i++;
    let v = b.slice(i);
    if (v[0]! & 0x80) v = concat(Uint8Array.of(0), v);
    return concat(Uint8Array.of(2, v.length), v);
  };
  const body = concat(int(raw.slice(0, 32)), int(raw.slice(32)));
  return concat(Uint8Array.of(0x30, body.length), body);
}

async function softAuthenticator(rpId: string) {
  const pair = (await crypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, false, ["sign"])) as CryptoKeyPair;
  const jwk = (await crypto.subtle.exportKey("jwk", pair.publicKey)) as JsonWebKey;
  const credId = crypto.getRandomValues(new Uint8Array(16));
  const rpHash = await sha256(enc.encode(rpId));
  let count = 0;
  const counter = () => Uint8Array.of(0, 0, 0, ++count);
  const clientData = (type: string, challenge: string) => enc.encode(JSON.stringify({ type, challenge, origin: `https://app.${rpId}` }));
  return {
    async create(options: { challenge: string }) {
      const cose = cbor(new Map<Cbor, Cbor>([[1, 2], [3, -7], [-1, 1], [-2, Buffer.from(jwk.x!, "base64url")], [-3, Buffer.from(jwk.y!, "base64url")]]));
      const authData = concat(rpHash, Uint8Array.of(0x45), counter(), new Uint8Array(16), Uint8Array.of(0, credId.length), credId, cose);
      const attestationObject = cbor(new Map<Cbor, Cbor>([["fmt", "none"], ["attStmt", new Map()], ["authData", authData]]));
      return {
        id: b64url(credId),
        rawId: b64url(credId),
        type: "public-key",
        response: { clientDataJSON: b64url(clientData("webauthn.create", options.challenge)), attestationObject: b64url(attestationObject), transports: ["internal"] },
        clientExtensionResults: {},
      };
    },
    async get(options: { challenge: string }) {
      const data = clientData("webauthn.get", options.challenge);
      const authData = concat(rpHash, Uint8Array.of(0x05), counter());
      const raw = new Uint8Array(await crypto.subtle.sign({ name: "ECDSA", hash: "SHA-256" }, pair.privateKey, concat(authData, await sha256(data))));
      return {
        id: b64url(credId),
        rawId: b64url(credId),
        type: "public-key",
        response: { clientDataJSON: b64url(data), authenticatorData: b64url(authData), signature: b64url(der(raw)) },
        clientExtensionResults: {},
      };
    },
  };
}

async function call(phone: TestDevice, method: string, path: string, body?: unknown, token?: string) {
  const text = body === undefined ? "" : JSON.stringify(body);
  const response = await ctx.app.request(`/api/v1${path}`, {
    method,
    headers: { "content-type": "application/json", ...(token ? { authorization: `Bearer ${token}` } : {}), ...(await phone.sign(method, `/api/v1${path}`, text)) },
    ...(body === undefined ? {} : { body: text }),
  });
  return { status: response.status, body: (await response.json()) as any };
}

it("turns on a real passkey and signs in with it after a reinstall", async () => {
  const phone = await newDevice();
  const joined = await call(phone, "POST", "/waitlist", {
    fullName: "Ada Obi",
    email: "ada@example.ng",
    phone: "08031234567",
    address: "27 Ring Road, Ibadan, Oyo State",
    salaryRange: "250k_500k",
    acceptedTerms: true,
    consentVersion: "waitlist-1",
  });
  expect(joined.status, JSON.stringify(joined.body)).toBe(201);
  const token = joined.body.data.token as string;
  const authenticator = await softAuthenticator("creditpay.test");

  const createOptions = await call(phone, "POST", "/waitlist/me/passkey/options", undefined, token);
  const saved = await call(phone, "POST", "/waitlist/me/passkey", { response: await authenticator.create(createOptions.body.data) }, token);
  expect(saved.status, JSON.stringify(saved.body)).toBe(200);
  expect(saved.body.data.passkeys).toBe(1);

  const reinstalled = await newDevice();
  const getOptions = await call(reinstalled, "POST", "/waitlist/passkey/options");
  const assertion = await authenticator.get(getOptions.body.data);
  const back = await call(reinstalled, "POST", "/waitlist/passkey/signin", { response: assertion });
  expect(back.status, JSON.stringify(back.body)).toBe(200);
  expect(back.body.data.member.userId).toBe(joined.body.data.member.userId);

  // A tampered signature fails the real check.
  const again = await call(reinstalled, "POST", "/waitlist/passkey/options");
  const forged = await authenticator.get(again.body.data);
  forged.response.signature = b64url(Uint8Array.of(0x30, 6, 2, 1, 1, 2, 1, 1));
  expect((await call(reinstalled, "POST", "/waitlist/passkey/signin", { response: forged })).status).toBe(401);
});
