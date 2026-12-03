import { useEffect, useMemo, useState } from 'react';
import { isRouteErrorResponse, useRouteError } from 'react-router-dom';
import Icon from '../components/Icon.jsx';
import { tituloPagina } from '../components/ui.jsx';

// Pantalla para cuando la app se rompe (errorElement del router en main.jsx).
// Reemplaza a toda la app, así que no puede usar nada de adentro: ni sesión, ni
// toasts, ni el Layout. Muestra la marca, qué pasó y un detalle para copiar y
// mandarnos.

function codigoError() {
  const t = Date.now().toString(36).toUpperCase().slice(-5);
  const r = Math.random().toString(36).toUpperCase().slice(2, 5);
  return `RYU-${t}${r}`;
}

function describir(error) {
  if (isRouteErrorResponse(error)) {
    return { mensaje: `${error.status} ${error.statusText || ''}`.trim(), pila: typeof error.data === 'string' ? error.data : '' };
  }
  if (error instanceof Error) return { mensaje: `${error.name}: ${error.message}`, pila: error.stack || '' };
  return { mensaje: String(error ?? 'Error desconocido'), pila: '' };
}

export default function ErrorApp() {
  const error = useRouteError();
  const [copiado, setCopiado] = useState(false);

  const info = useMemo(() => {
    const { mensaje, pila } = describir(error);
    const ahora = new Date();
    return {
      codigo: codigoError(),
      mensaje,
      pila,
      pagina: window.location.pathname + window.location.search,
      fecha: ahora.toLocaleString('es-AR', { dateStyle: 'short', timeStyle: 'medium' }),
      navegador: navigator.userAgent,
    };
  }, [error]);

  useEffect(() => {
    document.title = tituloPagina('Algo se rompió');
    console.error('[ErrorApp]', info.codigo, error);
  }, [error, info.codigo]);

  const texto = [
    `Código: ${info.codigo}`,
    `Fecha: ${info.fecha}`,
    `Página: ${info.pagina}`,
    `Error: ${info.mensaje}`,
    `Navegador: ${info.navegador}`,
    info.pila && `\n${info.pila}`,
  ].filter(Boolean).join('\n');

  const copiar = async () => {
    try {
      await navigator.clipboard.writeText(texto);
    } catch {
      // Sin permiso de portapapeles (http, iframe): se copia a la vieja usanza.
      const area = document.createElement('textarea');
      area.value = texto;
      document.body.appendChild(area);
      area.select();
      document.execCommand('copy');
      area.remove();
    }
    setCopiado(true);
    setTimeout(() => setCopiado(false), 2200);
  };

  return (
    <div className="error-app">
      <header className="error-app-marca" aria-label="Ryu Hub">
        <img src="/brand/ryu-dragon-medio.svg" alt="" width="40" height="40" />
        <span className="login-palabra" aria-hidden="true"><b>Ryu</b><i>Hub</i></span>
        <span className="login-kanji" lang="ja" aria-hidden="true">竜</span>
      </header>

      <main className="error-app-centro">
        <section className="error-app-tarjeta" role="alert">
          <span className="error-app-sello"><Icon name="alertTriangle" /></span>
          <span className="error-app-etiqueta">Error inesperado</span>
          <h1>Algo se rompió de nuestro lado</h1>
          <p className="error-app-texto">
            No es nada que hayas hecho vos. <strong>Copiá el detalle de abajo y mandáselo al equipo de Ryu Hub</strong>:
            con eso encontramos el problema y lo solucionamos.
          </p>

          <div className="error-app-detalle">
            <div className="error-app-detalle-cabeza">
              <span><Icon name="fileText" /> Detalle del error</span>
            </div>
            <dl>
              <dt>Código</dt><dd className="error-app-codigo">{info.codigo}</dd>
              <dt>Fecha</dt><dd>{info.fecha}</dd>
              <dt>Página</dt><dd>{info.pagina}</dd>
              <dt>Error</dt><dd className="error-app-mensaje">{info.mensaje}</dd>
            </dl>
            {info.pila && (
              <details className="error-app-pila">
                <summary>Ver detalle técnico</summary>
                <pre>{info.pila}</pre>
              </details>
            )}
          </div>

          <div className="error-app-acciones">
            <button type="button" className="error-app-btn is-oro" onClick={copiar}>
              <Icon name={copiado ? 'check' : 'copy'} /> {copiado ? 'Detalle copiado' : 'Copiar detalle'}
            </button>
            <button type="button" className="error-app-btn" onClick={() => window.location.reload()}>
              <Icon name="refresh" /> Recargar la página
            </button>
            {/* <a> y no <Link>: el router puede ser justo lo que se rompió. */}
            <a className="error-app-btn is-suave" href="/"><Icon name="home" /> Ir al inicio</a>
          </div>
        </section>
        <p className="error-app-pie">Lo que ya estaba guardado sigue a salvo: el error es solo de esta pantalla.</p>
      </main>
    </div>
  );
}
