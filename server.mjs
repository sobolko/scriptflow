import http from 'node:http';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';

const goals = ['Вирусный охват', 'Продажа продукта', 'Вовлечение аудитории'];
const assets = new Map([
  ['/', ['index.html', 'text/html; charset=utf-8']],
  ['/app.js', ['app.js', 'text/javascript; charset=utf-8']],
  ['/styles.css', ['styles.css', 'text/css; charset=utf-8']],
]);
const headers = {
  'Content-Security-Policy': "default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; connect-src 'self'; img-src 'self'; base-uri 'none'; frame-ancestors 'none'; form-action 'none'",
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'no-referrer',
  'Cache-Control': 'no-store',
  'Permissions-Policy': 'camera=(), microphone=(), geolocation=()',
};

export function createApp({ apiKey = '', demo = true, model = 'openai/gpt-4o-mini', fetchImpl = fetch, now = () => new Date() } = {}) {
  let day = '', used = 0, busy = false;
  const dailyLimit = 5;
  const json = (res, status, data) => {
    res.writeHead(status, { ...headers, 'Content-Type': 'application/json; charset=utf-8' });
    res.end(JSON.stringify(data));
  };
  return http.createServer(async (req, res) => {
    // Literal loopback hosts also prevent DNS rebinding. Never trust forwarded headers.
    const port = req.socket.localPort;
    const allowedHosts = [`127.0.0.1:${port}`, `localhost:${port}`];
    if (!allowedHosts.includes(req.headers.host)) return json(res, 403, { error: 'Недопустимый адрес сервера' });
    if (req.headers.origin && req.headers.origin !== `http://${req.headers.host}`) {
      return json(res, 403, { error: 'Запрос с другого сайта запрещён' });
    }
    const today = now().toISOString().slice(0, 10);
    if (day !== today) { day = today; used = 0; }
    if (req.method === 'GET' && req.url === '/api/status') {
      return json(res, 200, { demo, remaining: Math.max(0, dailyLimit - used) });
    }
    if (req.method === 'GET' && assets.has(req.url)) {
      const [file, type] = assets.get(req.url);
      try {
        const body = await readFile(new URL(`./public/${file}`, import.meta.url));
        res.writeHead(200, { ...headers, 'Content-Type': type });
        return res.end(body);
      } catch { return json(res, 500, { error: 'Не удалось загрузить приложение' }); }
    }
    if (req.url !== '/api/generate') return json(res, 404, { error: 'Не найдено' });
    if (req.method !== 'POST') return json(res, 405, { error: 'Нужен POST-запрос' });
    if (req.headers.origin !== `http://${req.headers.host}`) return json(res, 403, { error: 'Откройте приложение с этого сервера' });
    if (req.headers['content-type']?.split(';')[0].trim() !== 'application/json') return json(res, 415, { error: 'Нужен JSON' });
    let input;
    try {
      const chunks = [];
      let bytes = 0;
      for await (const chunk of req) {
        bytes += chunk.length;
        if (bytes > 16000) { json(res, 413, { error: 'Слишком большой запрос' }); req.resume(); return; }
        chunks.push(chunk);
      }
      input = JSON.parse(Buffer.concat(chunks).toString('utf8'));
    } catch { return json(res, 400, { error: 'Некорректный JSON' }); }
    if (!input || !['t', 'c'].includes(input.mode) || !goals.includes(input.goal) || typeof input.topic !== 'string' || !input.topic.trim() || input.topic.length > 2000) {
      return json(res, 400, { error: 'Нужны тема (до 2000 символов), режим и цель из списка' });
    }
    if (!demo && !apiKey) return json(res, 503, { error: 'Взрослый должен настроить API-ключ на сервере' });
    if (busy) return json(res, 429, { error: 'Дождитесь окончания предыдущего запроса' });
    if (used >= dailyLimit) return json(res, 429, { error: 'Лимит сервера: 5 попыток в день. Возвращайтесь завтра.' });
    busy = true;
    used += 1; // Count failures too: retries must not create unlimited charges.
    try {
      if (demo) return json(res, 200, { text: `УЧЕБНЫЙ ПРИМЕР (без ИИ)\n\n1. ХУК\nДавай разберёмся: ${input.topic.trim()}\n\n2. ОСНОВНАЯ ЧАСТЬ\nРасскажи три полезных факта и покажи пример.\n\n3. ПРИЗЫВ К ДЕЙСТВИЮ\nКакой совет попробуешь первым?` });
      const response = await fetchImpl('https://api.vsegpt.ru/v1/chat/completions', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${apiKey}` },
        signal: AbortSignal.timeout(30000),
        body: JSON.stringify({
          model,
          max_tokens: 800,
          messages: [
            { role: 'system', content: 'Пиши на русском разговорный сценарий Reels/Shorts на 45 секунд: хук, основная часть, призыв к действию. В режиме c придумай новый сценарий по описанию конкурента. Не утверждай, что смотрел видео или проверял тренды. Ссылки не открываются.' },
            { role: 'user', content: JSON.stringify({ mode: input.mode, goal: input.goal, topic: input.topic.trim() }) },
          ],
        }),
      });
      if (!response.ok) return json(res, 502, { error: 'Сервис ИИ недоступен. Проверьте баланс, ключ и модель в кабинете провайдера.' });
      const data = await response.json();
      const text = data.choices?.[0]?.message?.content;
      if (typeof text !== 'string' || !text.trim() || text.length > 16000) throw new Error('Invalid output');
      return json(res, 200, { text });
    } catch {
      // Never send provider errors, prompts or credentials to the browser/logs.
      return json(res, 502, { error: 'Не удалось получить ответ ИИ. Возможно, истекло время ожидания.' });
    } finally { busy = false; }
  });
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const demo = process.env.DEMO_MODE !== 'false';
  const port = Number(process.env.PORT || 3000);
  if (!Number.isInteger(port) || port < 1024 || port > 65535) throw new Error('PORT должен быть от 1024 до 65535');
  const server = createApp({ apiKey: process.env.VSEGPT_API_KEY, demo, model: process.env.VSEGPT_MODEL || 'openai/gpt-4o-mini' });
  server.requestTimeout = 10000;
  server.headersTimeout = 10000;
  server.on('error', () => { console.error('Не удалось запустить сервер. Возможно, порт занят.'); process.exitCode = 1; });
  server.listen(port, '127.0.0.1', () => console.log(`ScriptFlow: http://127.0.0.1:${port} (${demo ? 'учебный режим' : 'платный API'})`));
}
