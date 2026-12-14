function loadImageSafe(src) {
  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = src;
  });
}

function drawRoundedRect(ctx, x, y, w, h, r) {
  const radius = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.arcTo(x + w, y, x + w, y + h, radius);
  ctx.arcTo(x + w, y + h, x, y + h, radius);
  ctx.arcTo(x, y + h, x, y, radius);
  ctx.arcTo(x, y, x + w, y, radius);
  ctx.closePath();
}

function wrapText(ctx, text, maxWidth, maxLines = 3) {
  const words = String(text || '').trim().split(/\s+/);
  const lines = [];
  let line = '';
  for (const word of words) {
    const test = line ? `${line} ${word}` : word;
    if (ctx.measureText(test).width > maxWidth && line) {
      lines.push(line);
      line = word;
      if (lines.length >= maxLines) break;
    } else {
      line = test;
    }
  }
  if (line && lines.length < maxLines) lines.push(line);
  if (lines.length === maxLines && words.join(' ').length > lines.join(' ').length) {
    lines[maxLines - 1] = lines[maxLines - 1].replace(/\s+\S*$/, '') + '...';
  }
  return lines;
}

export function buildReferralLink(referralCode) {
  const origin =
    typeof window !== 'undefined' ? window.location.origin : 'https://nexxx-ora.vercel.app';
  return referralCode ? `${origin}/?ref=${encodeURIComponent(referralCode)}` : origin;
}

export function buildPromoShareText({
  tryoutTitle,
  score,
  maxScore,
  skdVerdict,
  referralLink,
}) {
  const statusLine = skdVerdict
    ? skdVerdict.pass
      ? 'Status: Lulus Passing Grade'
      : 'Status: Masih Latihan Kejar Passing Grade'
    : 'Simulasi CAT Terstandar';

  const breakdown = skdVerdict?.checks
    ? skdVerdict.checks
        .filter((c) => c.id !== 'TOTAL')
        .map((c) => `${c.label}: ${c.score}/${c.max}`)
        .join(' | ')
    : '';

  return [
    `Baru selesai nyobain Tryout Gratis "${tryoutTitle}" di Nexora!`,
    `Skor aku: ${score}/${maxScore} (${statusLine})`,
    breakdown ? breakdown : null,
    '',
    'Uji kemampuan CAT BKN kamu juga secara gratis lengkap dengan pembahasan & nilai passing grade resmi. Daftar langsung lewat link ini (tanpa kode manual):',
    referralLink,
  ]
    .filter((line) => line !== null)
    .join('\n');
}

