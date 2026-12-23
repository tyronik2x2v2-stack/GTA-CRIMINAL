// Причина сбоя словами игрока. О нехватке памяти говорим, только когда её действительно не дали:
// обрыв сети, ответ сервера, таймаут и повреждённый файл — разные причины и разные советы.
export const REASONS = {
  memory: 'устройство не выделило игре память. Закройте другие приложения или выберите в настройках графику ниже',
  video: 'видеокарта не выделила память под карту. Выберите в настройках графику ниже',
  webgl: 'графика WebGL недоступна на этом устройстве или отключена',
  net: 'нет соединения с сервером файлов',
  timeout: 'сервер файлов не ответил вовремя',
  http: 'сервер файлов ответил ошибкой',
  missing: 'не найден файл игры',
  data: 'файл игры повреждён',
  other: 'внутренняя ошибка',
};

export class GameError extends Error {
  constructor(kind, message) { super(message || REASONS[kind]); this.kind = kind; this.name = 'GameError'; }
}
export const httpError = (status, what) => Object.assign(new GameError(status === 404 ? 'missing' : 'http', `${what}: HTTP ${status}`), { status });

export function kindOf(e) {
  if (!e) return 'other';
  if (e.kind && REASONS[e.kind]) return e.kind;
  const name = e.name || '', text = String(e.message || e);
  // так о нехватке памяти сообщают V8 (Chrome, WebView, WebView2) и JavaScriptCore (iPhone)
  if (/out of memory|array buffer allocation failed|allocation failed|invalid (typed )?array( buffer)? length|cannot allocate/i.test(text) && (e instanceof RangeError || /memory|allocat/i.test(text))) return 'memory';
  if (/error creating webgl context/i.test(text)) return 'webgl';
  if (name === 'AbortError' || name === 'TimeoutError') return 'timeout';
  const status = e.response?.status || e.status;
  if (status) return status === 404 ? 'missing' : 'http';
  if (/failed to fetch|load failed|networkerror|network request failed|err_(internet|connection|network)/i.test(text)) return 'net';
  if (e instanceof SyntaxError || name === 'InvalidStateError' || name === 'EncodingError' || /offset|out of bounds|unexpected end|decod|glTF|couldn't load/i.test(text)) return 'data';
  return 'other';
}

export function explain(e) {
  const k = kindOf(e), detail = String(e?.message || '').slice(0, 140);
  return REASONS[k] + (detail && !['memory', 'webgl'].includes(k) && detail !== REASONS[k] ? ` (${detail})` : '');
}
