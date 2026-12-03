import { useEffect, useRef, useState } from 'react';
import { ShieldCheck, X } from 'lucide-react';

export default function PrivacyNotice({
  compact = false,
  closeLabel = 'Volver al inicio de sesión',
}: {
  compact?: boolean;
  closeLabel?: string;
} = {}) {
  const [open, setOpen] = useState(false);
  const dialog = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    const el = dialog.current;
    if (!el) return;
    if (open) el.showModal?.();
    else if (el.open) el.close?.();
  }, [open]);

  return (
    <>
      {compact ? (
        <button type="button" className="privacy-link" onClick={() => setOpen(true)}>
          Aviso de privacidad
        </button>
      ) : (
        <div className="login-privacy">
          <ShieldCheck size={19} aria-hidden="true" />
          <div>
            <p>
              Usamos tu cuenta y los datos operativos para coordinar la ayuda. Puedes solicitar tu
              ubicación desde el mapa; el permiso es opcional.
            </p>
            <button type="button" className="privacy-link" onClick={() => setOpen(true)}>
              Ver aviso de privacidad
            </button>
          </div>
        </div>
      )}
      <dialog
        ref={dialog}
        className="confirm-dialog privacy-dialog"
        aria-labelledby="privacy-title"
        onCancel={() => setOpen(false)}
        onClose={() => setOpen(false)}
      >
        <div className="privacy-heading">
          <h2 id="privacy-title">Aviso de privacidad</h2>
          <button
            type="button"
            className="icon-btn"
            aria-label="Cerrar aviso de privacidad"
            onClick={() => setOpen(false)}
            autoFocus
          >
            <X size={19} />
          </button>
        </div>
        <div className="privacy-content">
          <section>
            <h3>Finalidad y datos necesarios</h3>
            <p>
              Alivía utiliza el nombre y usuario de la persona, su rol y organización, las
              ubicaciones registradas y los datos de solicitudes, inventario, traslados y
              recepciones para coordinar y documentar la ayuda humanitaria. El acceso depende de los
              permisos de cada rol.
            </p>
          </section>
          <section>
            <h3>Ubicación actual del dispositivo</h3>
            <p>
              Al pulsar «Mi ubicación» en un mapa se solicita permiso al navegador. Puedes
              rechazarlo y seguir trabajando. Se obtiene una posición puntual con su precisión
              aproximada; no hay seguimiento continuo. Esa posición se reutiliza en los mapas
              durante la sesión, sin volver a pedirla en cada vista. Los controles del mapa permiten
              centrarla, actualizarla o borrarla.
            </p>
            <p>
              La posición permanece únicamente en memoria y desaparece al cerrar sesión o recargar
              la aplicación. No se incorpora a la base de datos, a las bitácoras ni a las
              exportaciones. Puedes revocar el permiso en la configuración del navegador.
            </p>
          </section>
          <section>
            <h3>Ubicaciones registradas y cartografía</h3>
            <p>
              La posición del dispositivo es independiente de las ubicaciones de tu comunidad u
              organización. Las ubicaciones registradas conservan su fuente; si faltan coordenadas,
              se informa sin inventarlas.
            </p>
            <p>
              El navegador puede utilizar su proveedor de localización. El proveedor cartográfico
              configurado —OpenStreetMap por defecto— recibe tu dirección IP y las imágenes de los
              sectores del mapa que consultas, también al centrar el mapa en tu ubicación. Los mapas
              pueden incluir capas de referencia del área visible.
            </p>
          </section>
          <section>
            <h3>Conservación y acceso</h3>
            <p>
              Las cuentas y registros operativos se conservan en la base del servidor y sus
              respaldos. Las contraseñas se almacenan mediante hash y la autenticación utiliza una
              cookie de sesión. La plataforma no incorpora analítica publicitaria.
            </p>
            <p>
              Trabaja con cantidades agregadas. Evita adjuntar DNI, padrones nominales o información
              sensible de personas beneficiarias.
            </p>
          </section>
          <section>
            <h3>Responsable y consultas</h3>
            <p>
              La entidad que administra esta instalación gestiona las cuentas y los registros.
              Contacta a quien te proporcionó el acceso para identificar al responsable y solicitar
              información, corrección o eliminación de tus datos. El canal de contacto y los plazos
              de conservación deben definirse para cada instalación que opere con datos personales
              reales.
            </p>
          </section>
        </div>
        <div className="form-actions">
          <button type="button" className="btn primary" onClick={() => setOpen(false)}>
            {closeLabel}
          </button>
        </div>
      </dialog>
    </>
  );
}