export async function renderScoreCardPng({
  studentName = 'Peserta Nexora',
  tryout,
  attempt,
  skdVerdict,
}) {
  if (typeof document !== 'undefined' && document.fonts?.ready) {
    try {
      await document.fonts.ready;
    } catch {
      // lanjutkan walau fonts.ready gagal
    }
  }

  const width = 1080;
  const height = 1350;
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');

  // Latar belakang kertas hangat editorial
  ctx.fillStyle = '#f6f3ec';
  ctx.fillRect(0, 0, width, height);

  // Bingkai garis tipis editorial di tepi
  ctx.strokeStyle = '#d8d2c7';
  ctx.lineWidth = 3;
  drawRoundedRect(ctx, 36, 36, width - 72, height - 72, 32);
  ctx.stroke();

  // Header brand
  const logoImg = await loadImageSafe('/logo-light.png');
  if (logoImg) {
    ctx.drawImage(logoImg, 84, 82, 64, 64);
  } else {
    ctx.fillStyle = '#181816';
    drawRoundedRect(ctx, 84, 82, 64, 64, 16);
    ctx.fill();
    ctx.fillStyle = '#ffffff';
    ctx.font = 'bold 34px system-ui, sans-serif';
    ctx.fillText('N', 103, 126);
  }

  ctx.fillStyle = '#181816';
  ctx.font = '800 32px system-ui, -apple-system, sans-serif';
  ctx.fillText('NEXORA', 166, 114);
  ctx.fillStyle = '#6c6860';
  ctx.font = '600 18px system-ui, -apple-system, sans-serif';
  ctx.fillText('SIMULASI CAT TERUKUR', 166, 142);

  // Pill tanggal & label
  const dateLabel = new Date(attempt?.finished_at || Date.now()).toLocaleDateString('id-ID', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  });
  ctx.fillStyle = '#e8e3d8';
  drawRoundedRect(ctx, width - 320, 88, 236, 46, 23);
  ctx.fill();
  ctx.fillStyle = '#2d2b28';
  ctx.font = '700 18px ui-monospace, monospace';
  ctx.textAlign = 'center';
  ctx.fillText(dateLabel.toUpperCase(), width - 202, 118);
  ctx.textAlign = 'left';

  // Kicker + Nama Paket
  ctx.fillStyle = '#d9481f';
  ctx.font = '800 20px ui-monospace, monospace';
  ctx.fillText('RAPOR HASIL TRYOUT GRATIS', 84, 224);

  ctx.fillStyle = '#181816';
  ctx.font = '800 40px system-ui, -apple-system, sans-serif';
  const titleLines = wrapText(ctx, tryout?.title || 'Simulasi SKD CPNS', width - 168, 2);
  let y = 278;
  titleLines.forEach((line) => {
    ctx.fillText(line, 84, y);
    y += 50;
  });

  // Nama Peserta & Formasi
  ctx.fillStyle = '#5a564f';
  ctx.font = '600 24px system-ui, -apple-system, sans-serif';
  ctx.fillText(`Peserta: ${studentName}`, 84, y + 18);

  // Kartu Hero Skor Utama
  const heroY = y + 54;
  const heroH = 264;
  ctx.fillStyle = '#181816';
  drawRoundedRect(ctx, 84, heroY, width - 168, heroH, 28);
  ctx.fill();

  ctx.fillStyle = '#c8c3b8';
  ctx.font = '700 20px ui-monospace, monospace';
  ctx.fillText('TOTAL SKOR SIMULASI', 132, heroY + 62);

  const maxScore = attempt?.max_score || skdVerdict?.max || 550;
  ctx.fillStyle = '#ffffff';
  ctx.font = '800 108px ui-monospace, monospace';
  const scoreStr = String(attempt?.score ?? 0);
  ctx.fillText(scoreStr, 132, heroY + 172);

  const scoreWidth = ctx.measureText(scoreStr).width;
  ctx.fillStyle = '#a8a298';
  ctx.font = '600 32px ui-monospace, monospace';
  ctx.fillText(`/ ${maxScore} poin`, 146 + scoreWidth, heroY + 172);

  // Badge Passing Grade / Evaluasi
  const verdictOk = skdVerdict ? skdVerdict.pass : true;
  const badgeText = skdVerdict
    ? skdVerdict.pass
      ? '✓ MEMENUHI PASSING GRADE'
      : 'BELUM MEMENUHI PASSING GRADE'
    : `AKURASI ${attempt?.correct_count || 0} BENAR`;

  ctx.font = '800 18px ui-monospace, monospace';
  const badgeW = Math.min(width - 264, Math.max(280, Math.ceil(ctx.measureText(badgeText).width) + 44));
  ctx.fillStyle = skdVerdict ? (verdictOk ? '#13795b' : '#b42318') : '#2747d8';
  drawRoundedRect(ctx, 132, heroY + 196, badgeW, 44, 12);
  ctx.fill();
  ctx.fillStyle = '#ffffff';
  ctx.fillText(badgeText, 154, heroY + 225);

  // Kartu Rincian Subtes / Statistik
  const detY = heroY + heroH + 34;
  const detH = 386;
  ctx.fillStyle = '#ffffff';
  drawRoundedRect(ctx, 84, detY, width - 168, detH, 28);
  ctx.fill();
  ctx.strokeStyle = '#e2ddd3';
  ctx.lineWidth = 2;
  ctx.stroke();

  if (skdVerdict?.checks?.length) {
    ctx.fillStyle = '#181816';
    ctx.font = '800 24px system-ui, -apple-system, sans-serif';
    ctx.fillText(`Rincian Subtes · ${skdVerdict.ruleLabel || 'Formasi Umum'}`, 124, detY + 56);

    const subChecks = skdVerdict.checks.filter((c) => c.id !== 'TOTAL').slice(0, 3);
    let rowY = detY + 114;
    subChecks.forEach((chk) => {
      ctx.fillStyle = '#181816';
      ctx.font = '700 22px system-ui, -apple-system, sans-serif';
      ctx.fillText(`${chk.label} — ${chk.full}`, 124, rowY);

      ctx.textAlign = 'right';
      ctx.fillStyle = chk.ok ? '#13795b' : '#b42318';
      ctx.font = '800 22px ui-monospace, monospace';
      const rightLabel = `${chk.score}/${chk.max}${chk.min != null ? ` (Min ${chk.min})` : ''}`;
      ctx.fillText(rightLabel, width - 124, rowY);
      ctx.textAlign = 'left';

      // Progress bar
      const barX = 124;
      const barY = rowY + 18;
      const barW = width - 248;
      const barH = 16;
      ctx.fillStyle = '#eeeae1';
      drawRoundedRect(ctx, barX, barY, barW, barH, 8);
      ctx.fill();

      const ratio = chk.max > 0 ? Math.min(1, chk.score / chk.max) : 0;
      ctx.fillStyle = chk.ok ? '#13795b' : '#b42318';
      drawRoundedRect(ctx, barX, barY, Math.max(16, barW * ratio), barH, 8);
      ctx.fill();

      rowY += 92;
    });
  } else {
    ctx.fillStyle = '#181816';
    ctx.font = '800 24px system-ui, -apple-system, sans-serif';
    ctx.fillText('Ringkasan Pengerjaan', 124, detY + 62);

    const metrics = [
      { label: 'Jawaban Benar', val: String(attempt?.correct_count ?? 0), color: '#13795b' },
      { label: 'Jawaban Salah', val: String(attempt?.wrong_count ?? 0), color: '#b42318' },
      { label: 'Tidak Dijawab', val: String(attempt?.empty_count ?? 0), color: '#6c6860' },
    ];
    let mx = 124;
    metrics.forEach((m) => {
      ctx.fillStyle = '#f6f3ec';
      drawRoundedRect(ctx, mx, detY + 110, 260, 180, 20);
      ctx.fill();
      ctx.fillStyle = m.color;
      ctx.font = '800 64px ui-monospace, monospace';
      ctx.fillText(m.val, mx + 28, detY + 204);
      ctx.fillStyle = '#4e4b45';
      ctx.font = '700 20px system-ui, sans-serif';
      ctx.fillText(m.label, mx + 28, detY + 252);
      mx += 286;
    });
  }

  // Footer ajakan uji skor gratis
  const footY = detY + detH + 34;
  const footH = height - footY - 82;
  ctx.fillStyle = '#fdf0eb';
  drawRoundedRect(ctx, 84, footY, width - 168, footH, 24);
  ctx.fill();
  ctx.strokeStyle = '#e7b5a6';
  ctx.lineWidth = 2;
  ctx.stroke();

  ctx.fillStyle = '#d9481f';
  ctx.font = '800 24px system-ui, -apple-system, sans-serif';
  ctx.fillText('Berani uji skor tryout gratis kamu juga?', 122, footY + 56);
  ctx.fillStyle = '#3f3d39';
  ctx.font = '600 20px system-ui, -apple-system, sans-serif';
  ctx.fillText('Cek pembahasan lengkap & ambang batas SKD CAT BKN via tautan undangan.', 122, footY + 94);

  const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/png'));
  const dataUrl = canvas.toDataURL('image/png');
  const safeSlug = String(tryout?.category || 'nexora').toLowerCase();
  const filename = `rapor-nexora-${safeSlug}-${attempt?.score ?? 0}.png`;
  const file =
    blob && typeof File !== 'undefined'
      ? new File([blob], filename, { type: 'image/png' })
      : null;

  return { blob, file, dataUrl, filename };
}

