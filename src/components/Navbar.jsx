import { useState } from 'react';
import { Link } from 'react-router-dom';
import { navLinks } from '../data/navigation';
import { useTheme } from '../hooks/useTheme';
import pdeuSportsLogo from '../assets/pdeu-sports-logo.webp';
import './Navbar.css';

function Navbar() {
  const [menuOpen, setMenuOpen] = useState(false);
  const { theme, toggle } = useTheme();

  const toggleMenu = () => setMenuOpen(prev => !prev);
  const closeMenu = () => setMenuOpen(false);

  return (
    <>
      <nav className="navbar">
        <Link to="/" className="navbar__brand">
          <img
            className="navbar__logo"
            src={pdeuSportsLogo}
            alt=""
            width="420"
            height="541"
          />
          <div className="navbar__title">
            <span className="navbar__name">
              Energy Cup <span className="navbar__accent">'27</span>
            </span>
            <span className="navbar__sub">SPORTS PDEU · GANDHINAGAR</span>
          </div>
        </Link>

        <div className="navbar__links">
          {navLinks.map(link => (
            link.to
              ? <Link key={link.label} to={link.to}>{link.label}</Link>
              : <a key={link.href} href={link.href}>{link.label}</a>
          ))}
        </div>

        <div className="navbar__actions">
          <button
            type="button"
            className="navbar__theme"
            onClick={toggle}
            aria-label={theme === 'light' ? 'Switch to dark theme' : 'Switch to light theme'}
            title={theme === 'light' ? 'Switch to dark theme' : 'Switch to light theme'}
          >
            {theme === 'light' ? (
              /* Moon: offers the dark theme */
              <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true">
                <path
                  fill="currentColor"
                  d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z"
                />
              </svg>
            ) : (
              /* Sun: offers the light theme */
              <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true">
                <circle cx="12" cy="12" r="4.2" fill="currentColor" />
                <g stroke="currentColor" strokeWidth="1.8" strokeLinecap="round">
                  <path d="M12 2.6v2.6M12 18.8v2.6M2.6 12h2.6M18.8 12h2.6" />
                  <path d="M5.4 5.4l1.8 1.8M16.8 16.8l1.8 1.8M18.6 5.4l-1.8 1.8M7.2 16.8l-1.8 1.8" />
                </g>
              </svg>
            )}
          </button>
          <Link to="/register" className="navbar__cta">Register</Link>
          <button
            className="navbar__burger"
            onClick={toggleMenu}
            aria-label={menuOpen ? 'Close menu' : 'Open menu'}
          >
            {menuOpen ? '✕' : '☰'}
          </button>
        </div>
      </nav>

      {menuOpen && (
        <div className="mobile-menu">
          {navLinks.map(link => (
            link.to
              ? <Link key={link.label} to={link.to} className="mobile-menu__link" onClick={closeMenu}>{link.label}</Link>
              : <a key={link.href} href={link.href} className="mobile-menu__link" onClick={closeMenu}>{link.label}</a>
          ))}
          <Link to="/register" className="mobile-menu__cta" onClick={closeMenu}>
            Register →
          </Link>
        </div>
      )}
    </>
  );
}

export default Navbar;
