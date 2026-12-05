import { Link } from 'react-router-dom';

export default function LandingPage() {
  return (
    <div className="landing-page">
      <section className="landing-hero" aria-labelledby="landing-title">
        <div className="landing-copy">
          <h1 id="landing-title">
            Toda tu música,
            <br />
            <span>en un solo lugar.</span>
          </h1>
          <p>
            YFitops reúne tu biblioteca y tus playlists para que puedas
            escuchar desde la web y tus aplicaciones.
          </p>
          <div className="landing-actions">
            <Link to="/login" className="landing-primary-action">
              Entrar en YFitops
            </Link>
            <Link to="/status" className="landing-secondary-action">
              Estado del servicio
            </Link>
            <Link to="/creators" className="landing-secondary-action">
              YFitops Creators
            </Link>
          </div>
          <p className="landing-access-note">
            Servicio privado. Necesitas una cuenta autorizada para acceder.
          </p>
        </div>

        <aside className="landing-library" aria-label="Qué puedes hacer con YFitops">
          <h2>Tu música, organizada</h2>
          <p>Un mismo espacio para encontrar lo que quieres escuchar.</p>
          <div className="landing-library-list">
            <div>
              <strong>Biblioteca</strong>
              <span>Busca canciones y vuelve a tus favoritos.</span>
            </div>
            <div>
              <strong>Playlists</strong>
              <span>Agrupa la música a tu manera.</span>
            </div>
            <div>
              <strong>Tus dispositivos</strong>
              <span>Continúa desde la web o una aplicación.</span>
            </div>
          </div>
        </aside>
      </section>

      <section className="landing-capabilities" aria-labelledby="capabilities-title">
        <div className="landing-section-heading">
          <h2 id="capabilities-title">Una biblioteca que se adapta a ti</h2>
          <p>
            Guarda tus favoritos, crea playlists y accede a tu colección desde
            los dispositivos compatibles.
          </p>
        </div>

        <div className="landing-capability-grid">
          <article className="landing-capability">
            <h3>Escucha</h3>
            <p>Encuentra una canción y ponla a sonar sin pasos innecesarios.</p>
          </article>
          <article className="landing-capability">
            <h3>Organiza</h3>
            <p>Reúne tus canciones en playlists personales o compartidas.</p>
          </article>
          <article className="landing-capability">
            <h3>Continúa</h3>
            <p>Usa YFitops en la web y en las aplicaciones disponibles.</p>
          </article>
        </div>
      </section>

      <section className="landing-access" aria-label="Acceso al servicio">
        <div>
          <h2>¿Ya tienes una cuenta?</h2>
          <p>Inicia sesión para volver a tu biblioteca.</p>
        </div>
        <Link to="/login" className="landing-secondary-action">
          Acceder a mi cuenta
        </Link>
      </section>
    </div>
  );
}
