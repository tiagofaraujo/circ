import React, { useEffect, useRef, useState } from 'react';
import { Link, NavLink, useNavigate, useLocation } from 'react-router-dom';
import { useAuth } from '../auth/AuthContext';
import { useLanguage } from '../context/LanguageContext';
import { useMyCircInstall } from '../pwa/MyCircInstall';

export function AppIcon({ name, className = '' }) {
  return <i className={`fa-solid fa-${name} ${className}`} aria-hidden="true" />;
}

const accountLinks = [
  ['/conta', 'house', 'Início', 'Home'],
  ['/conta/programa', 'calendar-days', 'Programa', 'Programme'],
  ['/conta/inscricoes', 'ticket', 'Inscrições', 'Registration'],
  ['/conta/submissoes', 'file-lines', 'Trabalhos', 'Submissions'],
  ['/conta/perfil', 'user', 'Perfil', 'Profile'],
];

export default function MyCircShell({ children }) {
  const { user, access, isAdmin, signOut } = useAuth();
  const { language, toggleLanguage } = useLanguage();
  const en = language === 'en';
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const mobileMenuButton = useRef(null);
  useEffect(() => { setMobileMenuOpen(false); }, [pathname]);
  const [online, setOnline] = useState(() => navigator.onLine);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [avatarFailed, setAvatarFailed] = useState(false);
  const { installed } = useMyCircInstall();

  useEffect(() => {
    const update = () => setOnline(navigator.onLine);
    window.addEventListener('online', update);
    window.addEventListener('offline', update);
    return () => {
      window.removeEventListener('online', update);
      window.removeEventListener('offline', update);
    };
  }, []);

  useEffect(() => {
    setAvatarFailed(false);
  }, [user?.photoURL]);

  const logout = async () => {
    setBusy(true);
    setError('');
    try {
      await signOut();
      navigate('/login', { replace: true });
    } catch {
      setError(en ? 'Could not sign out. Please try again.' : 'Não foi possível terminar a sessão. Tente novamente.');
    } finally {
      setBusy(false);
    }
  };

  const links = accountLinks.map(([to, icon, pt, english]) => (
    <NavLink key={to} to={to} end={to === '/conta'} className={({ isActive }) => isActive ? 'is-active' : ''}>
      <AppIcon name={icon} /><span>{en ? english : pt}</span>
    </NavLink>
  ));

  const managementLinks = [
    (access?.canViewRegistrations || access?.canManageRegistrations) && ['/admin', 'users', 'Gestão de inscrições', 'Registration management', true],
    isAdmin && access?.canManageRegistrations && ['/admin/transferencias', 'money-bill-transfer', 'Transferências', 'Bank transfers', false],
    access?.canManageBilling && ['/admin/faturacao', 'file-invoice-dollar', 'Faturação', 'Invoicing', false],
    access?.canManageSubmissions && ['/admin/submissoes', 'clipboard-check', 'Gestão de submissões', 'Submission management', false],
    access?.canManageSubmissions && ['/admin/avaliacoes', 'list-check', 'Superavaliador', 'Review supervisor', false],
    access?.canReviewSubmissions && ['/conta/revisoes', 'pen-to-square', 'As minhas avaliações', 'My evaluations', false],
    isAdmin && ['/admin/empresas', 'users', 'Empresas e vouchers', 'Companies and vouchers', false],
    isAdmin && ['/admin/notificacoes', 'bell', 'Criar notificações', 'Create notifications', false],
    access?.canUseSecretariat && ['/admin/estudantes', 'graduation-cap', 'Validar estudantes', 'Student verification', false],
    access?.canUseSecretariat && ['/admin/secretariado', 'id-card', 'Secretariado', 'Event desk', false],
  ].filter(Boolean).map(([to, icon, pt, english, end]) => (
    <NavLink key={to} to={to} end={end} className={({ isActive }) => isActive ? 'is-active' : ''}>
      <AppIcon name={icon} /><span>{en ? english : pt}</span>
    </NavLink>
  ));

  const avatarUrl = user?.photoURL || '';
  const avatarFallback = (user?.displayName || user?.email || 'C').trim().slice(0, 1).toUpperCase();

  return (
    <div className={`my-circ-app${user ? ' my-circ-app--signed-in' : ''}`}>
      <a className="my-circ-skip" href="#my-circ-content">{en ? 'Skip to content' : 'Saltar para o conteúdo'}</a>
      <header className="my-circ-topbar">
        <Link className="my-circ-brand" to={user ? '/conta' : '/login'} aria-label="My CIRC">
          <img src="/logo.png" alt="CIRC" width="151" height="43" />
          <span>MY CIRC</span>
        </Link>
        <div className="my-circ-topbar__actions">
          <button type="button" className="my-circ-language" onClick={toggleLanguage} aria-label={en ? 'Switch to Portuguese' : 'Mudar para inglês'}>
            <span className={en ? '' : 'is-current'}>PT</span><span aria-hidden="true">/</span><span className={en ? 'is-current' : ''}>EN</span>
          </button>
          {user ? <>
            <NavLink className="my-circ-icon-button my-circ-notifications-link" to="/conta/notificacoes" aria-label={en ? 'Open notifications' : 'Abrir notificações'} title={en ? 'Notifications' : 'Notificações'}>
              <AppIcon name="bell" />
            </NavLink>
            <Link className="my-circ-avatar" to="/conta/perfil" aria-label={en ? 'Your profile' : 'O seu perfil'}>
              {avatarUrl && !avatarFailed ? (
                <img
                  src={avatarUrl}
                  alt=""
                  referrerPolicy="no-referrer"
                  onError={() => setAvatarFailed(true)}
                />
              ) : avatarFallback}
            </Link>
            <button className="my-circ-icon-button" type="button" onClick={logout} disabled={busy} aria-label={en ? 'Sign out' : 'Terminar sessão'} title={en ? 'Sign out' : 'Terminar sessão'}>
              <AppIcon name="arrow-right-from-bracket" />
            </button>
          </> : <Link className="my-circ-site-link" to="/">{en ? 'CIRC website' : 'Site CIRC'} <AppIcon name="arrow-up-right-from-square" /></Link>}
        </div>
      </header>

      {user && <aside className="my-circ-sidebar">
        <p className="my-circ-label">{en ? 'Your space' : 'O seu espaço'}</p>
        <nav aria-label={en ? 'Main navigation' : 'Navegação principal'}>{links}</nav>
        {managementLinks.length > 0 && <div className="my-circ-sidebar__management">
          <p className="my-circ-label">{en ? 'Management' : 'Gestão'}</p>
          <nav aria-label={en ? 'Management modules' : 'Módulos de gestão'}>{managementLinks}</nav>
        </div>}
        <div className="my-circ-sidebar__support">
          <NavLink to="/conta/notificacoes"><AppIcon name="bell" />{en ? 'Notifications' : 'Notificações'}</NavLink>
          <NavLink to="/conta/seguranca"><AppIcon name="shield-halved" />{en ? 'Security' : 'Segurança'}</NavLink>
          <Link to="/contactos"><AppIcon name="circle-question" />{en ? 'Help & contacts' : 'Ajuda e contactos'}</Link>
          <Link to="/"><AppIcon name="arrow-up-right-from-square" />{en ? 'CIRC website' : 'Site CIRC'}</Link>
        </div>
        <div className="my-circ-sidebar__edition"><strong>2027<span>↗</span></strong><p>Imaging Scientific Talks</p><span>Coimbra · {en ? '8–10 April' : '8–10 de abril'}</span></div>
      </aside>}

      <div key={user?.uid || 'guest'} className="my-circ-content" id="my-circ-content" tabIndex="-1">
        {!online && <div className="my-circ-notice" role="status"><AppIcon name="wifi" /><span>{en ? 'You are offline. Keep this page open and reconnect before saving or submitting.' : 'Está sem ligação. Mantenha esta página aberta e volte a ligar-se antes de guardar ou submeter.'}</span></div>}
        {error && <div className="my-circ-notice" role="alert">{error}</div>}
        {user && <div className="my-circ-mobile-menu" onKeyDown={event => {
          if (event.key === 'Escape') { setMobileMenuOpen(false); mobileMenuButton.current?.focus(); }
        }}>
          <button ref={mobileMenuButton} type="button" aria-expanded={mobileMenuOpen} aria-controls="my-circ-mobile-options" onClick={() => setMobileMenuOpen(open => !open)}>
            <AppIcon name="bars" /> {en ? 'More options' : 'Mais opções'}
          </button>
          {mobileMenuOpen && <nav id="my-circ-mobile-options" aria-label={en ? 'Additional account options' : 'Mais opções da conta'} onClick={event => { if (event.target.closest('a')) setMobileMenuOpen(false); }}>
            {managementLinks}
            <Link to="/conta/notificacoes"><AppIcon name="bell" />{en ? 'Notifications' : 'Notificações'}</Link>
            <Link to="/conta/seguranca"><AppIcon name="shield-halved" />{en ? 'Security' : 'Segurança'}</Link>
            <Link to="/contactos"><AppIcon name="circle-question" />{en ? 'Help & contacts' : 'Ajuda e contactos'}</Link>
            <Link to="/"><AppIcon name="arrow-up-right-from-square" />{en ? 'CIRC website' : 'Site CIRC'}</Link>
          </nav>}
        </div>}
        {children}
        <footer className="my-circ-footer"><span>My CIRC {installed ? '· App' : ''}</span><Link to="/privacidade">{en ? 'Privacy' : 'Privacidade'}</Link><Link to="/contactos">{en ? 'Need help?' : 'Precisa de ajuda?'}</Link></footer>
      </div>
      {user && <nav className="my-circ-bottomnav" aria-label={en ? 'Mobile navigation' : 'Navegação no telemóvel'}>{links}</nav>}
    </div>
  );
}
