import { createServer } from "node:http";
import { timingSafeEqual } from "node:crypto";

const port = Number(process.env.PORT || 8081);
const internal = process.env.BOT_INTERNAL_TOKEN || process.env.INTERNAL_TOKEN || "";

function same(a, b) {
  const left = Buffer.from(a);
  const right = Buffer.from(b);
  return left.length === right.length && timingSafeEqual(left, right);
}

async function send(payload) {
  if (payload.platform === "tg") {
    const token = process.env.TELEGRAM_BOT_TOKEN;
    if (!token) return;
    await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ chat_id: payload.externalId, text: payload.text }),
    });
    return;
  }
  const token = process.env.MAX_BOT_TOKEN;
  if (!token) return;
  await fetch(`https://platform-api2.max.ru/messages?user_id=${encodeURIComponent(payload.externalId)}`, {
    method: "POST",
    headers: { Authorization: token, "Content-Type": "application/json" },
    body: JSON.stringify({ text: payload.text }),
  });
}

createServer((req, res) => {
  if (req.method === "GET" && req.url === "/health") {
    res.writeHead(200, { "Content-Type": "application/json" });
    res.end(JSON.stringify({ ok: true }));
    return;
  }
  if (req.method !== "POST" || req.url !== "/notify") {
    res.writeHead(404);
    res.end();
    return;
  }
  const header = req.headers["x-internal-token"];
  const got = Array.isArray(header) ? header[0] : header || "";
  if (!internal || !same(got, internal)) {
    res.writeHead(401);
    res.end();
    return;
  }
  const chunks = [];
  req.on("data", (chunk) => chunks.push(chunk));
  req.on("end", () => {
    let payload = null;
    try {
      payload = JSON.parse(Buffer.concat(chunks).toString("utf8"));
    } catch {
      res.writeHead(400);
      res.end();
      return;
    }
    send(payload).catch(() => undefined);
    res.writeHead(202, { "Content-Type": "application/json" });
    res.end(JSON.stringify({ ok: true }));
  });
}).listen(port, "0.0.0.0");
