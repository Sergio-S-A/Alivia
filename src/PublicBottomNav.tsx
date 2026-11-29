import { ClipboardList, Home, Search } from 'lucide-react';
import { Link } from './ui';
import './public-bottom-nav.css';

export default function PublicBottomNav({ active }: { active: 'home' | 'track' | 'transactions' }) {
  return <nav className="pub-bottom-nav" aria-label="Accesos rápidos públicos">
    <Link to="/" className={`pub-bottom-item${active === 'home' ? ' is-active' : ''}`} aria-current={active === 'home' ? 'page' : undefined}>
      <Home size={20} aria-hidden="true"/>
      <span>Inicio</span>
    </Link>
    <Link to="/rastrear" className={`pub-bottom-item${active === 'track' ? ' is-active' : ''}`} aria-current={active === 'track' ? 'page' : undefined}>
      <Search size={20} aria-hidden="true"/>
      <span>Rastrear</span>
    </Link>
    <Link to="/transacciones" className={`pub-bottom-item${active === 'transactions' ? ' is-active' : ''}`} aria-current={active === 'transactions' ? 'page' : undefined}>
      <ClipboardList size={20} aria-hidden="true"/>
      <span>Transacciones</span>
    </Link>
  </nav>;
}
