import './styles.css';
import { useEffect, useRef, useState } from "react";
import {
  ArrowDown,
  ArrowRight,
  ArrowUp,
  ArrowUpRight,
  ChevronDown,
  HandHeart,
  MapPin,
  Menu,
  ShieldCheck,
  Truck,
  X,
} from "lucide-react";
import AliviaLogo from "../AliviaLogo";
import { RouteScene } from "./RouteScene";
import { Journey } from "./Journey";
import { useReducedMotion, useSectionReveals } from "./hooks";

const navigation = [
  ["#como-funciona", "Cómo funciona"],
  ["#la-red", "La red"],
  ["#proposito", "Nuestro propósito"],
] as const;

const roles = [
  {
    title: "Comunidades",
    caption: "La voz de cada necesidad",
    icon: MapPin,
    description:
      "Los representantes de comunidad registran las necesidades de su comunidad y verifican la ayuda recibida. Cada solicitud y cada recepción tienen un responsable.",
  },
  {
    title: "ONG",
    caption: "Recursos que encuentran destino",
    icon: HandHeart,
    description:
      "Las ONG mantienen su inventario, evalúan las propuestas de distribución de aportes y deciden sus aportes. La aprobación reserva los recursos; la autorización habilita su salida.",
  },
  {
    title: "Brigadas",
    caption: "El vínculo que moviliza la ayuda",
    icon: Truck,
    description:
      "Las brigadas confirman el retiro de los productos y registran el traslado y la llegada a la comunidad. La recepción la confirma después la comunidad.",
  },
  {
    title: "Defensa Civil",
    caption: "Una visión para comprender la atención",
    icon: ShieldCheck,
    description:
      "Defensa Civil consulta la atención territorial, las ayudas entregadas, las brechas y el informe final de la emergencia con trazabilidad de las operaciones.",
  },
];

