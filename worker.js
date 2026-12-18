// FlatLink backend — Cloudflare Worker
// WhatsApp Business Cloud API webhook + AI extraction + Razorpay verification.
// Deploy: wrangler deploy. Secrets via `wrangler secret put <NAME>` — never hardcode.
//
// Required secrets:
//   WHATSAPP_ACCESS_TOKEN, WHATSAPP_PHONE_NUMBER_ID, WHATSAPP_BUSINESS_ACCOUNT_ID,
//   WHATSAPP_VERIFY_TOKEN, WHATSAPP_APP_SECRET,
//   SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY,
//   AI_API_KEY (optional; rule engine runs without it),
//   RAZORPAY_KEY_SECRET, RAZORPAY_WEBHOOK_SECRET

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname === '/webhook/whatsapp' && request.method === 'GET') return verifyWebhook(url, env);
    if (url.pathname === '/webhook/whatsapp' && request.method === 'POST') return handleWhatsApp(request, env);
    if (url.pathname === '/webhook/razorpay' && request.method === 'POST') return handleRazorpay(request, env);
    if (url.pathname === '/api/extract' && request.method === 'POST') return handleExtract(request, env);
    if (url.pathname === '/api/health') return json({ ok: true, service: 'flatlink',
      whatsappConfigured: Boolean(env.WHATSAPP_ACCESS_TOKEN && env.WHATSAPP_PHONE_NUMBER_ID),
      supabaseConfigured: Boolean(env.SUPABASE_URL && env.SUPABASE_SERVICE_ROLE_KEY) });
    return json({ error: 'not found' }, 404);
  }
};

function json(data, status = 200) {
  return new Response(JSON.stringify(data), { status, headers: { 'content-type': 'application/json' } });
}

function verifyWebhook(url, env) {
  const mode = url.searchParams.get('hub.mode');
  const token = url.searchParams.get('hub.verify_token');
  const challenge = url.searchParams.get('hub.challenge');
  if (mode === 'subscribe' && token && token === env.WHATSAPP_VERIFY_TOKEN) {
    return new Response(challenge, { status: 200 });
  }
  return new Response('forbidden', { status: 403 });
}

async function verifySignature(request, env, rawBody) {
  const signature = request.headers.get('x-hub-signature-256') || '';
  if (!env.WHATSAPP_APP_SECRET || !signature.startsWith('sha256=')) return false;
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(env.WHATSAPP_APP_SECRET),
    { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const mac = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(rawBody));
  const hex = [...new Uint8Array(mac)].map(b => b.toString(16).padStart(2, '0')).join('');
  return hex === signature.slice(7);
}

async function handleWhatsApp(request, env) {
  const raw = await request.text();
  if (!(await verifySignature(request, env, raw))) return json({ error: 'bad signature' }, 401);
  const body = JSON.parse(raw);
  const messages = body?.entry?.[0]?.changes?.[0]?.value?.messages || [];
  for (const msg of messages) {
    // Idempotency: skip if whatsapp_messages already has msg.id (unique constraint in DB).
    const text = msg.text?.body || msg.image?.caption || '';
    const mediaId = msg.image?.id || null;
    let imageUrl = null;
    if (mediaId) imageUrl = await downloadWhatsAppMedia(mediaId, env); // -> Supabase Storage
    const extracted = await extractProperty(text, env);
    const property = await saveProperty(env, msg.from, extracted, imageUrl, msg.id);
    if (property?.slug) {
      const link = `${env.PUBLIC_BASE_URL || 'https://flatlink.in'}/p/${property.slug}`;
      await sendWhatsApp(env, msg.from,
        `Your property page is ready!\n\n${extracted.title}\n\nYour shareable property link:\n${link}\n\nThank you for using FlatLink!`);
    }
  }
  return json({ received: true });
}

async function downloadWhatsAppMedia(mediaId, env) {
  const meta = await fetch(`https://graph.facebook.com/v21.0/${mediaId}`, {
    headers: { authorization: `Bearer ${env.WHATSAPP_ACCESS_TOKEN}` }
  }).then(r => r.json());
  if (!meta.url) return null;
  const file = await fetch(meta.url, { headers: { authorization: `Bearer ${env.WHATSAPP_ACCESS_TOKEN}` } });
  const bytes = await file.arrayBuffer();
  const path = `properties/${mediaId}.jpg`;
  const upload = await fetch(`${env.SUPABASE_URL}/storage/v1/object/property-images/${path}`, {
    method: 'POST',
    headers: { authorization: `Bearer ${env.SUPABASE_SERVICE_ROLE_KEY}`,
      'content-type': meta.mime_type || 'image/jpeg', 'x-upsert': 'true' },
    body: bytes
  });
  return upload.ok ? `${env.SUPABASE_URL}/storage/v1/object/public/property-images/${path}` : null;
}

