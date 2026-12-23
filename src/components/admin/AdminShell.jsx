import { useState } from 'react'
import { Link, useLocation } from 'react-router-dom'
import {
  Activity,
  Banknote,
  BarChart3,
  ChevronLeft,
  ChevronRight,
  CreditCard,
  LayoutDashboard,
  LifeBuoy,
  ListChecks,
  Menu,
  MessageSquareText,
  Settings,
  Shield,
  Users,
  Wrench,
  X,
} from 'lucide-react'
import { useAuth } from '../../context/AuthContext'
import ThemeToggle from '../ThemeToggle'
import '../../styles/admin.css'

const ADMIN_NAV = [
  { group: 'Overview', items: [{ to: '/admin', label: 'Dashboard', end: true }] },
  {
    group: 'Management',
    items: [
      { to: '/admin/chat', label: 'Chat / Support' },
      { to: '/admin/complaints', label: 'Keluhan' },
      { to: '/admin/reviews', label: 'Ulasan Pengguna', Icon: MessageSquareText },
      { to: '/admin/subscriptions', label: 'Langganan' },
      { to: '/admin/payments', label: 'Pembayaran' },
    ],
  },
]

const SUPER_ADMIN_NAV = [
  { group: 'Overview', items: [{ to: '/super-admin', label: 'Dashboard', end: true, Icon: LayoutDashboard }] },
  { group: 'User Management', items: [
    { to: '/super-admin/users', label: 'All Users', Icon: Users },
    { to: '/super-admin/user-activity', label: 'User Activity', Icon: Activity },
  ] },
  { group: 'Subscription & Finance', items: [
    { to: '/super-admin/subscriptions', label: 'Subscription Management', Icon: ListChecks },
    { to: '/super-admin/payments', label: 'Payment Verification', Icon: CreditCard },
    { to: '/super-admin/revenue', label: 'Revenue Reports', Icon: Banknote },
  ] },
  { group: 'System Management', items: [
    { to: '/super-admin/maintenance', label: 'Maintenance Mode', Icon: Wrench },
    { to: '/super-admin/bank-accounts', label: 'Bank Account Settings', Icon: Banknote },
    { to: '/super-admin/system', label: 'System Configuration', Icon: Settings },
  ] },
  { group: 'Monitoring', items: [
    { to: '/super-admin/reviews', label: 'User Reviews', Icon: MessageSquareText },
    { to: '/super-admin/logs', label: 'Activity Logs', Icon: Activity },
    { to: '/super-admin/reports', label: 'Reports', Icon: BarChart3 },
  ] },
]

function LogoMark({ size = 32 }) {
  return (
    <svg width={size} height={size} viewBox="0 0 48 48" fill="none" aria-hidden>
      <defs>
        <linearGradient id="adLanila" x1="8" y1="4" x2="40" y2="44">
          <stop stopColor="#1F6B4C" />
          <stop offset="1" stopColor="#C9A24B" />
        </linearGradient>
      </defs>
      <path
        d="M12 8c0-1.1.9-2 2-2h6c1.1 0 2 .9 2 2v20c0 .4.2.7.5 1l7 7c.8.8.2 2.2-1 2.2H14c-1.1 0-2-.9-2-2V8z"
        fill="url(#adLanila)"
      />
      <path
        d="M26 28c4-1 9 .3 12 3.5 1 .9.2 2.5-1 2.3-4-.6-8-2.5-10.5-5.5-.5-.6-.3-1.2-.5-1.3z"
        fill="url(#adLanila)"
        opacity="0.95"
      />
    </svg>
  )
}