export function App() {
  const reduced = useReducedMotion();
  const [menuOpen, setMenuOpen] = useState(false);
  const [paused, setPaused] = useState(false);
  const [replay, setReplay] = useState(0);
  const menuButton = useRef<HTMLButtonElement>(null);
  useSectionReveals(reduced || paused);

  useEffect(() => {
    if (!menuOpen) return;
    const close = (event: globalThis.KeyboardEvent) => {
      if (event.key === "Escape") {
        setMenuOpen(false);
        menuButton.current?.focus();
      }
    };
    document.addEventListener("keydown", close);
    const query = matchMedia("(min-width: 961px)");
    const closeOnDesktop = () => {
      if (query.matches) setMenuOpen(false);
    };
    query.addEventListener("change", closeOnDesktop);
    return () => {
      document.removeEventListener("keydown", close);
      query.removeEventListener("change", closeOnDesktop);
    };
  }, [menuOpen]);

  function repeatEntrance() {
    setPaused(false);
    setReplay((value) => value + 1);
  }

  return (
    <div
      className="alivia-landing"
      data-motion={reduced || paused ? "reduced" : "full"}
    >
      <a href="#contenido" className="landing-skip-link">
        Ir al contenido
      </a>
      <header className="site-header">
        <div className="header-inner page-container">
          <a
            className="alivia-brand"
            href="#inicio"
            aria-label="Alivía, inicio"
          >
            <AliviaLogo />
          </a>
          <nav className="desktop-nav" aria-label="Navegación principal">
            {navigation.map(([href, label]) => (
              <a href={href} key={href}>
                {label}
              </a>
            ))}
          </nav>
          <div className="header-actions">
            <a href="/login" className="header-login">
              Iniciar sesión
              <ArrowUpRight size={17} />
            </a>
            <button
              type="button"
              className="menu-button"
              ref={menuButton}
              aria-label={menuOpen ? "Cerrar menú" : "Abrir menú"}
              aria-expanded={menuOpen}
              aria-controls="mobile-navigation"
              onClick={() => setMenuOpen((open) => !open)}
            >
              {menuOpen ? <X size={23} /> : <Menu size={23} />}
            </button>
          </div>
        </div>
        <nav
          id="mobile-navigation"
          className="mobile-nav"
          aria-label="Navegación móvil"
          hidden={!menuOpen}
        >
          {navigation.map(([href, label]) => (
            <a href={href} key={href} onClick={() => setMenuOpen(false)}>
              {label}
              <ArrowUpRight size={17} />
            </a>
          ))}
        </nav>
      </header>
      <main id="contenido">
        <section id="inicio" className="hero" aria-labelledby="hero-title">
          <div className="hero-content page-container" key={`hero-${replay}`}>
            <p className="hero-eyebrow">
              <span className="eyebrow-line" />
              TECNOLOGÍA QUE CONECTA. AYUDA QUE LLEGA.
              <span className="eyebrow-line" />
            </p>
            <h1 id="hero-title">
              <span className="title-mask">
                <span>La ayuda encuentra</span>
              </span>{" "}
              <span className="title-mask">
                <span className="title-accent">su camino.</span>
              </span>
            </h1>
            <p className="hero-description">
              Conectamos las necesidades de las comunidades
              <br className="desktop-break" /> con los recursos de quienes
              pueden ayudar.
            </p>
            <div className="hero-actions">
              <a href="/login" className="primary-link">
                Iniciar sesión
                <span>
                  <ArrowUpRight size={20} />
                </span>
              </a>
              <a href="#como-funciona" className="hero-secondary">
                Conoce cómo funciona
                <ArrowDown size={17} />
              </a>
            </div>
          </div>
          <RouteScene
            replay={replay}
            paused={paused}
            reduced={reduced}
            onReplay={repeatEntrance}
            onToggle={() => setPaused((value) => !value)}
          />
        </section>
        <Journey />
        <section
          id="la-red"
          className="network-section section-space"
          aria-labelledby="network-heading"
        >
          <div className="page-container network-layout">
            <div className="network-copy" data-reveal>
              <p className="section-kicker">
                DISTINTAS MANOS, UN MISMO DESTINO
              </p>
              <h2 id="network-heading">La red</h2>
              <p>
                La ayuda necesita más que buena voluntad.
                <br className="desktop-break" /> Necesita personas que se
                conecten.
              </p>
              <div className="network-signature" aria-hidden="true">
                <svg viewBox="0 0 300 160" fill="none">
                  <path
                    d="M 10 95 C 45 95 50 20 100 20 C 165 20 115 140 190 140 C 230 140 235 65 290 65"
                    stroke="#BFEAF0"
                    strokeWidth="20"
                  />
                  <path
                    d="M 10 95 C 45 95 50 20 100 20 C 165 20 115 140 190 140 C 230 140 235 65 290 65"
                    stroke="#087F9C"
                    strokeWidth="2"
                  />
                  <circle cx="100" cy="20" r="7" fill="#087F9C" />
                  <circle cx="190" cy="140" r="7" fill="#087F9C" />
                </svg>
                <span>La coordinación es un esfuerzo compartido.</span>
              </div>
            </div>
            <div className="role-list">
              {roles.map((role, index) => {
                const Icon = role.icon;
                return (
                  <details
                    className="role-detail"
                    key={role.title}
                    name="alivia-network"
                    open={index === 0 ? true : undefined}
                  >
                    <summary>
                      <span className="role-icon">
                        <Icon size={22} />
                      </span>
                      <span className="role-heading">
                        <strong>{role.title}</strong>
                        <span>{role.caption}</span>
                      </span>
                      <ChevronDown size={20} className="role-chevron" />
                    </summary>
                    <p>{role.description}</p>
                  </details>
                );
              })}
            </div>
          </div>
        </section>
        <section
          id="proposito"
          className="purpose-section"
          aria-labelledby="purpose-heading"
        >
          <svg
            className="purpose-path"
            viewBox="0 0 1440 580"
            fill="none"
            aria-hidden="true"
            preserveAspectRatio="xMidYMid slice"
          >
            <path
              d="M -200 450 C 300 700 360 -140 690 50 C 990 220 900 620 1600 270"
              stroke="#29A9C1"
              strokeOpacity=".16"
              strokeWidth="70"
            />
            <path
              d="M -200 450 C 300 700 360 -140 690 50 C 990 220 900 620 1600 270"
              stroke="#BFEAF0"
              strokeOpacity=".18"
              strokeWidth="1"
            />
          </svg>
          <div className="purpose-content page-container" data-reveal>
            <p className="section-kicker">DETRÁS DE CADA RUTA, HAY PERSONAS</p>
            <h2 id="purpose-heading">Nuestro propósito</h2>
            <p>
              Cada necesidad merece ser escuchada.
              <br />
              Cada aporte merece encontrar su destino.
            </p>
            <a href="/login" className="purpose-link">
              Iniciar sesión
              <ArrowRight size={20} />
            </a>
            <span className="purpose-note">
              Accede a Alivía con tu cuenta de la plataforma.
            </span>
          </div>
        </section>
      </main>
      <footer className="site-footer page-container">
        <div className="footer-top">
          <a
            href="#inicio"
            className="alivia-brand"
            aria-label="Alivía, volver al inicio"
          >
            <AliviaLogo />
          </a>
          <p>La ayuda encuentra su camino.</p>
          <a href="#inicio" className="back-to-top">
            Volver al inicio
            <ArrowUp size={17} />
          </a>
        </div>
        <div className="footer-bottom">
          <span>© 2026 Alivía · Logística humanitaria</span>
          <span>
            Piura Innova 2026<span className="footer-dot">·</span>
            Piura, Perú
          </span>
        </div>
      </footer>
    </div>
  );
}