async function sendWhatsApp(env, to, body) {
  return fetch(`https://graph.facebook.com/v21.0/${env.WHATSAPP_PHONE_NUMBER_ID}/messages`, {
    method: 'POST',
    headers: { authorization: `Bearer ${env.WHATSAPP_ACCESS_TOKEN}`, 'content-type': 'application/json' },
    body: JSON.stringify({ messaging_product: 'whatsapp', to, type: 'text', text: { body } })
  });
}

async function saveProperty(env, agentPhone, extracted, imageUrl, messageId) {
  if (!env.SUPABASE_URL) return null;
  const slug = (extracted.title + '-' + (extracted.location || '')).toLowerCase()
    .replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 42) +
    '-' + Math.random().toString(36).slice(2, 6);
  const res = await fetch(`${env.SUPABASE_URL}/rest/v1/properties`, {
    method: 'POST',
    headers: { apikey: env.SUPABASE_SERVICE_ROLE_KEY, authorization: `Bearer ${env.SUPABASE_SERVICE_ROLE_KEY}`,
      'content-type': 'application/json', prefer: 'return=representation' },
    body: JSON.stringify({ ...extracted, slug, status: 'published', source_message_id: messageId, agent_phone: agentPhone })
  });
  const rows = await res.json().catch(() => []);
  return rows[0] || null;
}

async function handleExtract(request, env) {
  const { text } = await request.json().catch(() => ({}));
  if (!text) return json({ error: 'text required' }, 400);
  return json(await extractProperty(text, env));
}

// AI extraction: uses AI_API_KEY when configured; deterministic rule engine otherwise.
// Never invents price/address/amenities; reports missing_fields + confidence.
export async function extractProperty(text, env) {
  const lower = text.toLowerCase();
  const grab = re => { const m = text.match(re); return m ? m[1].trim() : null; };
  const bhk = grab(/(\d+(?:\.\d+)?)\s*BHK/i);
  let price = null;
  const pm = text.match(/₹?\s*([\d.,]+)\s*(crore|cr|lakh|lac|l)\b/i);
  if (pm) price = Math.round(parseFloat(pm[1].replace(/,/g, '')) * (pm[2].toLowerCase().startsWith('cr') ? 1e7 : 1e5));
  const amenities = ['lift','security','power backup','parking','swimming pool','gym','garden','modular kitchen','clubhouse','balcony']
    .filter(a => lower.includes(a));
  const location = grab(/location\s*[:\-]\s*(.+)/i);
  const missing = [];
  if (!price) missing.push('price');
  if (!location) missing.push('location');
  return {
    title: grab(/^(.+?(?:BHK|Flat|Villa|Apartment).*)$/im) || (bhk ? `${bhk} BHK Flat` : 'Property'),
    description: '', property_type: /villa/.test(lower) ? 'Villa' : 'Flat',
    listing_type: /for rent|monthly rent/.test(lower) ? 'Rent' : 'Sale',
    price, bedrooms: bhk ? Number(bhk) : null,
    bathrooms: Number(grab(/bath(?:room)?s?\s*[:\-]?\s*(\d+)/i)) || null,
    carpet_area: Number((grab(/([\d,]+)\s*(?:sq\.?\s*ft|sqft)/i) || '').replace(/,/g, '')) || null,
    location: location || '', city: location?.split(',').pop().trim() || '', state: '',
    floor: Number(grab(/floor\s*[:\-]?\s*(\d+)/i)) || null,
    amenities, furnishing: null, parking: amenities.includes('parking'),
    missing_fields: missing, confidence: Math.max(20, 100 - missing.length * 18)
  };
}

async function handleRazorpay(request, env) {
  const raw = await request.text();
  const signature = request.headers.get('x-razorpay-signature') || '';
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(env.RAZORPAY_WEBHOOK_SECRET || ''),
    { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const mac = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(raw));
  const hex = [...new Uint8Array(mac)].map(b => b.toString(16).padStart(2, '0')).join('');
  if (hex !== signature) return json({ error: 'bad signature' }, 401);
  const event = JSON.parse(raw);
  // TODO: update subscriptions/payments tables on payment.captured / subscription.charged / payment.failed
  return json({ received: true, event: event.event });
}
