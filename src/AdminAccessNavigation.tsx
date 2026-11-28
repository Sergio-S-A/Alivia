import { Link } from './ui';
export default function AdminAccessNavigation({ active }: { active: 'usuarios' | 'comunidades' | 'ong' | 'brigadas' }) {
  return <nav className="tabs contribution-nav" aria-label="Gestión de accesos">{[['usuarios', 'Usuarios'], ['comunidades', 'Comunidades'], ['ong', 'ONG'], ['brigadas', 'Brigadas']].map(([key, label]) => <Link key={key} to={`/admin/${key}`} className={active === key ? 'active' : ''} aria-label={label}>{label}</Link>)}</nav>;
}
