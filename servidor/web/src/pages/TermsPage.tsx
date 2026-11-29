import { useEffect } from 'react';
import { Link } from 'react-router-dom';

const sections = [
  ['servicio', 'El servicio'],
  ['cuenta', 'Cuenta y acceso'],
  ['uso', 'Uso aceptable'],
  ['contenido', 'Música y otros contenidos'],
  ['claves', 'Claves API e integraciones'],
  ['propiedad', 'Propiedad intelectual'],
  ['disponibilidad', 'Disponibilidad y cambios'],
  ['responsabilidad', 'Responsabilidad'],
  ['vigencia', 'Vigencia y modificaciones'],
];

export default function TermsPage() {
  useEffect(() => {
    const previousTitle = document.title;
    document.title = 'Términos y condiciones | YFitops';
    return () => {
      document.title = previousTitle;
    };
  }, []);

  return (
    <article className="legal-page legal-terms">
      <header className="legal-hero">
        <h1>Términos y condiciones</h1>
        <p className="legal-lead">
          Estas condiciones explican las reglas de acceso y uso de YFitops,
          incluidos el panel web y las funciones relacionadas. Si no estás de
          acuerdo, no utilices el servicio.
        </p>
        <div className="legal-meta">
          <span><strong>Última actualización</strong> 2 de noviembre de 2026</span>
          <span>El acceso a esta instancia requiere autorización</span>
        </div>
      </header>

      <div className="legal-summary" aria-label="Resumen de las condiciones">
        <div>
          <span className="legal-summary-label">Lo esencial</span>
          <p>
            Usa tu cuenta únicamente para acceder de forma autorizada, cuida
            tus credenciales y reproduce o incorpora solo contenido que tengas
            derecho a utilizar. El administrador puede limitar el acceso para
            proteger el servicio.
          </p>
        </div>
        <Link to="/privacy" className="legal-summary-link">
          Consultar privacidad
        </Link>
      </div>

      <div className="legal-layout">
        <aside className="legal-toc">
          <nav aria-label="Contenido de los términos y condiciones">
            <strong>En esta página</strong>
            {sections.map(([id, title]) => (
              <a key={id} href={`#${id}`}>
                {title}
              </a>
            ))}
          </nav>
        </aside>

        <div className="legal-content">
          <section id="servicio" className="legal-section">
            <h2>El servicio</h2>
            <p>
              YFitops es una plataforma privada para organizar y reproducir
              bibliotecas musicales, gestionar playlists y consultar actividad.
              Puede utilizarse desde la web y desde las aplicaciones compatibles
              que habilite quien administra la instancia.
            </p>
            <p>
              El acceso no es público: solo pueden iniciar sesión las personas
              a las que el administrador haya creado o autorizado una cuenta.
              No se ofrece registro abierto salvo que el operador indique lo
              contrario.
            </p>
          </section>

          <section id="cuenta" className="legal-section">
            <h2>Cuenta y acceso</h2>
            <ul>
              <li>Mantén tu contraseña y cualquier token de acceso en secreto.</li>
              <li>No prestes ni compartas tu cuenta o contraseña con personas desconocidas o no autorizadas.</li>
              <li>Utiliza datos correctos y avisa al administrador si pierdes el acceso o sospechas un uso no autorizado; el administrador puede restablecer tu contraseña.</li>
              <li>Eres responsable de la actividad realizada desde tu cuenta, salvo que la ley aplicable disponga otra cosa.</li>
            </ul>
            <p>
              El administrador puede suspender o retirar una cuenta por motivos
              de seguridad, incumplimiento de estas condiciones o fin de la
              autorización, procurando informar al usuario cuando sea posible.
            </p>
            <p>
              Solo quien administra la instalación puede dar de baja una cuenta.
              Para solicitarlo, consulta el contacto configurado en la{' '}
              <Link to="/privacy">política de privacidad</Link>.
            </p>
          </section>

          <section id="uso" className="legal-section">
            <h2>Uso aceptable</h2>
            <p>Al utilizar YFitops, te comprometes a no:</p>
            <ul>
              <li>Acceder a cuentas, datos, claves o sistemas sin autorización.</li>
              <li>Interferir con el funcionamiento del servicio, eludir límites de uso o intentar vulnerar sus medidas de seguridad.</li>
              <li>Distribuir malware, automatizar solicitudes abusivas o utilizar el servicio para actividades ilícitas.</li>
              <li>Usar la biblioteca o sus herramientas para infringir derechos de terceros.</li>
            </ul>
          </section>

          <section id="contenido" className="legal-section">
            <h2>Música y otros contenidos</h2>
            <p>
              El catálogo puede incluir música, imágenes, metadatos y otros
              materiales cargados o gestionados por el operador. Los derechos
              sobre esos materiales pertenecen a sus titulares; usar YFitops no
              te transfiere derechos de propiedad intelectual ni una licencia
              distinta de la estrictamente necesaria para utilizar la instancia
              de forma autorizada.
            </p>
            <p>
              No descargues, copies, publiques ni redistribuyas materiales del
              catálogo musical o de terceros fuera del servicio salvo que
              tengas autorización de sus titulares y la ley lo permita. Si
              aportas o cargas contenido, debes contar con los derechos y
              permisos necesarios. El administrador puede retirarlo si recibe
              una reclamación razonable o detecta un incumplimiento.
            </p>
          </section>

          <section id="claves" className="legal-section">
            <h2>Claves API e integraciones</h2>
            <p>
              Las claves de API o de bots permiten que una integración acceda a
              funciones del servidor. Trátalas como contraseñas: no las publiques,
              incluyas en repositorios públicos ni compartas con terceros no
              autorizados. Quien administra la instancia puede limitar, revocar
              o sustituir claves si existe un riesgo o cambia la autorización.
            </p>
          </section>

          <section id="propiedad" className="legal-section">
            <h2>Propiedad intelectual</h2>
            <p>
              El código de YFitops se distribuye con la licencia incluida en
              el proyecto. Esa licencia establece los permisos y condiciones
              para usar, modificar y compartir el software; estos términos no
              la sustituyen ni reducen los derechos que concede. El nombre,
              los logotipos y las marcas se rigen por las condiciones de uso
              indicadas en esa licencia. Los componentes de terceros mantienen
              sus propias licencias.
            </p>
          </section>

          <section id="disponibilidad" className="legal-section">
            <h2>Disponibilidad y cambios del servicio</h2>
            <p>
              El operador puede realizar mantenimiento, actualizar funciones,
              cambiar aplicaciones compatibles o interrumpir temporalmente el
              acceso para proteger o mantener la instancia. No se garantiza
              disponibilidad continua ni que todas las funciones estén siempre
              disponibles en todos los dispositivos.
            </p>
            <p>
              Cuando sea razonablemente posible, los cambios o interrupciones
              relevantes se comunicarán mediante los avisos del servicio o un
              canal habitual de contacto.
            </p>
          </section>

          <section id="responsabilidad" className="legal-section">
            <h2>Responsabilidad</h2>
            <p>
              El servicio se proporciona según su disponibilidad y configuración
              concreta. En la medida permitida por la ley, el operador no
              garantiza que esté libre de errores o interrupciones y no responde
              por usos no autorizados de una cuenta, contenidos aportados por
              terceros o fallos de servicios externos que no controla.
            </p>
            <p>
              Nada en estas condiciones excluye derechos irrenunciables ni
              limita responsabilidades que no puedan excluirse legalmente. Usa
              el servicio de forma responsable y conserva copias de cualquier
              contenido propio importante.
            </p>
          </section>

          <section id="vigencia" className="legal-section">
            <h2>Vigencia y modificaciones</h2>
            <p>
              Estas condiciones se aplican mientras uses la instancia. El
              operador puede modificarlas para reflejar cambios del servicio o
              de la normativa; la versión vigente y su fecha estarán disponibles
              en esta página. Si un cambio requiere una nueva aceptación, se te
              solicitará antes de continuar cuando corresponda.
            </p>
            <p>
              Se aplica la legislación que corresponda al operador y al usuario,
              sin perjuicio de las normas imperativas y de protección al
              consumidor que resulten aplicables. Para consultas, contacta con
              quien administra la instancia mediante el canal indicado en el
              sitio.
            </p>
          </section>

          <div className="legal-endnote">
            <span aria-hidden="true">✓</span>
            <p>
              El uso del servicio también implica consultar la
              <Link to="/privacy"> política de privacidad</Link>, donde se
              explica cómo se tratan los datos de cuenta y reproducción.
            </p>
          </div>
        </div>
      </div>
    </article>
  );
}
