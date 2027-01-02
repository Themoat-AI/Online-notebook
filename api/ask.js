// Keeps the Claude key on the server. Every call needs the notebook passcode, because each one costs money.
import { createHash, timingSafeEqual } from 'node:crypto';
import Anthropic from '@anthropic-ai/sdk';

const MODEL = 'claude-opus-5-6';
const MAX_PROMPT = 60000;
const MAX_IMAGES = 4;
const digest = text => createHash('sha256').update(text).digest();
const refuse = (status, code) => Response.json({ code }, { status, headers: { 'cache-control': 'no-store' } });

function codeFor(error) {
  if (error instanceof Anthropic.AuthenticationError || error instanceof Anthropic.PermissionDeniedError) return 'bad_key';
  if (error instanceof Anthropic.RateLimitError) return 'rate_limited';
  if (error instanceof Anthropic.APIError) {
    if (error.type === 'billing_error') return 'no_credit';
    if (error.type === 'rate_limit_error' || error.type === 'overloaded_error') return 'rate_limited';
  }
  return 'upstream_error';
}

function validBody(body) {
  return typeof body?.prompt === 'string' && body.prompt.trim() && body.prompt.length <= MAX_PROMPT
    && Array.isArray(body.images) && body.images.length <= MAX_IMAGES
    && body.images.every(image => typeof image === 'string' && /^[A-Za-z0-9+/]+=*$/.test(image));
}

export async function POST(request) {
  const { ANTHROPIC_API_KEY: key, NOTEBOOK_PASSCODE: passcode = '' } = process.env;
  if (!key || passcode.length < 10) return refuse(503, 'needs_setup');
  if (!timingSafeEqual(digest(request.headers.get('x-passcode') ?? ''), digest(encodeURIComponent(passcode)))) return refuse(401, 'passcode');
  const body = await request.json().catch(() => null);
  if (!validBody(body)) return refuse(400, 'invalid_request');

  const stop = new AbortController();
  request.signal?.addEventListener('abort', () => stop.abort());
  const encoder = new TextEncoder();

  return new Response(new ReadableStream({
    async start(out) {
      const send = line => { if (!stop.signal.aborted) out.enqueue(encoder.encode(`${JSON.stringify(line)}\n`)); };
      // Claude can think for a minute or more before writing; these lines keep the connection open.
      const pulse = setInterval(() => send({ thinking: true }), 10000);
      try {
        send({ thinking: true });
        const stream = new Anthropic({ apiKey: key }).beta.messages.stream({
          model: MODEL,
          max_tokens: 32000,
          output_config: { effort: body.hard ? 'high' : 'medium' },
          betas: ['server-side-fallback-2026-07-01'],
          fallbacks: 'default',
          messages: [{ role: 'user', content: [
            ...body.images.map(data => ({ type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data } })),
            { type: 'text', text: body.prompt },
          ] }],
        }, { signal: stop.signal });
        for await (const event of stream) {
          if (event.type === 'content_block_delta' && event.delta.type === 'text_delta') send({ text: event.delta.text });
        }
        const { stop_reason: reason } = await stream.finalMessage();
        send(reason === 'refusal' ? { error: 'refused' } : { done: true, truncated: reason === 'max_tokens' });
      } catch (error) {
        if (!stop.signal.aborted) console.error('ask failed', error?.status, error?.type ?? error?.name);
        send({ error: codeFor(error) });
      } finally {
        clearInterval(pulse);
        if (!stop.signal.aborted) out.close();
      }
    },
    cancel: () => stop.abort(),
  }), { headers: { 'content-type': 'application/x-ndjson; charset=utf-8', 'cache-control': 'no-store' } });
}
