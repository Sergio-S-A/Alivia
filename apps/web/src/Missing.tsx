import { Header, Empty, Link } from './ui';
export default function Missing() {
  const prefix = window.location.pathname.match(
    /^\/(comuna|ong|brigada|defensa-civil)(?:\/|$)/,
  )?.[1];
  return (
    <>
      <Header
        title="No encontramos esta página"
        description="La ruta no existe o el registro no está disponible para tu cuenta."
      />
      <Empty title="Revisa la dirección">
        <Link to={prefix ? `/${prefix}/dashboard` : '/login'} className="btn primary">
          Volver a mi inicio
        </Link>
      </Empty>
    </>
  );
}
