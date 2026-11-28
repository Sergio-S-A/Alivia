import { useRef, useState } from "react";
import type { KeyboardEvent } from "react";
import {
  ArrowRight,
  Boxes,
  CircleCheck,
  HandHeart,
  MapPin,
  Truck,
} from "lucide-react";
import type { LucideIcon } from "lucide-react";

type JourneyStep = {
  label: string;
  actor: string;
  title: string;
  description: string;
  principle: string;
  state: string;
  detail: string;
  icon: LucideIcon;
};

const steps: JourneyStep[] = [
  {
    label: "Necesidad",
    actor: "LA COMUNIDAD",
    title: "Todo empieza\npor escuchar.",
    description:
      "La comunidad registra su situación y los productos que necesita. Una necesidad clara es el punto de partida para coordinar la ayuda.",
    principle: "Las personas, en el centro.",
    state: "Necesidad registrada",
    detail: "Situación · Productos · Cantidades",
    icon: MapPin,
  },
  {
    label: "Conexión",
    actor: "EL MATCHING",
    title: "Encontrar dónde\nse puede ayudar.",
    description:
      "Alivía cruza las necesidades con los recursos disponibles de las ONG y genera propuestas compatibles, sin reservar todavía el inventario.",
    principle: "La tecnología conecta posibilidades.",
    state: "Recursos compatibles",
    detail: "Necesidades + Disponibilidad",
    icon: Boxes,
  },
  {
    label: "Decisión",
    actor: "LA ONG",
    title: "Cada aporte,\nuna decisión.",
    description:
      "La ONG evalúa la propuesta, decide cuánto aportar y reserva los productos al aprobar. Después autoriza su salida.",
    principle: "El sistema propone. La ONG decide.",
    state: "Aporte aprobado",
    detail: "Evaluación · Reserva · Autorización",
    icon: HandHeart,
  },
  {
    label: "Traslado",
    actor: "LA BRIGADA",
    title: "La conexión\nse pone en marcha.",
    description:
      "La brigada confirma el retiro completo y registra el traslado y la llegada. Cada etapa conserva su responsable y su estado.",
    principle: "Coordinar también es dar claridad.",
    state: "Ayuda en traslado",
    detail: "Retiro · Traslado · Llegada",
    icon: Truck,
  },
  {
    label: "Recepción",
    actor: "LA COMUNIDAD",
    title: "El camino termina\ncon una confirmación.",
    description:
      "La comunidad verifica las cantidades y confirma la recepción, registrando las diferencias cuando existan. La llegada se convierte en una entrega verificada.",
    principle: "La comunidad tiene la última palabra.",
    state: "Recepción confirmada",
    detail: "Verificación · Constancia · Trazabilidad",
    icon: CircleCheck,
  },
];

export function Journey() {
  const [active, setActive] = useState(0);
  const tabs = useRef<(HTMLButtonElement | null)[]>([]);
  const step = steps[active];
  const Icon = step.icon;

  function onKeyDown(event: KeyboardEvent<HTMLButtonElement>, index: number) {
    const next =
      event.key === "ArrowRight"
        ? (index + 1) % steps.length
        : event.key === "ArrowLeft"
          ? (index + steps.length - 1) % steps.length
          : event.key === "Home"
            ? 0
            : event.key === "End"
              ? steps.length - 1
              : null;
    if (next === null) return;
    event.preventDefault();
    setActive(next);
    tabs.current[next]?.focus();
  }

  return (
    <section
      id="como-funciona"
      className="journey-section section-space"
      aria-labelledby="journey-heading"
    >
      <div className="page-container">
        <div className="section-heading" data-reveal>
          <div>
            <p className="section-kicker">CADA CONEXIÓN ACERCA LA AYUDA</p>
            <h2 id="journey-heading">Cómo funciona</h2>
          </div>
          <p className="section-intro">
            La solidaridad tiene un recorrido. <br />
            Alivía ayuda a coordinar cada paso, <br />
            desde la primera solicitud hasta la recepción.
          </p>
        </div>
        <div
          className="journey-tabs"
          role="tablist"
          aria-label="Etapas de la ayuda"
        >
          {steps.map((item, index) => (
            <button
              key={item.label}
              type="button"
              ref={(node) => {
                tabs.current[index] = node;
              }}
              role="tab"
              id={`step-tab-${index}`}
              aria-selected={active === index}
              aria-controls="journey-panel"
              tabIndex={active === index ? 0 : -1}
              onClick={() => setActive(index)}
              onKeyDown={(event) => onKeyDown(event, index)}
            >
              <span>{item.label}</span>
              <ArrowRight size={17} aria-hidden="true" />
            </button>
          ))}
        </div>
        <div
          className="journey-panel"
          role="tabpanel"
          id="journey-panel"
          aria-labelledby={`step-tab-${active}`}
          tabIndex={0}
        >
          <div className="journey-copy">
            <div className="journey-text" key={`copy-${active}`}>
              <p className="journey-actor">{step.actor}</p>
              <h3>
                {step.title.split("\n").map((line, index) => (
                  <span key={line}>
                    {index > 0 && <br />}
                    {line}
                  </span>
                ))}
              </h3>
              <p className="journey-description">{step.description}</p>
              <p className="journey-principle">
                <span />
                {step.principle}
              </p>
            </div>
            <button
              className="next-step"
              type="button"
              onClick={() => {
                const next = (active + 1) % steps.length;
                setActive(next);
              }}
            >
              {active === steps.length - 1
                ? "Volver al comienzo"
                : "Siguiente etapa"}
              <ArrowRight size={17} />
            </button>
          </div>
          <p className="sr-only" role="status">
            Etapa {active + 1} de 5: {step.state}.
          </p>
          <div className="journey-visual" aria-hidden="true">
            <div className="visual-topline">
              <span>EL RECORRIDO DE LA AYUDA</span>
              <span>ALIVÍA</span>
            </div>
            <div className="step-network">
              <svg
                viewBox="0 0 560 270"
                fill="none"
                className="step-network-lines"
              >
                <path
                  d="M 55 160 C 140 160 125 85 170 85 C 225 85 220 160 280 160 C 340 160 335 85 390 85 C 435 85 420 160 505 160"
                  stroke="#BFEAF0"
                  strokeOpacity=".25"
                  strokeWidth="2"
                />
                <path
                  d="M 55 160 C 140 160 125 85 170 85 C 225 85 220 160 280 160 C 340 160 335 85 390 85 C 435 85 420 160 505 160"
                  stroke="#BFEAF0"
                  strokeWidth="2"
                  pathLength="1"
                  strokeDasharray="1"
                  strokeDashoffset={1 - active / 4}
                  className="network-progress"
                />
              </svg>
              {steps.map((item, index) => {
                const NodeIcon = item.icon;
                return (
                  <span
                    key={item.label}
                    className={`network-node network-node-${index} ${index === active ? "is-active" : ""} ${index < active ? "is-complete" : ""}`}
                  >
                    <span className="network-node-circle">
                      <NodeIcon size={index === active ? 24 : 18} />
                    </span>
                    <span className="network-node-label">{item.label}</span>
                  </span>
                );
              })}
            </div>
            <div className="journey-state" key={`state-${active}`}>
              <span className="state-symbol">
                <Icon size={23} />
              </span>
              <div>
                <strong>{step.state}</strong>
                <span>{step.detail}</span>
              </div>
              <span className="state-dot" />
            </div>
            <div className="visual-bottomline">
              <span>Una necesidad. Un camino compartido.</span>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
