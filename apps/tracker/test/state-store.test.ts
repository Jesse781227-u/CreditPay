import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createStateHandler, createStateStore } from "../state-store.mjs";

let dir: string;
let file: string;
let server: Server;
let url: string;

beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), "tracker-"));
  file = join(dir, "data", "state.json");
  const handle = createStateHandler(createStateStore(file));
  server = createServer((request, response) => void handle(request, response));
  await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
  url = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api/state`;
});

afterEach(async () => {
  server.closeAllConnections();
  await new Promise((done) => server.close(done));
  await rm(dir, { recursive: true, force: true });
});

const patch = (ops: unknown, type = "application/json") =>
  fetch(url, { method: "PATCH", headers: { "content-type": type }, body: JSON.stringify({ ops }) });

describe("state API", () => {
  it("starts empty and survives a restart", async () => {
    expect(await (await fetch(url)).json()).toEqual({ revision: 0, tasks: {} });
    await patch([{ tasks: { "FN-04": { status: "active", progress: 20 } } }]);
    expect((await createStateStore(file).read()).tasks).toEqual({ "FN-04": { status: "active", progress: 20 } });
  });

  it("merges simultaneous edits instead of losing one", async () => {
    await Promise.all(["FN-04", "FN-05", "ID-01", "ID-02"].map((id) => patch([{ tasks: { [id]: { note: id } } }])));
    await patch([{ tasks: { "FN-04": { owner: "Ada" } } }]);
    const { tasks } = await createStateStore(file).read();
    expect(Object.keys(tasks).sort()).toEqual(["FN-04", "FN-05", "ID-01", "ID-02"]);
    expect(tasks["FN-04"]).toEqual({ note: "FN-04", owner: "Ada" });
  });

  it("keeps a copy before a reset", async () => {
    await patch([{ tasks: { "FN-04": { note: "keep me" } } }]);
    await patch([{ reset: true, tasks: {} }]);
    expect((await createStateStore(file).read()).tasks).toEqual({});
    expect(await readFile(`${file}.before-reset`, "utf8")).toContain("keep me");
  });

  it.each([
    { ops: [{ tasks: { "FN-04": { status: "maybe" } } }] },
    { ops: [{ tasks: { "FN-04": { end: "soon" } } }] },
    { ops: [{ tasks: { "FN-04": { unknown: 1 } } }] },
    { ops: [{ tasks: { constructor: {} } }] },
    { ops: "nope" },
  ])("refuses $ops", async ({ ops }) => {
    expect((await patch(ops)).status).toBe(400);
  });

  it("refuses non-JSON writes and foreign hosts", async () => {
    expect((await patch([], "text/plain")).status).toBe(415);

    let status = 0;
    const response = { writeHead: (code: number) => void (status = code), end: () => undefined };
    const request = { url: "/api/state", method: "GET", headers: { host: "evil.example" } };
    await createStateHandler(createStateStore(file))(request as never, response as never);
    expect(status).toBe(403);
  });

  it("never overwrites a state file it cannot read", async () => {
    await patch([{ tasks: { "FN-04": { note: "x" } } }]);
    await writeFile(file, "{ broken");
    expect((await patch([{ tasks: { "FN-05": { note: "y" } } }])).status).toBe(500);
    expect(await readFile(file, "utf8")).toBe("{ broken");
  });
});
