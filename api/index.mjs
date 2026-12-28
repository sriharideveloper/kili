import { dispatchApi } from '../server/sarvamApi.mjs';

export default async function handler(req, res) {
  const handled = await dispatchApi(req, res);
  if (!handled) {
    res.statusCode = 404;
    res.setHeader('Content-Type', 'application/json');
    res.end(JSON.stringify({ error: 'API route not found' }));
  }
}
