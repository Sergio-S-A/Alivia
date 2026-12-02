import { Component, type ReactNode } from 'react';

export class PageLoadError extends Error {
  constructor() {
    super(
      'No se pudo cargar esta pantalla. Puede haber una nueva versión disponible. Recarga para continuar; los borradores locales siguen guardados.',
    );
  }
}

export function PageRecovery() {
  return (
    <section className="panel page-recovery" role="alert">
      <h2>No pudimos cargar esta pantalla</h2>
      <p>
        Puede haber una nueva versión disponible o un problema de conexión. Recarga para continuar;
        los borradores locales siguen guardados.
      </p>
      <button className="btn primary" onClick={() => window.location.reload()}>
        Recargar aplicación
      </button>
    </section>
  );
}

export class PageBoundary extends Component<
  { children: ReactNode; path: string },
  { failed: boolean }
> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  componentDidUpdate(previous: Readonly<{ children: ReactNode; path: string }>) {
    if (previous.path !== this.props.path && this.state.failed) this.setState({ failed: false });
  }
  render() {
    return this.state.failed ? <PageRecovery /> : this.props.children;
  }
}
