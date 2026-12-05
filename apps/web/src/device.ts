/**
 * This phone's identity for CreditPay: an ECDSA P-256 key made on first run and kept in IndexedDB.
 * The private half is created non-extractable, so no script can read it out to copy to another
 * phone. Every API request is signed with it; the server registers the public half to one account
 * and refuses that account on any other key. See apps/waitlist/src/lib/device.ts.
 */

const DB = "creditpay-device";
const STORE = "keys";
const ID = "device";

interface Stored {
  pair: CryptoKeyPair;
  publicKey: string;
}

function open(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB, 1);
    request.onupgradeneeded = () => request.result.createObjectStore(STORE);
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

function read(db: IDBDatabase): Promise<Stored | undefined> {
  return new Promise((resolve, reject) => {
    const request = db.transaction(STORE).objectStore(STORE).get(ID);
    request.onsuccess = () => resolve(request.result as Stored | undefined);
    request.onerror = () => reject(request.error);
  });
}

/** Writes only if nothing is there yet, so two tabs opening at once agree on one key. */
function writeOnce(db: IDBDatabase, value: Stored): Promise<Stored> {
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE, "readwrite");
    const store = tx.objectStore(STORE);
    const existing = store.get(ID);
    let result = value;
    existing.onsuccess = () => {
      if (existing.result) result = existing.result as Stored;
      else store.put(value, ID);
    };
    tx.oncomplete = () => resolve(result);
    tx.onerror = () => reject(tx.error);
  });
}

const b64url = (bytes: ArrayBuffer) =>
  btoa(String.fromCharCode(...new Uint8Array(bytes)))
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/, "");

async function create(): Promise<Stored> {
  const pair = await crypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, false, ["sign", "verify"]);
  return { pair, publicKey: b64url(await crypto.subtle.exportKey("raw", pair.publicKey)) };
}

let loading: Promise<Stored> | null = null;

function device(): Promise<Stored> {
  loading ??= (async () => {
    try {
      const db = await open();
      return (await read(db)) ?? (await writeOnce(db, await create()));
    } catch {
      // No IndexedDB (some private modes): a key for this page only. Signing in won't survive a reload.
      return create();
    }
  })();
  return loading;
}

async function sha256Hex(text: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

/** Headers proving this request comes from this phone. */
export async function deviceHeaders(method: string, pathAndQuery: string, body: string): Promise<Record<string, string>> {
  const { pair, publicKey } = await device();
  const time = String(Date.now());
  const payload = `${method.toUpperCase()}\n${pathAndQuery}\n${time}\n${await sha256Hex(body)}`;
  const signature = await crypto.subtle.sign({ name: "ECDSA", hash: "SHA-256" }, pair.privateKey, new TextEncoder().encode(payload));
  return { "x-device-key": publicKey, "x-device-time": time, "x-device-signature": b64url(signature) };
}

// Start making the key as soon as the app loads, so the first tap isn't slowed down.
if (typeof indexedDB !== "undefined") void device();
