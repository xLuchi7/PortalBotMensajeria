import { useState } from 'react';
import Icon from './Icon.jsx';
import { useAvisar } from './Toasts.jsx';
import { useConfirm } from './Confirm.jsx';
import { api, useApi } from '../lib/api.js';
import { dolaresChicos } from '../lib/format.js';

// Modelo de IA del bot, chico, dentro de la tarjeta del estado del bot (Configuración IA). Con qué
// modelo de Claude responde y lo que se descuenta del Saldo de IA por respuesta (costo + margen; el de
// Anthropic no se muestra). GET/PUT .../negocio/modelo (modeloIAService). El bot lo toma en su próxima
// respuesta (caché de 30 s). Cambiar a uno más caro pide confirmación.

const BASE = {
  negocio: n => `Promedio de tus últimas ${n.toLocaleString('es-AR')} respuestas (30 días).`,
  todos: () => 'Promedio de todos los negocios: todavía tenés pocas respuestas propias.',
  tipica: () => 'Con una respuesta típica: todavía no hay consumo para calcularlo.',
};

export default function ModeloIA({ clienteId, bloqueado = false }) {
  const avisar = useAvisar();
  const confirmar = useConfirm();
  const { data, error, reload } = useApi(`/clientes/${clienteId}/negocio/modelo`);
  const [guardando, setGuardando] = useState(false);

  if (error && !data) {
    return (
      <div className="modelo-ia-mini">
        <span className="modelo-ia-mini-rotulo">Modelo de IA</span>
        <button type="button" className="btn btn-outline btn-sm" onClick={reload}><Icon name="refresh" /> Reintentar</button>
      </div>
    );
  }
  if (!data) {
    return (
      <div className="modelo-ia-mini">
        <span className="modelo-ia-mini-rotulo">Modelo de IA</span>
        <span className="skeleton" style={{ width: '100%', height: 38 }} />
        <span className="skeleton" style={{ width: '70%' }} />
      </div>
    );
  }

  const enUso = data.modelos.find(m => m.id === data.modelo) || data.modelos[0];

  const cambiar = async (id) => {
    const nuevo = data.modelos.find(m => m.id === id);
    if (!nuevo || nuevo.id === enUso.id) return;
    const veces = enUso.porRespuestaUsd > 0 ? nuevo.porRespuestaUsd / enUso.porRespuestaUsd : 1;
    if (veces > 1.05) {
      const ok = await confirmar({
        titulo: `Usar ${nuevo.nombre}`,
        mensaje: `Cada respuesta del bot va a salir ≈ ${dolaresChicos(nuevo.porRespuestaUsd)} (unas ${Math.round(veces)} veces más que con ${enUso.nombre}) y se descuenta de tu Saldo de IA.`,
        boton: 'Cambiar modelo',
      });
      if (!ok) return;
    }
    setGuardando(true);
    try {
      avisar(await api(`/clientes/${clienteId}/negocio/modelo`, { method: 'PUT', body: { modelo: id } }));
      await reload();
    } catch (err) { avisar(err); }
    setGuardando(false);
  };

  return (
    <div className="modelo-ia-mini">
      <span className="modelo-ia-mini-rotulo">Modelo de IA</span>
      <div className="segmentado modelo-ia-seg" role="radiogroup" aria-label="Modelo de IA">
        {data.modelos.map(m => (
          <button key={m.id} type="button" role="radio" aria-checked={m.id === enUso.id}
                  className={m.id === enUso.id ? 'active' : ''} disabled={guardando || bloqueado}
                  title={`${m.nombre} · ${m.nivel} · ≈ ${dolaresChicos(m.porRespuestaUsd)} por respuesta${m.id === data.porDefecto ? ' · Recomendado' : ''}`}
                  onClick={() => cambiar(m.id)}>
            {m.nombre.replace(/^Claude\s+/, '').split(' ')[0]}
          </button>
        ))}
      </div>
      <span className="modelo-ia-mini-costo" title={`${enUso.respuestasPorDolar != null ? `Unas ${enUso.respuestasPorDolar.toLocaleString('es-AR')} respuestas con US$ 1. ` : ''}${(BASE[data.estimadoCon] || BASE.tipica)(data.respuestas)} Incluye todo lo que se descuenta del Saldo de IA. Es aproximado: depende de lo largo de cada charla.`}>
        ≈ <strong>{dolaresChicos(enUso.porRespuestaUsd)}</strong> por respuesta
      </span>
    </div>
  );
}
