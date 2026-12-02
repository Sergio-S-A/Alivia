import {
  useContext,
  useEffect,
  useId,
  useRef,
  useState,
  type ReactNode,
  type RefObject,
} from 'react';
import { WorkspaceRefreshContext } from './ui';
import { createPortal } from 'react-dom';
import { SlidersHorizontal, X } from 'lucide-react';

export function MapFilterGroup({ title, children }: { title: string; children: ReactNode }) {
  return (
    <fieldset className="map-filter-group">
      <legend>{title}</legend>
      <div>{children}</div>
    </fieldset>
  );
}

export default function MapFilters({
  controls,
  details,
  fullscreen,
  frame,
}: {
  controls?: ReactNode;
  details: ReactNode;
  fullscreen: boolean;
  frame: RefObject<HTMLDivElement | null>;
}) {
  const [open, setOpen] = useState(false);
  const workspace = useContext(WorkspaceRefreshContext);
  const toggle = useRef<HTMLButtonElement>(null),
    panel = useRef<HTMLElement>(null);
  const id = useId();
  useEffect(() => {
    if (!fullscreen) setOpen(false);
  }, [fullscreen]);

  function show() {
    setOpen(true);
    requestAnimationFrame(() =>
      panel.current
        ?.querySelector<HTMLElement>('select, button, summary, a[href]')
        ?.focus({ preventScroll: true }),
    );
  }
  function close() {
    setOpen(false);
    toggle.current?.focus({ preventScroll: true });
  }

  if (!fullscreen || !frame.current)
    return controls ? (
      <div className="map-filters" aria-label="Filtros del mapa">
        {controls}
      </div>
    ) : null;

  return createPortal(
    <div className="map-options">
      <button
        type="button"
        className="map-options-toggle"
        ref={toggle}
        aria-expanded={open}
        aria-controls={id}
        onClick={() => (open ? close() : show())}
      >
        <SlidersHorizontal size={16} />
        Filtros
      </button>
      <section
        id={id}
        className="map-filter-drawer"
        ref={panel}
        aria-label="Filtros del mapa"
        hidden={!open}
      >
        <div className="map-filter-heading">
          <strong>Filtros del mapa</strong>
          <button type="button" aria-label="Cerrar filtros del mapa" onClick={close}>
            <X size={18} />
          </button>
        </div>
        {workspace?.emergencyFilter}
        {controls && <div className="map-filters">{controls}</div>}
        {details}
        <button type="button" className="btn primary map-filter-apply" onClick={close}>
          Ver resultados en el mapa
        </button>
      </section>
    </div>,
    frame.current,
  );
}
