// Runs on Vercel. Fetches a picture for the batch page when the picture's own site
// does not let a browser read it. Only signed-in team members can use it.
const dns = require('dns').promises;
const net = require('net');
global.window = global.window || {};
require('../config.js');

const isPrivate = ip => net.isIPv4(ip)
  ? /^(0|10|127)\.|^169\.254\.|^192\.168\.|^172\.(1[6-9]|2\d|3[01])\.|^100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\./.test(ip)
  : !/^[23]/.test(ip); // only ordinary public IPv6 addresses

// Storage services often label pictures "binary/octet-stream", so the first bytes are checked instead.
function pictureType(b) {
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'image/jpeg';
  if (b.subarray(0, 4).toString('hex') === '89504e47') return 'image/png';
  if (b.subarray(0, 4).toString() === 'GIF8') return 'image/gif';
  if (b.subarray(0, 4).toString() === 'RIFF' && b.subarray(8, 12).toString() === 'WEBP') return 'image/webp';
  return '';
}

module.exports = async (req, res) => {
  const fail = (code, message) => res.status(code).json({error: message});
  try {
    const {SUPABASE_URL, SUPABASE_KEY} = global.window.CONFIG;
    const who = await fetch(`${SUPABASE_URL}/rest/v1/rpc/my_role`, {
      method: 'POST', body: '{}',
      headers: {apikey: SUPABASE_KEY, authorization: req.headers.authorization || '', 'content-type': 'application/json'}
    });
    if (!who.ok || !['owner', 'admin', 'editor'].includes(await who.json())) return fail(403, 'your login has expired. Log out, log in and try again');

    let url = new URL(req.query.url), out;
    for (let hop = 0; ; hop++) {
      // Never let this server be used to reach private network addresses.
      if (url.protocol !== 'https:' || hop > 5) return fail(400, 'that link is not allowed (it must start with https)');
      const found = await dns.lookup(url.hostname.replace(/^\[|\]$/g, ''), {all: true});
      if (found.some(a => isPrivate(a.address))) return fail(400, 'that link is not allowed (it must start with https)');
      out = await fetch(url, {redirect: 'manual', signal: AbortSignal.timeout(30000)});
      if (out.status < 300 || out.status > 399) break;
      url = new URL(out.headers.get('location'), url);
    }
    if (!out.ok) return fail(422, `the picture's website refused it (error ${out.status})`);

    // Check the first bytes rather than the label, then pass the picture on piece by piece.
    // Streaming avoids Vercel's 4.5 MB limit on ordinary responses.
    const reader = out.body.getReader();
    let head = Buffer.alloc(0);
    while (head.length < 12) {
      const {done, value} = await reader.read();
      if (done) break;
      head = Buffer.concat([head, Buffer.from(value)]);
    }
    const text = head.subarray(0, 12).toString('latin1');
    const picture = (head[0] === 0xff && head[1] === 0xd8) || text.startsWith('\x89PNG') || text.startsWith('GIF8')
      || text.startsWith('BM') || text.slice(8) === 'WEBP' || text.slice(4, 8) === 'ftyp';
    if (!picture) return fail(422, 'the link opens a web page or another kind of file, not a picture');
    if (Number(out.headers.get('content-length')) > 20e6) return fail(413, 'the picture is larger than 20 MB');

    res.setHeader('content-type', 'application/octet-stream');
    res.setHeader('x-content-type-options', 'nosniff');
    res.setHeader('cache-control', 'private, no-store');
    res.status(200);
    let size = head.length;
    res.write(head);
    for (;;) {
      const {done, value} = await reader.read();
      if (done) break;
      size += value.length;
      if (size > 20e6) return res.destroy();
      res.write(Buffer.from(value));
    }
    res.end();
  } catch (e) {
    console.error(e);
    if (res.headersSent) return res.destroy();
    res.headersSent ? res.destroy() : fail(502, `the picture's website did not respond (${e.name})`);
  }
};
