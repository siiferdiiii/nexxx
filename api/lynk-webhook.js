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

function inspectSupabaseKeyRole(key) {
  if (!key) return 'missing';
  if (key.startsWith('sb_secret_')) return 'service_role';
  if (key.startsWith('sb_publishable_')) return 'anon';
  const parts = key.split('.');
  if (parts.length === 3) {
    try {
      const payload = JSON.parse(Buffer.from(parts[1], 'base64url').toString('utf8'));
      return payload.role || 'jwt_unknown';
    } catch {
      return 'invalid_jwt';
    }
  }
  return 'unknown';
}

function inferCategoryFromTitle(titleUpper) {
  if (/(UTBK|SNBT)/.test(titleUpper)) return 'utbk';
  if (/(KEDINASAN|STAN|STIS|IPDN)/.test(titleUpper)) return 'kedinasan';
  if (/(MANDIRI|SEKOLAH)/.test(titleUpper)) return 'sekolah';
  if (/(CPNS|SKD|TWK|TIU|TKP)/.test(titleUpper)) return 'cpns';
  return null;
}

async function grantEntitlementWithFallback(supabaseAdmin, { userId, preferredScope, fallbackScope, days }) {
  const tryGrant = async (scopeToUse) => {
    const { data: existing } = await supabaseAdmin
      .from('user_entitlements')
      .select('id, expires_at')
      .eq('user_id', userId)
      .eq('scope', scopeToUse)
      .maybeSingle();

    const baseMs = existing?.expires_at
      ? Math.max(Date.now(), new Date(existing.expires_at).getTime())
      : Date.now();
    const nextExp = new Date(baseMs + Math.max(Number(days) || 30, 1) * 86400000).toISOString();

    const { error } = await supabaseAdmin
      .from('user_entitlements')
      .upsert(
        {
          user_id: userId,
          scope: scopeToUse,
          expires_at: nextExp,
        },
        { onConflict: 'user_id,scope' }
      );

    return { error, expiresAt: nextExp, grantedScope: scopeToUse };
  };

  const first = await tryGrant(preferredScope);
  if (!first.error) return first;

  // Fallback ramah jika patch 004 belum dijalankan sehingga constraint lama masih menolak 'tryout:<uuid>'
  if (fallbackScope && fallbackScope !== preferredScope && /check|scope/i.test(first.error.message || '')) {
    const second = await tryGrant(fallbackScope);
    if (!second.error) return second;
  }

  throw new Error(`Gagal menyimpan hak akses peserta: ${first.error.message}`);
}

async function insertOrderRecordWithFallback(supabaseAdmin, orderPayload) {
  const { data, error } = await supabaseAdmin
    .from('payment_orders')
    .upsert(orderPayload, { onConflict: 'ref_id' })
    .select('*')
    .single();

  if (!error) return data;

  // Fallback jika kolom tryout_id / constraint scope patch 004 belum dijalankan di Supabase
  if (/tryout_id|scope|column|check/i.test(error.message || '')) {
    const { tryout_id: _omitTryoutId, fallback_category: fallbackCat, ...rest } = orderPayload;
    const safeScope = String(rest.scope || '').startsWith('tryout:')
      ? fallbackCat || 'cpns'
      : rest.scope || 'cpns';
    const { data: retryData, error: retryErr } = await supabaseAdmin
      .from('payment_orders')
      .upsert({ ...rest, scope: safeScope }, { onConflict: 'ref_id' })
      .select('*')
      .single();

    if (!retryErr) return retryData;
    throw new Error(`Gagal mencatat log transaksi: ${retryErr.message}`);
  }

  throw new Error(`Gagal mencatat log transaksi: ${error.message}`);
}

