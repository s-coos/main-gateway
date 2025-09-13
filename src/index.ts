import http, { IncomingMessage, RequestOptions } from "http";
import { URL } from "url";

const PORT = Number(process.env.PORT || 8080);
if (isNaN(PORT)) {
  console.error("PORT is not a number");
  process.exit(1);
}

const TARGET_PORTS_ORIGINAL = (process.env.TARGET_PORTS || "")
  .split(",")
  .map((s) => s.trim())
  .filter(Boolean)
  .map((n) => Number(n));
const TARGET_PORTS = TARGET_PORTS_ORIGINAL.filter(
  (n) => n > 0 && n < 65536 && Math.floor(n) === n
);
if (TARGET_PORTS.length === 0) {
  console.error(
    "Set TARGET_PORTS env to a comma-separated list of ports (e.g. 4000,4001)"
  );
  process.exit(1);
}
if (TARGET_PORTS_ORIGINAL.length !== TARGET_PORTS.length) {
  console.error("TARGET_PORTS contains invalid ports");
  process.exit(1);
}

const TARGET_HOST = process.env.TARGET_HOST;
if (typeof TARGET_HOST !== "string") {
  console.error("Set TARGET_HOST env to a string (e.g. 127.0.0.1)");
  process.exit(1);
}

// Keep-alive agents for efficiency
const agent = new http.Agent({ keepAlive: true, maxSockets: 1024 });

function copyHeaders(
  src: IncomingMessage,
  bodyLen: number
): Record<string, string | number | string[]> {
  const headers: Record<string, string | number | string[]> = {};
  for (const [k, v] of Object.entries(src.headers)) {
    if (v == null) continue;
    const key = k.toLowerCase();

    // Strip hop-by-hop headers per RFC 7230
    if (
      [
        "connection",
        "keep-alive",
        "proxy-connection",
        "transfer-encoding",
        "upgrade",
        "te",
        "trailer",
      ].includes(key)
    )
      continue;

    if (key === "content-length") continue; // we’ll set our own
    headers[key] = v;
  }
  headers["content-length"] = bodyLen;
  return headers;
}

function forwardOnce(port: number, req: IncomingMessage, body: Buffer): void {
  const url = new URL(req.url || "/", `http://${TARGET_HOST}`);
  const opts: RequestOptions = {
    protocol: "http:",
    hostname: TARGET_HOST,
    port,
    method: req.method,
    path: url.pathname + url.search,
    headers: copyHeaders(req, body.length),
    agent,
    timeout: 5000,
  };

  const out = http.request(opts, (r) => {
    // Drain & ignore
    r.on("data", () => {});
    r.on("end", () => {});
  });

  out.on("timeout", () => {
    out.destroy(new Error("forward timeout"));
  });
  out.on("error", (e) => {
    console.error(`[fanout] forward to :${port} failed: ${e.message}`);
  });

  // Set Host header to the target by default if original host was present
  out.setHeader("host", `${TARGET_HOST}:${port}`);

  out.end(body);
}

const server = http.createServer((req, res) => {
  const chunks: Buffer[] = [];
  let size = 0;

  req.on("data", (c: Buffer) => {
    size += c.length;
    chunks.push(c);
  });

  req.on("end", () => {
    const body = Buffer.concat(chunks);

    for (const p of TARGET_PORTS) {
      try {
        forwardOnce(p, req, body);
      } catch (e: any) {
        console.error(
          `[fanout] forward exception to :${p}: ${e?.message ?? e}`
        );
      }
    }

    // Always 200 OK
    res.statusCode = 200;
    res.setHeader("Content-Type", "text/plain");
    res.end("ok\n");
  });

  req.on("error", (e) => {
    console.error("request error:", e);
    try {
      res.statusCode = 200;
      res.end("ok\n");
    } catch {}
  });
});

// Be resilient: never die on unhandled errors
process.on("uncaughtException", (e) => {
  console.error("uncaughtException:", e);
});
process.on("unhandledRejection", (e) => {
  console.error("unhandledRejection:", e);
});
server.on("clientError", (_err, socket) => {
  socket.end("HTTP/1.1 400 Bad Request\r\n\r\n");
});
server.on("error", (e) => {
  console.error("server error:", e);
});

server.listen(PORT, () => {
  console.log(`listening on :${PORT}, targets: ${TARGET_PORTS.join(", ")}`);
});
