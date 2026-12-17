import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Activity,
  ArrowUpRight,
  CreditCard,
  Gift,
  RefreshCw,
  TrendingUp,
  UserPlus,
  Users,
  Wallet,
} from 'lucide-react';
import { useFeedback } from '../components/FeedbackContext.jsx';
import { adminFetchAnalytics } from '../lib/api.js';
import { CATEGORIES, categoryLabel } from '../lib/scoring.js';

const PERIOD_OPTIONS = [
  { id: '7d', label: '7 Hari', days: 7 },
  { id: '30d', label: '30 Hari', days: 30 },
  { id: 'all', label: 'Semua', days: null },
];

const CHART_METRICS = [
  { id: 'revenue', label: 'Omset', unit: 'rp' },
  { id: 'signups', label: 'Pendaftar', unit: 'count' },
  { id: 'referrals', label: 'Referral', unit: 'count' },
  { id: 'attempts', label: 'Sesi Ujian', unit: 'count' },
];

const rupiah = (n) => 'Rp ' + Math.round(Number(n || 0)).toLocaleString('id-ID');

const compactRupiah = (n) => {
  const num = Number(n || 0);
  if (num >= 1_000_000) {
    const jt = (num / 1_000_000).toFixed(num % 1_000_000 === 0 ? 0 : 1).replace('.', ',');
    return `${jt}jt`;
  }
  if (num >= 1_000) {
    return `${Math.round(num / 1_000)}rb`;
  }
  return String(Math.round(num));
};

const formatDateShort = (iso) =>
  iso
    ? new Date(iso).toLocaleDateString('id-ID', {
        day: 'numeric',
        month: 'short',
      })
    : '-';

const formatDateTime = (iso) =>
  iso
    ? new Date(iso).toLocaleString('id-ID', {
        day: 'numeric',
        month: 'short',
        hour: '2-digit',
        minute: '2-digit',
      })
    : '-';

