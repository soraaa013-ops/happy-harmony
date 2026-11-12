import http from 'node:http';
import { readFile } from 'node:fs/promises';
import './build.mjs';
const root = new URL('../harmony/entry/src/main/resources/rawfile/', import.meta.url);
const allowed = { '/': ['index.html', 'text/html; charset=utf-8'], '/index.html': ['index.html', 'text/html; charset=utf-8'], '/app.js': ['app.js', 'text/javascript; charset=utf-8'], '/app.css': ['app.css', 'text/css; charset=utf-8'] };
const port = Number(process.env.PORT || 5173);
http.createServer(async (req, res) => {
  const file = allowed[new URL(req.url, 'http://localhost').pathname];
  if (!file) return res.writeHead(404).end();
  try { const body = await readFile(new URL(file[0], root)); res.writeHead(200, { 'Content-Type': file[1], 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' }); res.end(body); } catch { res.writeHead(500).end(); }
}).listen(port, '127.0.0.1', () => console.log(`Preview: http://127.0.0.1:${port} (loopback only)`));
