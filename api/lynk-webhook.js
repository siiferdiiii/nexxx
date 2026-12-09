import crypto from 'node:crypto';
import { createClient } from '@supabase/supabase-js';

const EMAIL_REGEX = /[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/;

function sha256Hex(input) {
  return crypto.createHash('sha256').update(input, 'utf8').digest('hex');
}

function hmacSha256Hex(secret, input) {
  return crypto.createHmac('sha256', secret).update(input, 'utf8').digest('hex');
}

function safeEqualHex(a, b) {
  if (!a || !b) return false;
  const cleanA = String(a).trim().toLowerCase();
  const cleanB = String(b).trim().toLowerCase();
  if (cleanA.length !== cleanB.length) return false;
  try {
    return crypto.timingSafeEqual(Buffer.from(cleanA, 'utf8'), Buffer.from(cleanB, 'utf8'));
  } catch {
    return false;
  }
}

function extractEmailFromText(text) {
  if (!text) return null;
  const str = typeof text === 'string' ? text : JSON.stringify(text);
  const match = str.match(EMAIL_REGEX);
  return match ? match[0].trim().toLowerCase() : null;
}

export default async function handler(req, res) {
  const supabaseUrl = (
    process.env.SUPABASE_URL ||
    process.env.VITE_SUPABASE_URL ||
    ''
  ).trim();
  const serviceRoleKey = (process.env.SUPABASE_SERVICE_ROLE_KEY || '').trim();
  const merchantKey = (process.env.LYNK_MERCHANT_KEY || '').trim();
  const urlSecret = (process.env.LYNK_WEBHOOK_SECRET || '').trim();

  // Endpoint health check & verifikasi simpan URL dari dashboard Lynk.id / browser
  if (req.method === 'GET' || req.method === 'HEAD') {
    return res.status(200).json({
      ok: true,
      service: 'Nexora Lynk.id Webhook Receiver',
      supabaseReady: Boolean(supabaseUrl && serviceRoleKey),
      signatureProtection: Boolean(merchantKey || urlSecret),
    });
  }

  if (req.method !== 'POST') {
    return res.status(405).json({ ok: false, error: 'Method Not Allowed' });
  }

  const body = typeof req.body === 'string' ? JSON.parse(req.body || '{}') : req.body || {};
  const eventName = String(body.event || body.type || '').trim().toLowerCase();

  // Tangani test ping dari dashboard Lynk.id
  if (
    eventName === 'ping' ||
    eventName === 'test' ||
    eventName === 'webhook.test' ||
    Object.keys(body).length === 0
  ) {
    return res.status(200).json({ ok: true, ping: true });
  }

  // Abaikan event non-lunas (misal baru dibuat / kadaluarsa / batal)
  const ignoredEvents = [
    'order.created',
    'order.pending',
    'order.expired',
    'order.cancelled',
    'order.failed',
    'payment.pending',
    'payment.expired',
    'payment.failed',
  ];
  if (eventName && ignoredEvents.includes(eventName)) {
    return res.status(200).json({ ok: true, ignored: true, event: eventName });
  }

  const dataNode = body.data || body;
  const msgData = dataNode.message_data || dataNode.order || dataNode;
  const messageId = String(dataNode.message_id || body.message_id || '').trim();
  const refId = String(
    msgData.refId || msgData.ref_id || msgData.order_id || msgData.invoice_id || messageId || ''
  ).trim();

  const totals = msgData.totals || {};
  const grandTotal =
    totals.grandTotal ??
    totals.grand_total ??
    msgData.grandTotal ??
    msgData.amount ??
    totals.totalPrice ??
    0;

  // Verifikasi Keamanan Webhook (X-Lynk-Signature / Merchant Key / URL Secret)
  const incomingSig = String(
    req.headers['x-lynk-signature'] ||
      req.headers['x-signature'] ||
      req.headers['x-webhook-signature'] ||
      ''
  ).trim();
  const querySecret = String(req.query?.secret || '').trim();

  if (merchantKey) {
    const rawJson = typeof req.body === 'string' ? req.body : JSON.stringify(body);
    const candidates = [
      sha256Hex(`${grandTotal}${refId}${messageId}${merchantKey}`),
      sha256Hex(`${totals.totalPrice ?? grandTotal}${refId}${messageId}${merchantKey}`),
      hmacSha256Hex(merchantKey, `${grandTotal}${refId}${messageId}`),
      hmacSha256Hex(merchantKey, rawJson),
    ];

    const sigMatched = candidates.some((cand) => safeEqualHex(incomingSig, cand));
    const secretMatched =
      (urlSecret && safeEqualHex(querySecret, urlSecret)) ||
      safeEqualHex(querySecret, merchantKey);

    if (!sigMatched && !secretMatched) {
      return res.status(401).json({
        ok: false,
        error: 'Invalid X-Lynk-Signature. Pastikan LYNK_MERCHANT_KEY di Vercel sama dengan Merchant Key di Lynk.id.',
      });
    }
  } else if (urlSecret && !safeEqualHex(querySecret, urlSecret)) {
    return res.status(401).json({ ok: false, error: 'Invalid webhook secret token.' });
  }

  if (!supabaseUrl || !serviceRoleKey) {
    return res.status(500).json({
      ok: false,
      error: 'Konfigurasi server belum lengkap: tambahkan SUPABASE_SERVICE_ROLE_KEY di Vercel Environment Variables.',
    });
  }

  // Ambil identitas pembeli & Dual-Check Email (Catatan Pembelian -> Email Checkout)
  const customer = msgData.customer || msgData.buyer || {};
  const buyerName = String(customer.name || customer.full_name || '').trim();
  const buyerEmail = String(customer.email || '').trim().toLowerCase();
  const buyerPhone = String(customer.phone || customer.whatsapp || '').trim();

  const rawNotes =
    msgData.notes ||
    msgData.note ||
    msgData.customer_notes ||
    msgData.buyer_notes ||
    msgData.message ||
    customer.notes ||
    msgData.custom_fields ||
    '';
  const notesText = typeof rawNotes === 'string' ? rawNotes : JSON.stringify(rawNotes);

  const emailFromNotes = extractEmailFromText(notesText);
  const resolvedEmail = emailFromNotes || extractEmailFromText(buyerEmail) || '';

  if (!resolvedEmail) {
    return res.status(400).json({
      ok: false,
      error: 'Tidak ditemukan alamat email valid pada catatan maupun data pembeli.',
    });
  }

  const rawItems = Array.isArray(msgData.items) && msgData.items.length > 0
    ? msgData.items
    : [
        {
          title: msgData.product_title || msgData.title || 'Paket Akses Nexora',
          price: Number(grandTotal) || 0,
        },
      ];

  const supabaseAdmin = createClient(supabaseUrl, serviceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  const results = [];
  for (let i = 0; i < rawItems.length; i += 1) {
    const item = rawItems[i] || {};
    const itemRef =
      rawItems.length === 1
        ? refId || `LNK-${Date.now()}`
        : `${refId || `LNK-${Date.now()}`}-${i + 1}`;
    const itemTitle = String(item.title || item.name || 'Paket Akses Nexora').trim();
    const itemAmount = Number(item.price ?? grandTotal ?? 0) || 0;

    const { data, error } = await supabaseAdmin.rpc('process_lynk_order', {
      p_ref_id: itemRef,
      p_message_id: messageId,
      p_item_title: itemTitle,
      p_amount_paid: Math.round(itemAmount),
      p_buyer_name: buyerName,
      p_buyer_email: buyerEmail,
      p_buyer_phone: buyerPhone,
      p_buyer_notes: notesText.slice(0, 500),
      p_resolved_email: resolvedEmail,
      p_raw_payload: body,
    });

    if (error) {
      return res.status(500).json({ ok: false, error: error.message });
    }
    results.push(data);
  }

  return res.status(200).json({
    ok: true,
    processed: results.length,
    resolvedEmail,
    results,
  });
}