function toLocalDayKey(iso) {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export default function AdminAnalyticsTab({ onNavigateTab }) {
  const { notify } = useFeedback();

  const [period, setPeriod] = useState('30d');
  const [chartMetric, setChartMetric] = useState('revenue');
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [raw, setRaw] = useState({
    profiles: [],
    orders: [],
    referrals: [],
    attempts: [],
    entitlements: [],
  });

  const loadData = useCallback(
    async ({ silent = false } = {}) => {
      if (silent) setRefreshing(true);
      else setLoading(true);
      try {
        const res = await adminFetchAnalytics();
        setRaw(res);
      } catch (err) {
        notify.error(err.message || 'Gagal memuat data statistik.');
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [notify]
  );

  useEffect(() => {
    loadData();
  }, [loadData]);

  const stats = useMemo(() => {
    const periodCfg = PERIOD_OPTIONS.find((p) => p.id === period);
    const cutoffMs = periodCfg?.days
      ? Date.now() - periodCfg.days * 86400000
      : null;

    const inPeriod = (iso) => {
      if (!cutoffMs) return true;
      if (!iso) return false;
      const t = new Date(iso).getTime();
      return Number.isFinite(t) && t >= cutoffMs;
    };

    const studentProfilesAll = raw.profiles.filter((p) => p.role === 'student');
    const profilesAll = raw.profiles;
    const profilesInPeriod = profilesAll.filter((p) => inPeriod(p.created_at));
    const studentsInPeriod = studentProfilesAll.filter((p) => inPeriod(p.created_at));

    const ordersAll = raw.orders;
    const ordersInPeriod = ordersAll.filter((o) => inPeriod(o.created_at));
    const validOrdersInPeriod = ordersInPeriod.filter((o) => o.status !== 'failed');
    const validOrdersAll = ordersAll.filter((o) => o.status !== 'failed');

    const totalRevenuePeriod = validOrdersInPeriod.reduce(
      (sum, o) => sum + Number(o.amount_paid || 0),
      0
    );
    const totalRevenueAll = validOrdersAll.reduce(
      (sum, o) => sum + Number(o.amount_paid || 0),
      0
    );
    const activatedOrdersCount = validOrdersInPeriod.filter((o) => o.status === 'activated').length;
    const pendingOrdersCount = validOrdersInPeriod.filter(
      (o) => o.status === 'pending_signup'
    ).length;
    const avgOrderValue =
      validOrdersInPeriod.length > 0
        ? Math.round(totalRevenuePeriod / validOrdersInPeriod.length)
        : 0;

    const referralsAll = raw.referrals;
    const referralsInPeriod = referralsAll.filter((r) => inPeriod(r.created_at));
    const qualifiedReferralsPeriod = referralsInPeriod.filter(
      (r) => r.status === 'qualified'
    ).length;
    const waitingReferralsPeriod = referralsInPeriod.filter(
      (r) => r.status !== 'qualified'
    ).length;
    const referralConversion =
      referralsInPeriod.length > 0
        ? Math.round((qualifiedReferralsPeriod / referralsInPeriod.length) * 100)
        : 0;

    const attemptsInPeriod = raw.attempts.filter((a) => inPeriod(a.finished_at));
    const activeLearnersCount = new Set(attemptsInPeriod.map((a) => a.user_id)).size;
    const activePremiumUsers = new Set(raw.entitlements.map((e) => e.user_id)).size;

    // Daily trend series (7 days for '7d', 14 days for '30d'/'all')
    const trendDays = period === '7d' ? 7 : 10;
    const dayBuckets = [];
    const bucketMap = new Map();
    const today = new Date();
    today.setHours(0, 0, 0, 0);

    for (let i = trendDays - 1; i >= 0; i -= 1) {
      const d = new Date(today.getTime() - i * 86400000);
      const key = toLocalDayKey(d.toISOString());
      const bucket = {
        key,
        dayNum: String(d.getDate()),
        monthShort: d.toLocaleDateString('id-ID', { month: 'short' }),
        revenue: 0,
        orders: 0,
        signups: 0,
        referrals: 0,
        attempts: 0,
      };
      dayBuckets.push(bucket);
      bucketMap.set(key, bucket);
    }

    for (const o of validOrdersAll) {
      const k = toLocalDayKey(o.created_at);
      const b = bucketMap.get(k);
      if (b) {
        b.revenue += Number(o.amount_paid || 0);
        b.orders += 1;
      }
    }
    for (const p of profilesAll) {
      const k = toLocalDayKey(p.created_at);
      const b = bucketMap.get(k);
      if (b) b.signups += 1;
    }
    for (const r of referralsAll) {
      const k = toLocalDayKey(r.created_at);
      const b = bucketMap.get(k);
      if (b) b.referrals += 1;
    }
    for (const a of raw.attempts) {
      const k = toLocalDayKey(a.finished_at);
      const b = bucketMap.get(k);
      if (b) b.attempts += 1;
    }

    // Revenue by Product/Package
    const prodMap = new Map();
    for (const o of validOrdersInPeriod) {
      const key = o.product_code || o.item_title || o.scope || 'Paket Tryout';
      const cur = prodMap.get(key) || {
        key,
        label: o.item_title || o.product_code || 'Paket Tryout',
        code: o.product_code || '',
        count: 0,
        revenue: 0,
      };
      cur.count += 1;
      cur.revenue += Number(o.amount_paid || 0);
      prodMap.set(key, cur);
    }
    const productBreakdown = [...prodMap.values()].sort(
      (a, b) => b.revenue - a.revenue || b.count - a.count
    );

    // Target Exam Breakdown (from student profiles in period, or all students)
    const targetSource = studentsInPeriod.length > 0 ? studentsInPeriod : studentProfilesAll;
    const targetBreakdown = CATEGORIES.map((cat) => {
      const count = targetSource.filter(
        (p) => (p.target_exam || 'cpns').toLowerCase() === cat.id
      ).length;
      const pct = targetSource.length > 0 ? Math.round((count / targetSource.length) * 100) : 0;
      return { id: cat.id, name: cat.name, count, pct };
    }).sort((a, b) => b.count - a.count);

    // Top Referrers
    const refLeaderMap = new Map();
    for (const r of referralsInPeriod) {
      const key = r.referrer_email || r.referrer_name || 'unknown';
      const cur = refLeaderMap.get(key) || {
        key,
        name: r.referrer_name || 'Peserta',
        email: r.referrer_email || '',
        total: 0,
        qualified: 0,
      };
      cur.total += 1;
      if (r.status === 'qualified') cur.qualified += 1;
      refLeaderMap.set(key, cur);
    }
    const topReferrers = [...refLeaderMap.values()]
      .sort((a, b) => b.qualified - a.qualified || b.total - a.total)
      .slice(0, 5);

    const referredEmailSet = new Set(
      referralsAll.map((r) => String(r.referred_email || '').trim().toLowerCase()).filter(Boolean)
    );

    return {
      totalRevenuePeriod,
      totalRevenueAll,
      validOrdersCount: validOrdersInPeriod.length,
      activatedOrdersCount,
      pendingOrdersCount,
      avgOrderValue,
      totalUsersAll: profilesAll.length,
      totalStudentsAll: studentProfilesAll.length,
      newUsersPeriod: profilesInPeriod.length,
      newStudentsPeriod: studentsInPeriod.length,
      activePremiumUsers,
      totalReferralsPeriod: referralsInPeriod.length,
      totalReferralsAll: referralsAll.length,
      qualifiedReferralsPeriod,
      waitingReferralsPeriod,
      referralConversion,
      attemptsPeriod: attemptsInPeriod.length,
      activeLearnersCount,
      dayBuckets,
      productBreakdown,
      targetBreakdown,
      topReferrers,
      referredEmailSet,
      recentOrders: ordersInPeriod.slice(0, 6),
      recentUsers: profilesInPeriod.slice(0, 6),
    };
  }, [raw, period]);

  const activeChartCfg = CHART_METRICS.find((m) => m.id === chartMetric) || CHART_METRICS[0];
  const chartMaxVal = useMemo(() => {
    const vals = stats.dayBuckets.map((b) => Number(b[chartMetric] || 0));
    return Math.max(1, ...vals);
  }, [stats.dayBuckets, chartMetric]);
  const chartTotalWindow = useMemo(
    () => stats.dayBuckets.reduce((sum, b) => sum + Number(b[chartMetric] || 0), 0),
    [stats.dayBuckets, chartMetric]
  );

  if (loading) {
    return (
      <div className="ws-panel" style={{ padding: '28px 24px' }}>
        Menghitung statistik transaksi, omset, pendaftaran, dan referral...
      </div>
    );
  }

  return (
    <div className="adm-analytics-wrap">
      {/* Header + Period Controls */}
      <div className="adm-page-head">
        <div>
          <h2 style={{ fontSize: 'clamp(20px, 2.4vw, 24px)', fontWeight: 800 }}>
            Statistik & Perkembangan Bisnis
          </h2>
          <p style={{ color: 'var(--ink-secondary)', fontSize: '13.5px', marginTop: '2px' }}>
            Pantau omset masuk, transaksi paket, pertumbuhan pendaftar, aktivitas ujian, dan performa referral.
          </p>
        </div>

        <div className="adm-analytics-controls">
          <div className="adm-period-pills" role="group" aria-label="Filter rentang waktu statistik">
            {PERIOD_OPTIONS.map((opt) => (
              <button
                key={opt.id}
                type="button"
                className={`btn btn-sm ${period === opt.id ? 'btn-primary' : 'btn-subtle'}`}
                onClick={() => setPeriod(opt.id)}
              >
                {opt.label}
              </button>
            ))}
          </div>

          <button
            type="button"
            className="btn btn-outline btn-sm"
            disabled={refreshing}
            onClick={() => loadData({ silent: true })}
          >
            <RefreshCw size={14} className={refreshing ? 'adm-spin' : ''} />
            {refreshing ? 'Memuat...' : 'Segarkan'}
          </button>
        </div>
      </div>

      {/* 4 Primary KPI Cards */}
      <section className="adm-kpi-grid" aria-label="Ringkasan metrik utama">
        <article className="adm-kpi-card is-accent">
          <div className="adm-kpi-top">
            <span className="adm-kpi-lbl">Total Omset</span>
            <span className="ws-metric-icon is-emerald">
              <Wallet size={15} />
            </span>
          </div>
          <strong className="mono adm-kpi-val is-currency">
            {rupiah(stats.totalRevenuePeriod)}
          </strong>
          <span className="adm-kpi-sub">
            {period === 'all'
              ? `Rata-rata ${rupiah(stats.avgOrderValue)} / order`
              : `Akumulasi total: ${rupiah(stats.totalRevenueAll)}`}
          </span>
        </article>

        <article className="adm-kpi-card">
          <div className="adm-kpi-top">
            <span className="adm-kpi-lbl">Transaksi Masuk</span>
            <span className="ws-metric-icon is-cobalt">
              <CreditCard size={15} />
            </span>
          </div>
          <strong className="mono adm-kpi-val">{stats.validOrdersCount}</strong>
          <span className="adm-kpi-sub">
            {stats.activatedOrdersCount} aktif · {stats.pendingOrdersCount} menunggu daftar
          </span>
        </article>

        <article className="adm-kpi-card">
          <div className="adm-kpi-top">
            <span className="adm-kpi-lbl">User Mendaftar</span>
            <span className="ws-metric-icon is-accent">
              <UserPlus size={15} />
            </span>
          </div>
          <strong className="mono adm-kpi-val">{stats.newUsersPeriod}</strong>
          <span className="adm-kpi-sub">
            Total {stats.totalUsersAll} akun · {stats.activePremiumUsers} berbayar aktif
          </span>
        </article>

        <article className="adm-kpi-card">
          <div className="adm-kpi-top">
            <span className="adm-kpi-lbl">Total Referral</span>
            <span className="ws-metric-icon is-amber">
              <Gift size={15} />
            </span>
          </div>
          <strong className="mono adm-kpi-val">{stats.totalReferralsPeriod}</strong>
          <span className="adm-kpi-sub">
            {stats.qualifiedReferralsPeriod} aktif ({stats.referralConversion}% konversi)
          </span>
        </article>
      </section>

      {/* Daily Trend Bar Chart */}
      <section className="ws-panel adm-trend-card">
        <div className="adm-trend-head">
          <div>
            <h3 className="ws-section-title">
              <TrendingUp size={16} style={{ color: 'var(--cobalt)' }} />
              Tren Harian ({stats.dayBuckets.length} Hari Terakhir)
            </h3>
            <p className="ws-section-sub">
              Total {stats.dayBuckets.length} hari:{' '}
              <strong className="mono" style={{ color: 'var(--ink-primary)' }}>
                {activeChartCfg.unit === 'rp'
                  ? rupiah(chartTotalWindow)
                  : `${chartTotalWindow} ${activeChartCfg.label.toLowerCase()}`}
              </strong>
            </p>
          </div>

          <div className="adm-chart-tabs" role="tablist" aria-label="Pilih metrik grafik harian">
            {CHART_METRICS.map((m) => (
              <button
                key={m.id}
                type="button"
                role="tab"
                aria-selected={chartMetric === m.id}
                className={`btn btn-sm ${chartMetric === m.id ? 'btn-primary' : 'btn-subtle'}`}
                onClick={() => setChartMetric(m.id)}
              >
                {m.label}
              </button>
            ))}
          </div>
        </div>

        <div className="ws-chart-canvas">
          <div className="adm-bar-grid">
            {stats.dayBuckets.map((b) => {
              const val = Number(b[chartMetric] || 0);
              const pct = val > 0 ? Math.max(8, Math.round((val / chartMaxVal) * 100)) : 0;
              const valLabel =
                val === 0
                  ? '0'
                  : activeChartCfg.unit === 'rp'
                  ? compactRupiah(val)
                  : String(val);

              return (
                <div key={b.key} className="adm-bar-col">
                  <span className={`mono adm-bar-val ${val === 0 ? 'is-zero' : ''}`}>
                    {valLabel}
                  </span>
                  <div className="adm-bar-track">
                    <div
                      className={`adm-bar-fill ${
                        chartMetric === 'revenue'
                          ? 'is-emerald'
                          : chartMetric === 'signups'
                          ? 'is-cobalt'
                          : chartMetric === 'referrals'
                          ? 'is-amber'
                          : 'is-accent'
                      }`}
                      style={{ height: `${pct}%` }}
                      title={`${b.dayNum} ${b.monthShort}: ${
                        activeChartCfg.unit === 'rp' ? rupiah(val) : `${val} ${activeChartCfg.label}`
                      }`}
                    />
                  </div>
                  <span className="ws-spark-lbl">
                    <strong>{b.dayNum}</strong>
                    <span>{b.monthShort}</span>
                  </span>
                </div>
              );
            })}
          </div>
        </div>
      </section>

      {/* Breakdown Row: Revenue per Product + Target & Engagement + Top Referrers */}
      <div className="adm-analytics-grid">
        {/* Omset per Paket / Produk */}
        <section className="ws-panel adm-block">
          <div className="ws-section-head">
            <div>
              <h3 className="ws-section-title">Omset per Paket</h3>
              <p className="ws-section-sub">Kontribusi transaksi tiap produk berbayar</p>
            </div>
            {onNavigateTab && (
              <button
                type="button"
                className="btn btn-subtle btn-sm"
                onClick={() => onNavigateTab('payments')}
              >
                Lynk.id <ArrowUpRight size={13} />
              </button>
            )}
          </div>

          {stats.productBreakdown.length === 0 ? (
            <div className="adm-empty-note">
              Belum ada transaksi masuk pada rentang waktu ini.
            </div>
          ) : (
            <div className="adm-breakdown-list">
              {stats.productBreakdown.map((item) => {
                const sharePct =
                  stats.totalRevenuePeriod > 0
                    ? Math.round((item.revenue / stats.totalRevenuePeriod) * 100)
                    : 0;
                return (
                  <div key={item.key} className="adm-breakdown-item">
                    <div className="adm-breakdown-row">
                      <strong className="adm-breakdown-title">{item.label}</strong>
                      <span className="mono adm-breakdown-val">{rupiah(item.revenue)}</span>
                    </div>
                    <div className="adm-progress-track">
                      <div
                        className="adm-progress-fill is-emerald"
                        style={{ width: `${Math.max(4, sharePct)}%` }}
                      />
                    </div>
                    <span className="adm-breakdown-meta">
                      {item.count} transaksi · {sharePct}% dari omset
                    </span>
                  </div>
                );
              })}
            </div>
          )}
        </section>

        {/* Target Pendaftar & Aktivitas Ujian + Top Referrer */}
        <div className="adm-analytics-side">
          <section className="ws-panel adm-block">
            <div className="ws-section-head">
              <div>
                <h3 className="ws-section-title">
                  <Activity size={15} style={{ color: 'var(--accent)' }} />
                  Minat Kategori & Aktivitas
                </h3>
                <p className="ws-section-sub">
                  {stats.attemptsPeriod} sesi selesai oleh {stats.activeLearnersCount} peserta aktif
                </p>
              </div>
            </div>

            <div className="adm-breakdown-list">
              {stats.targetBreakdown.map((cat) => (
                <div key={cat.id} className="adm-breakdown-item">
                  <div className="adm-breakdown-row">
                    <span style={{ fontSize: '13px', fontWeight: 700 }}>{cat.name}</span>
                    <span className="mono" style={{ fontSize: '12.5px', fontWeight: 800 }}>
                      {cat.count} <span style={{ color: 'var(--ink-muted)' }}>({cat.pct}%)</span>
                    </span>
                  </div>
                  <div className="adm-progress-track">
                    <div
                      className="adm-progress-fill is-cobalt"
                      style={{ width: cat.count > 0 ? `${Math.max(4, cat.pct)}%` : '0%' }}
                    />
                  </div>
                </div>
              ))}
            </div>
          </section>

          <section className="ws-panel adm-block">
            <div className="ws-section-head">
              <div>
                <h3 className="ws-section-title">Top Pengundang Referral</h3>
                <p className="ws-section-sub">
                  {stats.qualifiedReferralsPeriod} selesai tryout · {stats.waitingReferralsPeriod}{' '}
                  menunggu
                </p>
              </div>
              {onNavigateTab && (
                <button
                  type="button"
                  className="btn btn-subtle btn-sm"
                  onClick={() => onNavigateTab('materials')}
                >
                  Detail <ArrowUpRight size={13} />
                </button>
              )}
            </div>

            {stats.topReferrers.length === 0 ? (
              <div className="adm-empty-note">
                Belum ada referral tercatat pada rentang waktu ini.
              </div>
            ) : (
              <div className="adm-feed-list">
                {stats.topReferrers.map((r, idx) => (
                  <div key={r.key} className="adm-feed-row">
                    <div style={{ minWidth: 0, flex: 1 }}>
                      <strong className="adm-feed-title">
                        #{idx + 1} {r.name}
                      </strong>
                      <span className="adm-feed-sub mono">{r.email}</span>
                    </div>
                    <span className="tag tag-emerald mono">
                      {r.qualified}/{r.total} aktif
                    </span>
                  </div>
                ))}
              </div>
            )}
          </section>
        </div>
      </div>

      {/* Live Monitoring Feeds: Recent Transactions + Recent Registrations */}
      <div className="adm-analytics-grid">
        {/* Transaksi Terbaru */}
        <section className="ws-panel adm-block">
          <div className="ws-section-head">
            <div>
              <h3 className="ws-section-title">
                <CreditCard size={15} style={{ color: 'var(--emerald)' }} />
                Transaksi Terbaru
              </h3>
              <p className="ws-section-sub">Pembelian paket & aktivasi terbaru</p>
            </div>
            {onNavigateTab && (
              <button
                type="button"
                className="btn btn-subtle btn-sm"
                onClick={() => onNavigateTab('payments')}
              >
                Semua <ArrowUpRight size={13} />
              </button>
            )}
          </div>

          {stats.recentOrders.length === 0 ? (
            <div className="adm-empty-note">Belum ada transaksi tercatat.</div>
          ) : (
            <div className="adm-feed-list">
              {stats.recentOrders.map((o) => {
                const statusTag =
                  o.status === 'activated'
                    ? { cls: 'tag-emerald', label: 'Aktif' }
                    : o.status === 'pending_signup'
                    ? { cls: 'tag-amber', label: 'Menunggu Daftar' }
                    : { cls: 'tag-crimson', label: 'Gagal' };

                return (
                  <div key={o.id} className="adm-feed-row">
                    <div style={{ minWidth: 0, flex: 1 }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap' }}>
                        <strong className="adm-feed-title">
                          {o.buyer_name || o.resolved_email || 'Pembeli'}
                        </strong>
                        <span className={`tag ${statusTag.cls}`} style={{ fontSize: '10.5px', padding: '2px 7px' }}>
                          {statusTag.label}
                        </span>
                      </div>
                      <span className="adm-feed-sub">
                        {o.item_title || o.product_code || 'Paket Tryout'} ·{' '}
                        <span className="mono">{formatDateTime(o.created_at)}</span>
                      </span>
                    </div>
                    <strong className="mono adm-feed-amount">{rupiah(o.amount_paid)}</strong>
                  </div>
                );
              })}
            </div>
          )}
        </section>

        {/* Pendaftar Terbaru */}
        <section className="ws-panel adm-block">
          <div className="ws-section-head">
            <div>
              <h3 className="ws-section-title">
                <Users size={15} style={{ color: 'var(--cobalt)' }} />
                Pendaftar Terbaru
              </h3>
              <p className="ws-section-sub">Akun peserta yang baru bergabung</p>
            </div>
            {onNavigateTab && (
              <button
                type="button"
                className="btn btn-subtle btn-sm"
                onClick={() => onNavigateTab('students')}
              >
                Direktori <ArrowUpRight size={13} />
              </button>
            )}
          </div>

          {stats.recentUsers.length === 0 ? (
            <div className="adm-empty-note">Belum ada pendaftar pada rentang waktu ini.</div>
          ) : (
            <div className="adm-feed-list">
              {stats.recentUsers.map((u) => (
                <div key={u.id} className="adm-feed-row">
                  <div style={{ minWidth: 0, flex: 1 }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap' }}>
                      <strong className="adm-feed-title">{u.full_name || 'Peserta'}</strong>
                      <span className="tag tag-cobalt mono" style={{ fontSize: '10px', padding: '1px 6px' }}>
                        {categoryLabel(u.target_exam || 'cpns')}
                      </span>
                      {stats.referredEmailSet.has(String(u.email || '').trim().toLowerCase()) && (
                        <span className="tag tag-amber" style={{ fontSize: '10px', padding: '1px 6px' }}>
                          Referral
                        </span>
                      )}
                    </div>
                    <span className="adm-feed-sub mono">
                      {u.email} · {formatDateShort(u.created_at)}
                    </span>
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
