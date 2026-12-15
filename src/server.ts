import { createReadStream, existsSync, statSync } from "node:fs";
import { createServer, type Server } from "node:http";
import { extname, join, normalize, resolve, sep } from "node:path";

const MIME: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".png": "image/png",
  ".svg": "image/svg+xml",
  ".webp": "image/webp",
  ".woff2": "font/woff2",
  ".ico": "image/x-icon",
  ".txt": "text/plain; charset=utf-8",
};

export interface StaticServerOptions {
  root: string;
  port?: number;
  host?: string;
  /** Milliseconds of artificial origin latency for CSS/JS/images. */
  delayMs?: number;
}

export interface RunningServer {
  server: Server;
  port: number;
  close: () => Promise<void>;
}

export async function startStaticServer(options: StaticServerOptions): Promise<RunningServer> {
  const root = resolve(options.root);
  if (!existsSync(root)) throw new Error(`static root does not exist: ${root}`);
  const delayMs = Math.max(0, options.delayMs ?? 0);

  const server = createServer((request, response) => {
    const rawUrl = request.url ?? "/";
    let pathname: string;
    try {
      pathname = decodeURIComponent(new URL(rawUrl, "http://localhost").pathname);
    } catch {
      response.writeHead(400).end("bad request");
      return;
    }
    const relative = normalize(pathname).replace(/^([/\\])+/, "");
    const filePath = resolve(join(root, relative || "index.html"));
    if (filePath !== root && !filePath.startsWith(root + sep)) {
      response.writeHead(403).end("forbidden");
      return;
    }
    let finalPath = filePath;
    try {
      if (statSync(finalPath).isDirectory()) finalPath = join(finalPath, "index.html");
      if (!existsSync(finalPath)) throw new Error("missing");
    } catch {
      response.writeHead(404, { "content-type": "text/plain" }).end("not found");
      return;
    }

    const extension = extname(finalPath).toLowerCase();
    const type = MIME[extension] ?? "application/octet-stream";
    const send = (): void => {
      // Deliberately no Cache-Control header: the audit should be able to flag it.
      response.writeHead(200, { "content-type": type });
      createReadStream(finalPath)
        .on("error", () => response.destroy())
        .pipe(response);
    };
    if (delayMs > 0 && [".css", ".js", ".jpg", ".jpeg", ".png", ".woff2"].includes(extension)) {
      setTimeout(send, delayMs);
    } else {
      send();
    }
  });

  await new Promise<void>((resolvePromise, reject) => {
    server.once("error", reject);
    server.listen(options.port ?? 0, options.host ?? "127.0.0.1", () => resolvePromise());
  });
  const address = server.address();
  if (address === null || typeof address === "string") {
    server.close();
    throw new Error("static server did not bind a TCP port");
  }
  return {
    server,
    port: address.port,
    close: () => new Promise<void>((resolvePromise) => server.close(() => resolvePromise())),
  };
}