export default function AdminShell({ title, badges = {}, children }) {
  const { profile, signOut } = useAuth()
  const loc = useLocation()
  const [collapsed, setCollapsed] = useState(false)
  const [mobileOpen, setMobileOpen] = useState(false)
  const isSuperAdmin = profile?.role === 'super_admin'
  const nav = isSuperAdmin ? SUPER_ADMIN_NAV : ADMIN_NAV

  async function logout() {
    await signOut()
    window.location.href = '/login'
  }

  function active(to, end) {
    if (end) return loc.pathname === to
    return loc.pathname === to || loc.pathname.startsWith(to + '/')
  }

  return (
    <div className="ad-page">
      <div className={`ad-shell${collapsed ? ' is-collapsed' : ''}${mobileOpen ? ' mobile-open' : ''}`}>
        {mobileOpen && <button className="ad-mobile-scrim" onClick={() => setMobileOpen(false)} aria-label="Tutup navigasi" />}
        <aside className="ad-sidebar">
          <div className="ad-brand">
            <LogoMark size={34} />
            <div className="ad-brand-text">
              <strong>Lanila</strong>
              <span>{isSuperAdmin ? 'SaaS Control Center' : 'Admin Panel'}</span>
            </div>
            <button type="button" className="ad-collapse-btn" onClick={() => setCollapsed((v) => !v)} aria-label={collapsed ? 'Perluas sidebar' : 'Ciutkan sidebar'}>
              {collapsed ? <ChevronRight size={17} /> : <ChevronLeft size={17} />}
            </button>
            <button type="button" className="ad-mobile-close" onClick={() => setMobileOpen(false)} aria-label="Tutup navigasi"><X size={18} /></button>
          </div>
          {nav.map((g) => (
            <div key={g.group}>
              <div className="ad-nav-group">{g.group}</div>
              {g.items.map((item) => (
                <Link
                  key={item.to}
                  to={item.to}
                  title={collapsed ? item.label : undefined}
                  onClick={() => setMobileOpen(false)}
                  className={
                    'ad-nav-link' + (active(item.to, item.end) ? ' is-active' : '')
                  }
                >
                  {item.Icon && <item.Icon size={17} strokeWidth={1.8} aria-hidden="true" />}
                  <span className="ad-nav-label">{item.label}</span>
                  {item.to === '/admin/chat' && badges.conversations > 0 && (
                    <span className="badge">{badges.conversations}</span>
                  )}
                  {item.to === '/admin/complaints' && badges.openComplaints > 0 && (
                    <span className="badge">{badges.openComplaints}</span>
                  )}
                  {(item.to === '/admin/payments' || item.to === '/super-admin/payments') && badges.pendingPayments > 0 && (
                    <span className="badge">{badges.pendingPayments}</span>
                  )}
                  {(item.to === '/admin/subscriptions' || item.to === '/super-admin/subscriptions') &&
                    badges.pendingSubscriptions > 0 && (
                      <span className="badge">{badges.pendingSubscriptions}</span>
                    )}
                </Link>
              ))}
            </div>
          ))}
          <div style={{ marginTop: 'auto', paddingTop: 16 }}>
            <button type="button" className="ad-nav-link" onClick={logout} title={collapsed ? 'Logout' : undefined}>
              <Shield size={17} aria-hidden="true" /><span className="ad-nav-label">Logout</span>
            </button>
          </div>
        </aside>

        <div className="ad-main">
          <header className="ad-topbar">
            <div className="ad-topbar-heading">
              {isSuperAdmin && <button type="button" className="ad-mobile-menu" onClick={() => setMobileOpen(true)} aria-label="Buka navigasi"><Menu size={20} /></button>}
              <h1>{title}</h1>
            </div>
            <div className="ad-topbar-right">
              <ThemeToggle label />
              <span className="ad-muted" style={{ fontSize: 12 }}>
                {profile?.full_name || profile?.email} · {profile?.role}
              </span>
              <button type="button" className="ad-btn ad-btn-ghost" onClick={logout}>
                Logout
              </button>
            </div>
          </header>
          <div className="ad-content">{children}</div>
          <div className="ad-footer">
            © {new Date().getFullYear()} Lanila · Better Tools · Brighter Days
          </div>
        </div>
      </div>

      {!isSuperAdmin && <nav className="ad-mobile-nav" aria-label="Admin mobile">
        <Link to="/admin"><LayoutDashboard size={17} />Home</Link>
        <Link to="/admin/chat"><LifeBuoy size={17} />Chat</Link>
        <Link to="/admin/complaints"><Activity size={17} />Keluhan</Link>
        <Link to="/admin/reviews"><MessageSquareText size={17} />Ulasan</Link>
        <Link to="/admin/payments"><CreditCard size={17} />Bayar</Link>
        <Link to="/admin/subscriptions"><ListChecks size={17} />Paket</Link>
      </nav>}
    </div>
  )
}
