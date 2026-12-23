import { useEffect, useRef, useState } from 'react';
import { ShieldCheck, X } from 'lucide-react';

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export default function PrivacyNotice({
  compact = false,
  closeLabel = 'Volver al inicio de sesión',
}: {
  compact?: boolean;
  closeLabel?: string;
} = {}) {
  const operator = import.meta.env.VITE_PRIVACY_OPERATOR?.trim();
  const contact = import.meta.env.VITE_PRIVACY_CONTACT?.trim();
  const retention = import.meta.env.VITE_PRIVACY_RETENTION?.trim();
  const processing = import.meta.env.VITE_PRIVACY_PROCESSING?.trim();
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
              Al centrar el mapa, la posición permanece en memoria hasta que cierres sesión o
              recargues la aplicación. Si eliges «Usar mi ubicación» para indicar dónde entregar la
              ayuda, las coordenadas pasan al formulario. Pueden quedar en el borrador del
              dispositivo y se consultan para identificar el distrito. Al enviar el formulario se
              guardan como punto de entrega. Puedes marcar otro punto en el mapa y revocar el
              permiso en el navegador.
            </p>
          </section>
          <section>
            <h3>Ubicaciones registradas y cartografía</h3>
            <p>
              Tu ubicación actual solo se convierte en destino si la eliges en el formulario.
              Comprueba el punto y la referencia antes de enviar.
            </p>
            <p>
              El navegador puede utilizar su proveedor de localización. El proveedor cartográfico
              configurado —OpenStreetMap por defecto— recibe tu dirección IP y las imágenes de los
              sectores del mapa que consultas, también al centrar el mapa en tu ubicación. Los mapas
              pueden incluir capas de referencia del área visible.
            </p>
          </section>
          <section>
            <h3>Información pública</h3>
            <p>
              Cualquier persona puede consultar y descargar el registro de movimientos. Incluye el
              nombre de la comunidad, distrito, provincia, departamento, productos, cantidades,
              códigos y fechas. Los nombres de ONG y brigadas, los puntos exactos, las evidencias y
              los motivos detallados de las observaciones se reservan a usuarios autorizados.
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
            {operator && (
              <p>
                <strong>Responsable y domicilio</strong>
                <br />
                {operator}
              </p>
            )}
            {processing && (
              <p>
                <strong>Banco de datos, destinatarios y transferencias</strong>
                <br />
                {processing}
              </p>
            )}
            {retention && (
              <p>
                <strong>Plazo de conservación</strong>
                <br />
                {retention}
              </p>
            )}
            {contact && (
              <p>
                Para pedir acceso, corrección, eliminación u oposición al uso de tus datos, o
                comunicar un error, contacta a{' '}
                {EMAIL_PATTERN.test(contact) ? (
                  <a className="privacy-mailto" href={`mailto:${contact}`}>
                    {contact}
                  </a>
                ) : (
                  contact
                )}
                .
              </p>
            )}
            {(!operator || !contact || !retention || !processing) && (
              <p>
                El aviso de esta instalación está pendiente de completar. Evita ingresar datos
                personales reales hasta que esté disponible la información del responsable, el
                tratamiento y el canal de consultas.
              </p>
            )}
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
