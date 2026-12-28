// @vitest-environment node
/// <reference types="vite/client" />
import http from "node:http";
import type { AddressInfo } from "node:net";
import { PassThrough } from "node:stream";
import { brotliCompressSync, deflateSync, gzipSync } from "node:zlib";
import { convexTest } from "convex-test";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { internal } from "./_generated/api";
import { readBody } from "./safeFetch";
import schema from "./schema";

const modules = import.meta.glob("./**/*.ts");

// The test's server has an address the import refuses
vi.mock("./publicUrl", async (original) => ({
  ...(await original<typeof import("./publicUrl")>()),
  parsePublicUrl: (url: string) => new URL(url),
}));

const page = Buffer.from("<html>Мусака</html>".repeat(1000));
const text = (body: ArrayBuffer) => Buffer.from(body).toString();

test("plain and compressed pages are read whole", async () => {
  for (const [encoding, body] of [
    ["", page], ["gzip", gzipSync(page)], ["GZIP", gzipSync(page)], ["br", brotliCompressSync(page)], ["deflate", deflateSync(page)],
    [" br ", brotliCompressSync(page)], ["identity", page], ["constructor", page], ["__proto__", page],
  ] as const) {
    const response = new PassThrough();
    response.end(body);
    expect(text(await readBody(response, encoding, 1_000_000)), encoding).toBe(page.toString());
  }
});

test("a response that breaks off is an error, compressed or not", async () => {
  for (const [encoding, body] of [["", page], ["gzip", gzipSync(page)], ["br", brotliCompressSync(page)]] as const) {
    const response = new PassThrough();
    response.write(body.subarray(0, 20));
    const reading = readBody(response, encoding, 1_000_000);
    setTimeout(() => response.destroy(new Error("aborted")), 20);
    const stuck = new Promise((resolve) => setTimeout(resolve, 1000, "stuck"));
    expect(await Promise.race([reading.then(() => "read", () => "ended"), stuck]), encoding).toBe("ended");
  }
});

test("a page over the limit is refused, by its size when unpacked", async () => {
  const response = new PassThrough();
  response.write(gzipSync(Buffer.alloc(5_000_000)));
  await expect(readBody(response, "gzip", 100_000)).rejects.toThrow("твърде голяма");
});

describe("with a server on this machine", () => {
  let server: http.Server;
  let base: string;
  /** Addresses whose response somebody is still receiving. */
  const receiving = new Set<string>();

  beforeEach(async () => {
    server = http.createServer((request, response) => {
      const path = request.url!;
      if (path === "/page") return void response.end("Мусака");
      if (path === "/moved") response.writeHead(302, { Location: "/page" });
      if (path === "/missing") response.writeHead(404);
      if (path === "/big") response.writeHead(200, { "Content-Length": 200_000 });
      if (path === "/broken") response.writeHead(200, { "Content-Encoding": "gzip" });
      if (path === "/odd") response.writeHead(200, { "Content-Encoding": "constructor" });
      if (path === "/nowhere") response.writeHead(302, { Location: "http://[" });
      receiving.add(path);
      response.flushHeaders();
      const timer = setInterval(() => path !== "/big" && response.write("x".repeat(1000)), 5);
      response.on("close", () => {
        clearInterval(timer);
        receiving.delete(path);
      });
    });
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  });
  afterEach(() => {
    server.closeAllConnections();
    server.close();
  });

  const fetchPage = (path: string) =>
    convexTest(schema, modules).action(internal.safeFetch.fetchPublic, { url: base + path, maxBytes: 100_000, accept: "text/html" });
  const nothingLeft = () => vi.waitFor(() => expect([...receiving]).toEqual([]), { timeout: 1000 });

  test("a redirect is followed without the rest of its response", async () => {
    const { bytes, url } = await fetchPage("/moved");
    expect(text(bytes)).toBe("Мусака");
    expect(url).toBe(`${base}/page`);
    await nothingLeft();
  });

  test.each([
    ["an error page", "/missing", "HTTP 404"],
    ["a page over the limit", "/endless", "твърде голяма"],
    ["a page that says beforehand that it is over the limit", "/big", "твърде голяма"],
    ["a page packed otherwise than it says", "/broken", "Не успях"],
    ["a page packed in a way nobody knows", "/odd", "твърде голяма"],
    ["a redirect to no address", "/nowhere", "Не успях"],
  ])("%s isn't received to the end", async (_, path, message) => {
    await expect(fetchPage(path)).rejects.toThrow(message);
    await nothingLeft();
  });
});
