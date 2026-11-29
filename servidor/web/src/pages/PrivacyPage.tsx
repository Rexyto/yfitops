import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';

const sections = [
  ['responsable', 'Responsable y contacto'],
  ['datos', 'Datos que se tratan'],
  ['finalidades', 'Para qué se usan'],
  ['cookies', 'Cookies y sesión'],
  ['destinatarios', 'Acceso y destinatarios'],
  ['conservacion', 'Conservación'],
  ['derechos', 'Tus derechos'],
  ['eliminacion', 'Eliminación de cuenta'],
  ['seguridad', 'Seguridad'],
  ['cambios', 'Cambios en esta política'],
];

export default function PrivacyPage() {
  const [contactEmail, setContactEmail] = useState<string | null>(null);
  const [contactError, setContactError] = useState(false);

  useEffect(() => {
    const previousTitle = document.title;
    document.title = 'Política de privacidad | YFitops';
    return () => {
      document.title = previousTitle;
    };
  }, []);

  useEffect(() => {
    fetch('/web/public-config')
      .then(response => response.ok ? response.json() : Promise.reject(new Error('No se pudo cargar el contacto')))
      .then(data => {
        if (typeof data.contactEmail !== 'string' || !data.contactEmail.trim()) {
          throw new Error('No hay un contacto configurado');
        }
        setContactEmail(data.contactEmail.trim());
      })
      .catch(() => setContactError(true));
  }, []);

  return (
    <article className="legal-page">
      <header className="legal-hero">
        <h1>Política de privacidad</h1>
        <p className="legal-lead">
          Aquí explicamos qué información puede tratar YFitops, para qué se
          utiliza y cómo puedes ejercer tus derechos. La política describe el
          funcionamiento de esta instancia y debe leerse junto con los
          {' '}<Link to="/terms">términos y condiciones</Link>.
        </p>
        <div className="legal-meta">
          <span><strong>Última actualización</strong> 2 de noviembre de 2026</span>
          <span>Aplicable al sitio web y a las funciones de YFitops</span>
        </div>
      </header>

      <div className="legal-summary" aria-label="Resumen de privacidad">
        <div>
          <span className="legal-summary-label">En pocas palabras</span>
          <p>
            YFitops necesita datos de cuenta y de reproducción para ofrecer la
            biblioteca, las playlists y las estadísticas. El panel utiliza una
            cookie técnica para mantener la sesión; no se usan cookies
            publicitarias ni de analítica en el código de la web.
          </p>
        </div>
        <Link to="/terms" className="legal-summary-link">
          Consultar términos
        </Link>
      </div>

      <div className="legal-layout">
        <aside className="legal-toc">
          <nav aria-label="Contenido de la política de privacidad">
            <strong>En esta página</strong>
            {sections.map(([id, title]) => (
              <a key={id} href={`#${id}`}>
                {title}
              </a>
            ))}
          </nav>
        </aside>

        <div className="legal-content">
          <section id="responsable" className="legal-section">
            <h2>Responsable y contacto</h2>
            <p>
              El responsable del tratamiento es la persona o entidad que opera
              y administra la instancia concreta de YFitops: decide para qué se
              usan los datos y cómo se gestiona el servicio. Si accedes a una
              instalación administrada por otra persona, esa persona o entidad
              es quien debe atender tus consultas de privacidad.
            </p>
            <p>
              Para contactar con quien administra esta instalación, escribe a{' '}
              {contactEmail ? (
                <a href={`mailto:${contactEmail}`}>{contactEmail}</a>
              ) : contactError ? (
                'No se pudo cargar el contacto de esta instalación.'
              ) : (
                'Cargando contacto...'
              )}
              {' '}Si es otra persona quien administra tu instalación, solicita sus datos de contacto directamente.
            </p>
          </section>

          <section id="datos" className="legal-section">
            <h2>Datos que se tratan</h2>
            <ul>
              <li>
                <strong>Cuenta y acceso:</strong> nombre de usuario, identificador
                interno y un hash bcrypt de la contraseña; esta no se almacena
                como texto legible ni puede consultarse desde el panel. Las
                contraseñas temporales se muestran una sola vez al administrador.
              </li>
              <li>
                <strong>Biblioteca y actividad:</strong> favoritos, playlists y
                preferencias asociadas a la cuenta; canciones y playlists
                reproducidas; duración y fecha de escucha; y estadísticas o
                logros calculados a partir de esa actividad.
              </li>
              <li>
                <strong>Datos técnicos:</strong> identificador de solicitud,
                método y ruta solicitada, resultado y duración, necesarios para
                operar y diagnosticar el servicio. La protección antiabuso puede
                utilizar temporalmente la dirección IP o el identificador de
                cuenta en memoria para limitar solicitudes; si se bloquea
                actividad abusiva, la clave asociada puede aparecer en los
                registros operativos, cuya conservación depende del operador.
              </li>
              <li>
                <strong>Sesión del navegador:</strong> un token de sesión en una
                cookie técnica cuando inicias sesión en el panel.
              </li>
              <li>
                <strong>Rendimiento:</strong> tipo de operación, plataforma,
                duración, resultado y tamaño transferido cuando está disponible.
                Estas muestras no incluyen cuenta, IP ni identificador de canción;
                se agregan por día y plataforma para las gráficas administrativas.
              </li>
            </ul>
            <p>
              Los registros del servidor de alojamiento pueden contener
              información técnica adicional según la configuración del
              operador y de su proveedor.
            </p>
          </section>

          <section id="finalidades" className="legal-section">
            <h2>Para qué se usan</h2>
            <ul>
              <li>Crear y mantener tu acceso autorizado y verificar tu identidad.</li>
              <li>Ofrecer la biblioteca musical, playlists, favoritos y sincronización entre clientes.</li>
              <li>Registrar el historial de reproducción y generar estadísticas personales y logros.</li>
              <li>Medir tiempos de subida, entrega de audio e inicio de reproducción para diagnosticar el rendimiento.</li>
              <li>Proteger el servicio frente a abuso, investigar errores y mantener su funcionamiento.</li>
              <li>Cumplir obligaciones legales cuando sean aplicables.</li>
            </ul>
            <p>
              Cuando sea aplicable la normativa de protección de datos, el
              tratamiento se basará en la prestación solicitada, en el interés
              legítimo de mantener la seguridad y disponibilidad del servicio,
              o en el cumplimiento de una obligación legal, según corresponda.
            </p>
          </section>

          <section id="cookies" className="legal-section">
            <h2>Cookies y sesión</h2>
            <p>
              El panel utiliza la cookie técnica <code>web_token</code> para
              recordar que has iniciado sesión y permitir las funciones
              protegidas. Está marcada como HTTP-only y SameSite=Lax, y la
              sesión expira a los tres días. Al cerrar sesión, el panel solicita
              eliminarla.
            </p>
            <p>
              Esta cookie es necesaria para el inicio de sesión; la web no
              incorpora cookies publicitarias ni de analítica. La seguridad de
              la conexión también depende de que el operador publique el
              servicio correctamente configurado, incluido el uso de HTTPS.
            </p>
          </section>

          <section id="destinatarios" className="legal-section">
            <h2>Acceso y destinatarios</h2>
            <p>
              Los datos no se venden. Pueden acceder a ellos los administradores
              autorizados para gestionar la instancia y, cuando sea necesario,
              los proveedores de alojamiento, base de datos o mantenimiento
              contratados por quien la opera. Esos proveedores deben utilizar
              los datos únicamente para prestar el servicio correspondiente,
              conforme a las condiciones y garantías que establezca el operador.
            </p>
            <p>
              Cada operador es responsable de identificar sus proveedores y de
              informar sobre cualquier transferencia internacional que realice.
              La información de esta instalación puede diferir de la de otra
              instalación de YFitops.
            </p>
          </section>

          <section id="conservacion" className="legal-section">
            <h2>Conservación</h2>
            <p>
              Los datos de cuenta, playlists e historial se conservan mientras
              la cuenta esté activa y sean necesarios para prestar el servicio.
              Las muestras agregadas de rendimiento se eliminan automáticamente
              cuando superan 30 días; el servidor las depura al arrancar y cada
              hora.
              Los registros técnicos y las copias de seguridad dependen de la
              configuración y los ciclos de mantenimiento del operador; no hay
              un plazo único aplicable a todas las instalaciones.
            </p>
            <p>
              Consulta la sección <a href="#eliminacion">Eliminación de cuenta</a>
              {' '}para saber cómo solicitar la baja.
            </p>
          </section>

          <section id="derechos" className="legal-section">
            <h2>Tus derechos</h2>
            <p>
              Según la normativa aplicable, puedes solicitar acceso,
              rectificación, supresión, limitación u oposición al tratamiento y,
              cuando proceda, la portabilidad de tus datos. También puedes
              retirar un consentimiento cuando el tratamiento se base en él;
              esto no afecta al tratamiento realizado antes de retirarlo.
            </p>
            <p>
              Para ejercerlos, contacta con quien administra tu instancia e
              indica qué solicitud quieres realizar. Si consideras que tus
              derechos no se han atendido, puedes reclamar ante la autoridad de
              protección de datos competente; en España, la Agencia Española
              de Protección de Datos (<a href="https://www.aepd.es/" target="_blank" rel="noreferrer">AEPD</a>).
            </p>
          </section>

          <section id="eliminacion" className="legal-section">
            <h2>Eliminación de cuenta</h2>
            <p>
              Solo quien administra la instalación puede dar de baja una cuenta.
              Para solicitarlo, contacta con la administración en{' '}
              {contactEmail ? (
                <a href={`mailto:${contactEmail}`}>{contactEmail}</a>
              ) : contactError ? (
                'el contacto configurado por quien administra esta instalación'
              ) : (
                'el contacto de esta instalación'
              )}
              . La baja elimina la cuenta y los datos asociados, como playlists,
              favoritos, historial, estadísticas y perfil, salvo los datos que
              deban conservarse por una obligación legal. Las copias de
              seguridad pueden tardar en sobrescribirse.
            </p>
          </section>

          <section id="seguridad" className="legal-section">
            <h2>Seguridad</h2>
            <p>
              El operador debe limitar el acceso administrativo y mantener
              actualizados el servidor y sus dependencias. Ningún sistema
              conectado a Internet puede garantizar seguridad absoluta. Usa una
              contraseña única, no la compartas con personas desconocidas y
              guárdala de forma segura para no olvidarla. Si pierdes el acceso,
              contacta con el administrador: puede restablecer la contraseña.
              El usuario es responsable de proteger sus credenciales. En la
              medida permitida por la ley, el operador no responde por pérdidas
              de información causadas por la configuración o disponibilidad de
              esta instalación; conserva copias de cualquier dato importante.
              Avisa al administrador si sospechas que una cuenta o sesión está
              comprometida.
            </p>
          </section>

          <section id="cambios" className="legal-section">
            <h2>Cambios en esta política</h2>
            <p>
              Esta política puede cambiar si evoluciona el servicio o la
              normativa. Publicaremos la versión vigente en esta página y
              actualizaremos la fecha indicada arriba. Si un cambio afecta de
              forma importante al uso de los datos, el operador procurará
              comunicarlo por un canal adecuado.
            </p>
          </section>

          <div className="legal-endnote">
            <span aria-hidden="true">✓</span>
            <p>
              ¿Tienes dudas sobre el uso de tus datos? Consulta primero al
              administrador de tu instancia. También puedes revisar los
              {' '}<Link to="/terms">términos y condiciones</Link>.
            </p>
          </div>
        </div>
      </div>
    </article>
  );
}
