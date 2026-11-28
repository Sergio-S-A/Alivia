import AliviaLogo from "../AliviaLogo";
import {
  ArrowDown,
  ArrowUpRight,
  Boxes,
  MapPin,
  Pause,
  Play,
  RotateCcw,
} from "lucide-react";

type RouteSceneProps = {
  replay: number;
  paused: boolean;
  reduced: boolean;
  onReplay: () => void;
  onToggle: () => void;
};

const upperRoute =
  "M -70 280 C 120 280 100 70 350 70 C 565 70 540 242 720 242 C 900 242 915 70 1140 70 C 1370 70 1320 280 1510 280";
const lowerRoute =
  "M 1510 140 C 1320 140 1345 365 1110 365 C 885 365 910 205 720 205 C 540 205 585 365 360 365 C 125 365 130 140 -70 140";
const deliveryRoute =
  "M 720 225 C 715 375 515 270 515 410 C 515 540 1060 455 1510 455";

export function RouteScene({
  replay,
  paused,
  reduced,
  onReplay,
  onToggle,
}: RouteSceneProps) {
  return (
    <div className="route-experience" data-paused={paused || reduced}>
      <div className="route-scene" key={replay}>
        <svg
          className="route-art"
          viewBox="0 0 1440 450"
          fill="none"
          aria-hidden="true"
        >
          <defs>
            <linearGradient
              id="upper-ribbon"
              x1="30"
              y1="140"
              x2="1430"
              y2="240"
              gradientUnits="userSpaceOnUse"
            >
              <stop stopColor="#BFEAF0" />
              <stop offset=".3" stopColor="#29A9C1" />
              <stop offset=".5" stopColor="#29A9C1" />
              <stop offset=".75" stopColor="#29A9C1" />
              <stop offset="1" stopColor="#BFEAF0" />
            </linearGradient>
            <linearGradient
              id="lower-ribbon"
              x1="0"
              y1="140"
              x2="1400"
              y2="360"
              gradientUnits="userSpaceOnUse"
            >
              <stop stopColor="#29A9C1" />
              <stop offset=".35" stopColor="#087F9C" />
              <stop offset=".6" stopColor="#29A9C1" />
              <stop offset="1" stopColor="#BFEAF0" />
            </linearGradient>
            <linearGradient
              id="delivery-ribbon"
              x1="710"
              y1="210"
              x2="710"
              y2="470"
              gradientUnits="userSpaceOnUse"
            >
              <stop stopColor="#29A9C1" />
              <stop offset="1" stopColor="#BFEAF0" stopOpacity=".1" />
            </linearGradient>
          </defs>
          <g className="route-guides" stroke="#CBDDE2" strokeWidth="1">
            <path d="M -80 325 C 155 325 100 25 350 25 C 630 25 540 287 720 287 C 920 287 900 25 1140 25 C 1415 25 1290 325 1510 325" />
            <path d="M -80 90 C 170 90 80 410 360 410 C 640 410 545 155 720 155 C 920 155 880 410 1110 410 C 1370 410 1290 90 1510 90" />
            <path
              d="M -60 305 C 130 305 100 46 350 46 C 590 46 540 266 720 266 C 910 266 905 46 1140 46 C 1395 46 1310 305 1510 305"
              strokeDasharray="3 9"
            />
          </g>
          <path
            className="ribbon ribbon-delivery"
            d={deliveryRoute}
            stroke="url(#delivery-ribbon)"
            strokeWidth="24"
            pathLength="1"
          />
          <path
            className="ribbon ribbon-lower"
            d={lowerRoute}
            stroke="url(#lower-ribbon)"
            strokeWidth="34"
            pathLength="1"
          />
          <path
            className="ribbon ribbon-upper"
            d={upperRoute}
            stroke="url(#upper-ribbon)"
            strokeWidth="48"
            pathLength="1"
          />
          <path
            className="ribbon ribbon-edge"
            d={upperRoute}
            stroke="#FFFFFF"
            strokeOpacity=".45"
            strokeWidth="1.5"
            pathLength="1"
          />
          <path
            className="route-centerline"
            d={lowerRoute}
            stroke="#BFEAF0"
            strokeOpacity=".6"
            strokeWidth="1"
            strokeDasharray="3 8"
          />
          {!reduced && (
            <g className="route-signals" strokeLinecap="round">
              <path
                d={upperRoute}
                pathLength="1"
                stroke="#FFFFFF"
                strokeWidth="8"
                className="route-signal"
              />
              <path
                d={lowerRoute}
                pathLength="1"
                stroke="#BFEAF0"
                strokeWidth="7"
                className="route-signal route-signal-second"
              />
            </g>
          )}
          <g className="route-station" transform="translate(350 70)">
            <circle r="11" fill="#F4FAFB" />
            <circle r="4" fill="#087F9C" />
          </g>
          <g
            className="route-station route-station-second"
            transform="translate(1110 365)"
          >
            <circle r="11" fill="#F4FAFB" />
            <circle r="4" fill="#087F9C" />
          </g>
        </svg>
        <div className="scene-label scene-community">
          <span className="scene-label-icon">
            <MapPin size={16} />
          </span>
          <span>
            Una comunidad
            <br />
            <strong>expresa su necesidad</strong>
          </span>
        </div>
        <div className="scene-label scene-resources">
          <span className="scene-label-icon">
            <Boxes size={17} />
          </span>
          <span>
            Una ONG
            <br />
            <strong>tiene cómo ayudar</strong>
          </span>
        </div>
        <div className="route-hub">
          <span className="hub-orbit" />
          <span className="hub-orbit hub-orbit-outer" />
          <span className="hub-core">
            <AliviaLogo markOnly />
          </span>
          <span className="hub-caption">
            Alivía las conecta <ArrowUpRight size={13} />
          </span>
        </div>
      </div>
      <div className="hero-footnote page-container">
        <span className="location-note">
          <span />
          Nacida en Piura. Pensada para conectar.
        </span>
        <a href="#como-funciona" className="scroll-note">
          Descubre el recorrido <ArrowDown size={15} />
        </a>
        <div className="motion-controls">
          {!reduced && (
            <button
              type="button"
              onClick={onToggle}
              aria-label={
                paused ? "Activar movimiento" : "Desactivar movimiento"
              }
              title={paused ? "Activar movimiento" : "Desactivar movimiento"}
            >
              {paused ? <Play size={15} /> : <Pause size={15} />}
            </button>
          )}
          <button
            type="button"
            onClick={onReplay}
            disabled={reduced}
            aria-label="Repetir animación de entrada"
            title={
              reduced
                ? "Se respeta tu preferencia de movimiento reducido"
                : "Repetir animación de entrada"
            }
          >
            <RotateCcw size={14} />
            <span>Repetir</span>
          </button>
        </div>
      </div>
    </div>
  );
}
