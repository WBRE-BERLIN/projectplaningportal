function Logo() {
  return (
    <span className="tk-logo">
      <svg viewBox="0 0 24 24" aria-hidden="true">
        <rect className="b1" x="1" y="3" width="13" height="5" rx="1.5" />
        <rect className="b2" x="6" y="9.5" width="17" height="5" rx="1.5" />
        <rect className="b3" x="3" y="16" width="10" height="5" rx="1.5" />
      </svg>
      Takto
    </span>
  );
}

/** Placeholder shell until authentication and the first views exist. */
export function App() {
  return (
    <main className="tk-stage" style={{ minHeight: '100vh', justifyContent: 'center' }}>
      <div className="tk-card" style={{ width: '100%', maxWidth: 420 }}>
        <div className="tk-empty">
          <Logo />
          <h1 className="tk-h">Das Gerüst steht</h1>
          <p>Anmeldung und Terminplan folgen in den nächsten Schritten.</p>
        </div>
      </div>
    </main>
  );
}
