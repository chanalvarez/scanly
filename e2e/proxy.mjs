// Minimal stand-in for Supabase's Kong gateway: /auth/v1 -> GoTrue, /rest/v1 -> PostgREST, plus CORS.
import http from "node:http";

const routes = [
  ["/auth/v1", 55499],
  ["/rest/v1", 55498],
];

http
  .createServer((req, res) => {
    const cors = {
      "access-control-allow-origin": req.headers.origin ?? "*",
      "access-control-allow-credentials": "true",
      "access-control-allow-headers": req.headers["access-control-request-headers"] ?? "*",
      "access-control-allow-methods": "GET,POST,PUT,PATCH,DELETE,OPTIONS",
      "access-control-expose-headers": "content-range,content-profile",
    };
    if (req.method === "OPTIONS") {
      res.writeHead(204, cors);
      return res.end();
    }
    const route = routes.find(([prefix]) => req.url.startsWith(prefix));
    if (!route) {
      res.writeHead(404, cors);
      return res.end("not found");
    }
    const path = req.url.slice(route[0].length) || "/";
    const upstream = http.request({ host: "127.0.0.1", port: route[1], path, method: req.method, headers: { ...req.headers, host: `127.0.0.1:${route[1]}` } }, (up) => {
      res.writeHead(up.statusCode ?? 502, { ...up.headers, ...cors });
      up.pipe(res);
    });
    upstream.on("error", () => {
      res.writeHead(502, cors);
      res.end("bad gateway");
    });
    req.pipe(upstream);
  })
  .listen(55421, "127.0.0.1");
