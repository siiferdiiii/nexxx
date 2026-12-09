import { createClient } from '@supabase/supabase-js';

export default async function handler(req, res) {
  if (req.method !== 'POST') {
    return res.status(405).json({ ok: false, error: 'Method Not Allowed' });
  }

  const supabaseUrl = (
    process.env.SUPABASE_URL ||
    process.env.VITE_SUPABASE_URL ||
    ''
  ).trim();
  const serviceRoleKey = (process.env.SUPABASE_SERVICE_ROLE_KEY || '').trim();

  if (!supabaseUrl || !serviceRoleKey) {
    return res.status(500).json({
      ok: false,
      error: 'SUPABASE_SERVICE_ROLE_KEY belum terpasang di Vercel Environment Variables.',
    });
  }

  let body = {};
  try {
    body = typeof req.body === 'string' ? JSON.parse(req.body || '{}') : req.body || {};
  } catch {
    return res.status(400).json({ ok: false, error: 'Payload JSON tidak valid.' });
  }

  const authHeader = String(req.headers.authorization || '');
  const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
  if (!token) {
    return res.status(401).json({ ok: false, error: 'Token sesi login tidak ditemukan.' });
  }

  const supabaseAdmin = createClient(supabaseUrl, serviceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  // Verifikasi identitas & peran pemanggil
  const { data: userRes, error: authErr } = await supabaseAdmin.auth.getUser(token);
  if (authErr || !userRes?.user?.id) {
    return res.status(401).json({ ok: false, error: 'Sesi login tidak valid atau sudah berakhir.' });
  }

  const callerId = userRes.user.id;
  const { data: callerProf, error: callerErr } = await supabaseAdmin
    .from('profiles')
    .select('id, email, role')
    .eq('id', callerId)
    .maybeSingle();

  if (callerErr || !callerProf) {
    return res.status(403).json({ ok: false, error: 'Profil pengelola tidak ditemukan.' });
  }

  const callerRole = callerProf.role;
  if (callerRole !== 'admin' && callerRole !== 'coadmin') {
    return res.status(403).json({ ok: false, error: 'Akses ditolak. Hanya staf pengelola yang diizinkan.' });
  }

  const action = String(body.action || '').trim();
  const targetUserId = String(body.target_user_id || '').trim();

  if (!targetUserId) {
    return res.status(400).json({ ok: false, error: 'ID akun tujuan wajib diisi.' });
  }

  const { data: targetProf, error: targetErr } = await supabaseAdmin
    .from('profiles')
    .select('id, email, full_name, role')
    .eq('id', targetUserId)
    .maybeSingle();

  if (targetErr || !targetProf) {
    return res.status(404).json({ ok: false, error: 'Data akun peserta tidak ditemukan.' });
  }

  // ==========================================================================
  // ACTION 1: UBAH PERAN (HANYA ADMIN UTAMA — CO-ADMIN DILARANG KERAS)
  // ==========================================================================
  if (action === 'set_role') {
    if (callerRole !== 'admin') {
      return res.status(403).json({
        ok: false,
        error: 'Co-Admin tidak memiliki izin untuk mengubah peran pengguna.',
      });
    }

    if (targetUserId === callerId) {
      return res.status(400).json({
        ok: false,
        error: 'Kamu tidak dapat menurunkan peran akun Admin Utama milikmu sendiri.',
      });
    }

    if (targetProf.role === 'admin') {
      return res.status(403).json({
        ok: false,
        error: 'Peran Admin Utama tidak dapat diubah dari halaman ini.',
      });
    }

    const nextRole = String(body.new_role || '').trim().toLowerCase();
    if (nextRole !== 'student' && nextRole !== 'coadmin') {
      return res.status(400).json({
        ok: false,
        error: 'Peran yang diizinkan hanya student (Peserta) atau coadmin (Co-Admin).',
      });
    }

    const { data: updated, error: updErr } = await supabaseAdmin
      .from('profiles')
      .update({ role: nextRole })
      .eq('id', targetUserId)
      .select('*')
      .single();

    if (updErr) {
      return res.status(500).json({ ok: false, error: updErr.message });
    }

    return res.status(200).json({
      ok: true,
      profile: updated,
    });
  }

  // ==========================================================================
  // ACTION 2: RESET PASSWORD MANUAL TANPA EMAIL / TANPA KUOTA BREVO
  // ==========================================================================
  if (action === 'reset_password') {
    const newPassword = String(body.new_password || '');
    if (newPassword.length < 6) {
      return res.status(400).json({
        ok: false,
        error: 'Kata sandi baru minimal harus 6 karakter.',
      });
    }

    // Co-Admin HANYA boleh mereset kata sandi peserta biasa (student),
    // tidak boleh mereset kata sandi Admin Utama maupun sesama Co-Admin!
    if (callerRole === 'coadmin' && targetProf.role !== 'student') {
      return res.status(403).json({
        ok: false,
        error: 'Co-Admin hanya diizinkan mereset kata sandi akun Peserta (student).',
      });
    }

    if (targetProf.role === 'admin' && targetUserId !== callerId) {
      return res.status(403).json({
        ok: false,
        error: 'Kata sandi sesama Admin Utama tidak dapat diubah dari sini.',
      });
    }

    const { error: resetErr } = await supabaseAdmin.auth.admin.updateUserById(targetUserId, {
      password: newPassword,
      email_confirm: true,
    });

    if (resetErr) {
      return res.status(500).json({
        ok: false,
        error: resetErr.message || 'Gagal memperbarui kata sandi pengguna.',
      });
    }

    return res.status(200).json({
      ok: true,
      email: targetProf.email,
      full_name: targetProf.full_name,
    });
  }

  return res.status(400).json({ ok: false, error: `Aksi "${action}" tidak dikenali.` });
}