async function resolvePaidProduct(supabaseAdmin, { itemTitle, itemAmount, explicitTryoutId = null }) {
  const titleUpper = String(itemTitle || '').trim().toUpperCase();
  const inferredCat = inferCategoryFromTitle(titleUpper);

  // 1) Jika explicitTryoutId diberikan (aktivasi manual dari Admin Studio)
  if (explicitTryoutId) {
    const { data: tRow } = await supabaseAdmin
      .from('tryouts')
      .select('id, title, category, is_free, is_published')
      .eq('id', explicitTryoutId)
      .maybeSingle();

    const { data: pRow } = await supabaseAdmin
      .from('payment_products')
      .select('*')
      .eq('tryout_id', explicitTryoutId)
      .maybeSingle();

    if (tRow) {
      return {
        productCode: pRow?.product_code || 'MANUAL-ADMIN',
        tryoutId: tRow.id,
        tryoutTitle: tRow.title,
        category: tRow.category || 'cpns',
        durationDays: pRow?.duration_days || 30,
      };
    }
  }

  // 2) Cari dari payment_products (mendukung skema 004 dengan tryout_id maupun skema 003)
  let products = [];
  const joinedRes = await supabaseAdmin
    .from('payment_products')
    .select('*, tryouts(id, title, category, is_free, is_published)')
    .eq('is_active', true)
    .order('sort_order', { ascending: true });

  if (!joinedRes.error) {
    products = (joinedRes.data || []).filter((p) =>
      p.tryout_id ? p.tryouts && p.tryouts.is_free === false : true
    );
  } else {
    const basicRes = await supabaseAdmin
      .from('payment_products')
      .select('*')
      .eq('is_active', true)
      .order('sort_order', { ascending: true });
    products = basicRes.data || [];
  }

  let matched = null;

  // Prioritas A: Kode produk / keyword judul Lynk.id
  if (titleUpper) {
    matched = products.find((p) => {
      const code = String(p.product_code || '').trim().toUpperCase();
      const kw = String(p.lynk_title_keyword || '').trim().toUpperCase();
      return (code && titleUpper.includes(code)) || (kw && titleUpper.includes(kw));
    });
  }

  // Prioritas B: Nama tampilan produk atau judul paket tryout
  if (!matched && titleUpper) {
    matched = products.find((p) => {
      const disp = String(p.display_name || '').trim().toUpperCase();
      const tTitle = String(p.tryouts?.title || '').trim().toUpperCase();
      return (
        (disp && (titleUpper.includes(disp) || (titleUpper.length >= 5 && disp.includes(titleUpper)))) ||
        (tTitle && (titleUpper.includes(tTitle) || (titleUpper.length >= 5 && tTitle.includes(titleUpper))))
      );
    });
  }

  // Prioritas C: Harga persis sama
  if (!matched && itemAmount > 0) {
    matched = products.find((p) => Number(p.price_idr) === Math.round(itemAmount));
  }

  // Prioritas D: Kata kunci kategori pada judul produk
  if (!matched && inferredCat) {
    matched = products.find(
      (p) => (p.tryouts?.category || p.scope) === inferredCat
    );
  }

  // Prioritas E: Jika hanya ada 1 produk aktif di katalog pembayaran, gunakan produk tersebut
  if (!matched && products.length === 1) {
    matched = products[0];
  }

  if (matched) {
    return {
      productCode: matched.product_code || 'LYNK-PROD',
      tryoutId: matched.tryout_id || null,
      tryoutTitle: matched.tryouts?.title || matched.display_name || itemTitle,
      category: matched.tryouts?.category || (matched.scope !== 'all' ? matched.scope : 'cpns'),
      legacyScope: matched.scope || 'cpns',
      durationDays: Number(matched.duration_days) || 30,
    };
  }

  // 3) Penyelamat otomatis: jika Admin belum menambahkan produk di tab Lynk.id sama sekali,
  //    cari langsung dari tabel tryouts yang berstatus Berbayar (is_free = false & is_published = true)!
  const { data: paidTryouts } = await supabaseAdmin
    .from('tryouts')
    .select('id, title, category, is_free, is_published')
    .eq('is_free', false)
    .eq('is_published', true)
    .order('created_at', { ascending: false });

  const tryoutList = paidTryouts || [];
  let matchedTryout = null;

  if (titleUpper) {
    matchedTryout = tryoutList.find((t) => {
      const tt = String(t.title || '').trim().toUpperCase();
      return tt && (titleUpper.includes(tt) || (titleUpper.length >= 5 && tt.includes(titleUpper)));
    });
  }
  if (!matchedTryout && inferredCat) {
    const sameCat = tryoutList.filter((t) => t.category === inferredCat);
    if (sameCat.length === 1) matchedTryout = sameCat[0];
    else if (sameCat.length > 0) matchedTryout = sameCat[0];
  }
  if (!matchedTryout && tryoutList.length === 1) {
    matchedTryout = tryoutList[0];
  }

  if (matchedTryout) {
    return {
      productCode: 'AUTO-TRYOUT',
      tryoutId: matchedTryout.id,
      tryoutTitle: matchedTryout.title,
      category: matchedTryout.category || 'cpns',
      durationDays: 30,
    };
  }

  return null;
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
  const detectedKeyRole = inspectSupabaseKeyRole(serviceRoleKey);

  // Endpoint health check & diagnostik konfigurasi aman (tanpa membocorkan secret)
  if (req.method === 'GET' || req.method === 'HEAD') {
    return res.status(200).json({
      ok: true,
      service: 'Nexora Lynk.id Webhook Receiver v2.1',
      supabaseReady: Boolean(supabaseUrl && serviceRoleKey),
      serviceRoleValid: detectedKeyRole === 'service_role',
      detectedKeyRole,
      signatureProtection: Boolean(merchantKey || urlSecret),
    });
  }

  if (req.method !== 'POST') {
    return res.status(405).json({ ok: false, error: 'Method Not Allowed' });
  }

  let body = {};
  try {
    body = typeof req.body === 'string' ? JSON.parse(req.body || '{}') : req.body || {};
  } catch (parseErr) {
    console.error('[lynk-webhook] Invalid JSON body:', parseErr.message);
    return res.status(400).json({ ok: false, error: 'Invalid JSON payload' });
  }

  if (!supabaseUrl || !serviceRoleKey) {
    console.error('[lynk-webhook] Missing SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY');
    return res.status(500).json({
      ok: false,
      error: 'SUPABASE_SERVICE_ROLE_KEY belum dipasang di Vercel Environment Variables.',
    });
  }

  if (detectedKeyRole === 'anon') {
    console.error(
      '[lynk-webhook] WRONG KEY ROLE: SUPABASE_SERVICE_ROLE_KEY berisi anon/publishable key, bukan service_role/secret key!'
    );
    return res.status(500).json({
      ok: false,
      error:
        'SUPABASE_SERVICE_ROLE_KEY di Vercel saat ini berisi anon/publishable key. Ganti dengan service_role (secret) key dari Supabase Project Settings -> API Keys.',
    });
  }

  const supabaseAdmin = createClient(supabaseUrl, serviceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  // ==========================================================================
  // MODE A: AKTIVASI MANUAL 1-KLIK OLEH ADMIN DARI ADMIN STUDIO
  // ==========================================================================
  if (body.action === 'admin_manual_grant') {
    try {
      const authHeader = String(req.headers.authorization || '');
      const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
      if (!token) {
        return res.status(401).json({ ok: false, error: 'Token sesi admin tidak ditemukan.' });
      }

      const { data: userRes, error: authErr } = await supabaseAdmin.auth.getUser(token);
      if (authErr || !userRes?.user?.id) {
        return res.status(401).json({ ok: false, error: 'Sesi admin tidak valid.' });
      }

      const { data: callerProf } = await supabaseAdmin
        .from('profiles')
        .select('role')
        .eq('id', userRes.user.id)
        .maybeSingle();

      if (!callerProf || (callerProf.role !== 'admin' && callerProf.role !== 'coadmin')) {
        return res.status(403).json({ ok: false, error: 'Hanya Admin yang dapat memberikan akses manual.' });
      }

      const cleanEmail = extractEmailFromText(body.email);
      const tryoutId = String(body.tryout_id || '').trim();
      const days = Math.max(Number(body.duration_days) || 30, 1);

      if (!cleanEmail || !tryoutId) {
        return res.status(400).json({ ok: false, error: 'Email peserta dan paket tryout wajib dipilih.' });
      }

      const resolved = await resolvePaidProduct(supabaseAdmin, {
        itemTitle: '',
        itemAmount: 0,
        explicitTryoutId: tryoutId,
      });

      if (!resolved) {
        return res.status(404).json({ ok: false, error: 'Paket tryout tidak ditemukan.' });
      }

      const { data: buyerProf } = await supabaseAdmin
        .from('profiles')
        .select('id, email, full_name')
        .ilike('email', cleanEmail)
        .limit(1)
        .maybeSingle();

      const preferredScope = `tryout:${resolved.tryoutId}`;
      let status = 'pending_signup';
      let expiresAt = null;
      let grantedScope = preferredScope;

      if (buyerProf?.id) {
        const grantRes = await grantEntitlementWithFallback(supabaseAdmin, {
          userId: buyerProf.id,
          preferredScope,
          fallbackScope: resolved.category,
          days,
        });
        status = 'activated';
        expiresAt = grantRes.expiresAt;
        grantedScope = grantRes.grantedScope;
      }

      const manualRef = `MANUAL-${Date.now().toString(36).toUpperCase()}`;
      const orderRow = await insertOrderRecordWithFallback(supabaseAdmin, {
        provider: 'lynk_id',
        ref_id: manualRef,
        message_id: 'admin_manual_grant',
        product_code: resolved.productCode,
        tryout_id: resolved.tryoutId,
        item_title: resolved.tryoutTitle,
        amount_paid: Number(body.amount_paid) || 0,
        buyer_name: buyerProf?.full_name || 'Aktivasi Admin',
        buyer_email: cleanEmail,
        buyer_phone: '',
        buyer_notes: 'Aktivasi manual oleh Admin Studio',
        resolved_email: cleanEmail,
        scope: grantedScope,
        fallback_category: resolved.category,
        duration_days: days,
        status,
        activated_user_id: buyerProf?.id || null,
        activated_at: buyerProf?.id ? new Date().toISOString() : null,
        expires_granted_at: expiresAt,
        raw_payload: { manual_by: userRes.user.email, tryout_id: tryoutId },
      });

      return res.status(200).json({
        ok: true,
        status,
        expiresAt,
        order: orderRow,
      });
    } catch (err) {
      console.error('[lynk-webhook] admin_manual_grant error:', err);
      return res.status(500).json({ ok: false, error: err.message });
    }
  }

  // ==========================================================================
  // MODE B: WEBHOOK OTOMATIS DARI SERVER LYNK.ID
  // ==========================================================================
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

  // Abaikan event non-lunas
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

  // Verifikasi Signature Lynk.id
  const incomingSig = String(
    req.headers['x-lynk-signature'] ||
      req.headers['x-signature'] ||
      req.headers['x-webhook-signature'] ||
      ''
  ).trim();
  const querySecret = String(req.query?.secret || '').trim();

  if (merchantKey) {
    const rawJson = typeof req.body === 'string' ? req.body : JSON.stringify(body);
    const intTotal = Math.trunc(Number(grandTotal) || 0);
    const candidates = [
      sha256Hex(`${grandTotal}${refId}${messageId}${merchantKey}`),
      sha256Hex(`${intTotal}${refId}${messageId}${merchantKey}`),
      sha256Hex(`${totals.totalPrice ?? grandTotal}${refId}${messageId}${merchantKey}`),
      hmacSha256Hex(merchantKey, `${grandTotal}${refId}${messageId}`),
      hmacSha256Hex(merchantKey, rawJson),
    ];

    const sigMatched = candidates.some((cand) => safeEqualHex(incomingSig, cand));
    const secretMatched =
      (urlSecret && safeEqualHex(querySecret, urlSecret)) ||
      safeEqualHex(querySecret, merchantKey);

    if (!sigMatched && !secretMatched) {
      console.warn('[lynk-webhook] Signature mismatch for refId:', refId, 'hasHeaderSig:', Boolean(incomingSig));
      return res.status(401).json({
        ok: false,
        error: 'Invalid X-Lynk-Signature. Pastikan LYNK_MERCHANT_KEY di Vercel sama persis dengan Merchant Key di Lynk.id.',
      });
    }
  } else if (urlSecret && !safeEqualHex(querySecret, urlSecret)) {
    return res.status(401).json({ ok: false, error: 'Invalid webhook secret token.' });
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

  console.log('[lynk-webhook] Processing payment:', {
    event: eventName || 'payment.received',
    refId,
    grandTotal,
    resolvedEmail,
  });

  if (!resolvedEmail) {
    console.warn('[lynk-webhook] No valid email in notes or customer for refId:', refId);
    return res.status(400).json({
      ok: false,
      error: 'Tidak ditemukan alamat email valid pada catatan maupun data pembeli.',
    });
  }

  const rawItems =
    Array.isArray(msgData.items) && msgData.items.length > 0
      ? msgData.items
      : [
          {
            title: msgData.product_title || msgData.title || 'Paket Tryout Nexora',
            price: Number(grandTotal) || 0,
          },
        ];

  try {
    const { data: buyerProf } = await supabaseAdmin
      .from('profiles')
      .select('id, email, full_name')
      .ilike('email', resolvedEmail)
      .limit(1)
      .maybeSingle();

    const results = [];

    for (let i = 0; i < rawItems.length; i += 1) {
      const item = rawItems[i] || {};
      const itemRef =
        rawItems.length === 1
          ? refId || `LNK-${Date.now()}`
          : `${refId || `LNK-${Date.now()}`}-${i + 1}`;
      const itemTitle = String(item.title || item.name || 'Paket Tryout Nexora').trim();
      const itemAmount = Math.round(Number(item.price ?? grandTotal ?? 0) || 0);

      // Cek idempotensi (jangan proses ganda bila sudah aktif)
      const { data: existingOrder } = await supabaseAdmin
        .from('payment_orders')
        .select('id, status, scope, resolved_email')
        .eq('ref_id', itemRef)
        .maybeSingle();

      if (existingOrder && existingOrder.status === 'activated') {
        results.push({
          ok: true,
          duplicate: true,
          order_id: existingOrder.id,
          status: existingOrder.status,
        });
        continue;
      }

      const matched = await resolvePaidProduct(supabaseAdmin, {
        itemTitle,
        itemAmount,
      });

      if (!matched) {
        // Jangan crash 500! Catat di log transaksi dengan status 'failed' agar terlihat oleh Admin
        console.warn('[lynk-webhook] Unmatched product title:', itemTitle);
        const failedOrder = await insertOrderRecordWithFallback(supabaseAdmin, {
          provider: 'lynk_id',
          ref_id: itemRef,
          message_id: messageId,
          product_code: 'UNMATCHED',
          tryout_id: null,
          item_title: itemTitle,
          amount_paid: itemAmount,
          buyer_name: buyerName,
          buyer_email: buyerEmail,
          buyer_phone: buyerPhone,
          buyer_notes: notesText.slice(0, 500),
          resolved_email: resolvedEmail,
          scope: 'cpns',
          fallback_category: 'cpns',
          duration_days: 30,
          status: 'failed',
          raw_payload: body,
        });

        results.push({
          ok: false,
          status: 'failed',
          reason: 'Produk belum ditambahkan ke tab Lynk.id & Transaksi di Admin Studio',
          order_id: failedOrder?.id || null,
        });
        continue;
      }

      const preferredScope = matched.tryoutId
        ? `tryout:${matched.tryoutId}`
        : matched.legacyScope || matched.category || 'cpns';
      let status = 'pending_signup';
      let expiresAt = null;
      let grantedScope = preferredScope;

      if (buyerProf?.id) {
        const grantRes = await grantEntitlementWithFallback(supabaseAdmin, {
          userId: buyerProf.id,
          preferredScope,
          fallbackScope: matched.category || 'cpns',
          days: matched.durationDays,
        });
        status = 'activated';
        expiresAt = grantRes.expiresAt;
        grantedScope = grantRes.grantedScope;
      }

      const savedOrder = await insertOrderRecordWithFallback(supabaseAdmin, {
        provider: 'lynk_id',
        ref_id: itemRef,
        message_id: messageId,
        product_code: matched.productCode,
        tryout_id: matched.tryoutId,
        item_title: itemTitle,
        amount_paid: itemAmount,
        buyer_name: buyerName,
        buyer_email: buyerEmail,
        buyer_phone: buyerPhone,
        buyer_notes: notesText.slice(0, 500),
        resolved_email: resolvedEmail,
        scope: grantedScope,
        fallback_category: matched.category || 'cpns',
        duration_days: matched.durationDays,
        status,
        activated_user_id: buyerProf?.id || null,
        activated_at: buyerProf?.id ? new Date().toISOString() : null,
        expires_granted_at: expiresAt,
        raw_payload: body,
      });

      console.log('[lynk-webhook] Activated/Queued order:', {
        refId: itemRef,
        status,
        scope: grantedScope,
        resolvedEmail,
      });

      results.push({
        ok: true,
        duplicate: false,
        order_id: savedOrder?.id,
        status,
        scope: grantedScope,
        expires_at: expiresAt,
      });
    }

    return res.status(200).json({
      ok: true,
      processed: results.length,
      resolvedEmail,
      results,
    });
  } catch (err) {
    console.error('[lynk-webhook] Fatal processing error:', err);
    return res.status(500).json({ ok: false, error: err.message });
  }
}