export function triggerDownloadDataUrl(dataUrl, filename) {
  if (!dataUrl || typeof document === 'undefined') return;
  const a = document.createElement('a');
  a.href = dataUrl;
  a.download = filename || 'rapor-nexora.png';
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
}

export async function shareToWhatsAppWithCard({ shareText, cardFile, cardDataUrl, cardFilename }) {
  const isMobileUa =
    typeof navigator !== 'undefined' &&
    /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent || '');

  // Salin teks terlebih dahulu agar selalu siap ditempel di mana saja
  let copiedText = false;
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(shareText);
      copiedText = true;
    }
  } catch {
    copiedText = false;
  }

  // Di HP, prioritaskan Web Share API agar gambar PNG + teks bisa langsung menempel ke WhatsApp!
  if (isMobileUa && cardFile && typeof navigator.canShare === 'function') {
    try {
      if (navigator.canShare({ files: [cardFile], text: shareText })) {
        await navigator.share({
          title: 'Hasil Simulasi Tryout Nexora',
          text: shareText,
          files: [cardFile],
        });
        return { mode: 'native_share', copiedText };
      }
    } catch (err) {
      if (err?.name === 'AbortError') {
        return { mode: 'cancelled', copiedText };
      }
      // Fallback ke WhatsApp link + download PNG di bawah jika OS menolak file share
    }
  }

  // Desktop atau fallback: unduh kartu gambar PNG otomatis + salin gambar (jika browser mendukung) + buka WhatsApp
  if (cardDataUrl) {
    triggerDownloadDataUrl(cardDataUrl, cardFilename);
  }

  const waUrl = `https://wa.me/?text=${encodeURIComponent(shareText)}`;
  window.open(waUrl, '_blank', 'noopener,noreferrer');
  return { mode: 'wa_url_with_download', copiedText };
}
