import React, { useEffect, useRef, useState } from 'react';
import { Link, NavLink, useLocation } from 'react-router-dom';
import { useAuth } from '../../auth/AuthContext';
import { useLanguage } from '../../context/LanguageContext';

import '../css/Navbar.css';
import { mediaVisible } from '../../data/mediaAccess';

const navItems = [
  { to: '/programa', pt: 'Programa', en: 'Programme' },
  { to: '/oradores', pt: 'Oradores', en: 'Speakers' },
  { to: '/participar', pt: 'Participar', en: 'Attend' },
  { to: '/parcerias', pt: 'Parcerias', en: 'Partners' },
  { to: '/coimbra', pt: 'Coimbra', en: 'Coimbra' },
  { to: '/2025', pt: 'CIRC 2025', en: 'CIRC 2025' },
];

function Navbar() {
  const visibleItems = mediaVisible ? [...navItems.slice(0,-1), {to:'/media',pt:'Media',en:'Media'}, navItems[navItems.length-1]] : navItems;
  const [isOpen, setIsOpen] = useState(false);
  const menuButtonRef = useRef(null);
  const headerRef = useRef(null);
  const { pathname } = useLocation();
  useEffect(() => { setIsOpen(false); }, [pathname]);

  useEffect(() => {
    if (!isOpen) return undefined;
    const closeOnEscape = (event) => {
      if (event.key !== 'Escape') return;
      setIsOpen(false);
      menuButtonRef.current?.focus();
    };
    document.addEventListener('keydown', closeOnEscape);
    const closeOutside = event => { if (!headerRef.current?.contains(event.target)) setIsOpen(false); };
    document.addEventListener('pointerdown', closeOutside);
    return () => {
      document.removeEventListener('keydown', closeOnEscape);
      document.removeEventListener('pointerdown', closeOutside);
    };
  }, [isOpen]);
  const { language, setLanguage } = useLanguage();
  const { user, loading } = useAuth();
  const isEnglish = language === 'en';
  const accountIdentity = user?.displayName?.trim()
    ? user.displayName.trim().split(/\s+/)[0]
    : user?.email || '';
  const accountState = loading ? '…' : user ? accountIdentity : 'Login';

  const closeMenu = () => setIsOpen(false);

  return (
    <header className="site-header" ref={headerRef}>
      <Link
        className="brand"
        to="/"
        onClick={closeMenu}
        aria-label={isEnglish ? 'CIRC 2027 — home' : 'CIRC 2027 — início'}
      >
        <img
          src="/logo.png"
          alt="CIRC — Congresso Internacional de Radiologia de Coimbra"
        />
      </Link>

      <nav
        className="desktop-nav"
        aria-label={isEnglish ? 'Main navigation' : 'Navegação principal'}
      >
        {visibleItems.map((item) => (
          <NavLink
            key={item.to}
            to={item.to}
            className={({ isActive }) => (isActive ? 'nav-link is-active' : 'nav-link')}
          >
            {isEnglish ? item.en : item.pt}
          </NavLink>
        ))}
      </nav>

      <div className="header-actions">
        <div
          className="language-switch"
          role="group"
          aria-label={isEnglish ? 'Website language' : 'Idioma do site'}
        >
          <button
            type="button"
            className={language === 'pt' ? 'is-active' : ''}
            onClick={() => setLanguage('pt')}
            aria-pressed={language === 'pt'}
          >
            PT
          </button>
          <span aria-hidden="true">/</span>
          <button
            type="button"
            className={language === 'en' ? 'is-active' : ''}
            onClick={() => setLanguage('en')}
            aria-pressed={language === 'en'}
          >
            EN
          </button>
        </div>

        <Link
          className={user ? 'header-cta is-authenticated' : 'header-cta'}
          to={user ? '/conta' : '/login'}
          aria-label={user
            ? `My CIRC — ${isEnglish ? 'signed in as' : 'sessão iniciada como'} ${accountIdentity}`
            : 'My CIRC — Login'}
        >
          <span>My CIRC</span>
          <small>{accountState}</small>
        </Link>
        <button
          ref={menuButtonRef}
          className={isOpen ? 'menu-toggle is-open' : 'menu-toggle'}
          type="button"
          onClick={() => setIsOpen((current) => !current)}
          aria-expanded={isOpen}
          aria-controls="mobile-navigation"
          aria-label={
            isOpen
              ? isEnglish
                ? 'Close menu'
                : 'Fechar menu'
              : isEnglish
                ? 'Open menu'
                : 'Abrir menu'
          }
        >
          <span />
          <span />
        </button>
      </div>

      <nav
        id="mobile-navigation"
        className={isOpen ? 'mobile-nav is-open' : 'mobile-nav'}
        aria-label={isEnglish ? 'Mobile navigation' : 'Navegação móvel'}
      >
        <p className="mobile-nav__title">
          {isEnglish ? 'CIRC 2027 · 8–10 April' : 'CIRC 2027 · 8–10 de abril'}
        </p>
        <Link to="/" onClick={closeMenu}>{isEnglish ? 'Home' : 'Início'}</Link>
        {visibleItems.map((item) => (
          <NavLink key={item.to} to={item.to} onClick={closeMenu}>
            {isEnglish ? item.en : item.pt}
          </NavLink>
        ))}
        <Link to={user ? '/conta' : '/login'} onClick={closeMenu}>
          {user ? `My CIRC · ${accountIdentity}` : 'My CIRC · Login'}
        </Link>
        <Link to="/contactos" onClick={closeMenu}>{isEnglish ? 'Contact' : 'Contactos'}</Link>
      </nav>
    </header>
  );
}

export default Navbar;
