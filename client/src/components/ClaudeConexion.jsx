import { useState } from 'react';
import Icon from './Icon.jsx';
import { ErrorCarga } from './ui.jsx';
import { useAvisar, useToast } from './Toasts.jsx';
import { useConfirm } from './Confirm.jsx';
import { api, useApi } from '../lib/api.js';

// Tarjeta "Claude" de Integraciones: el conector MCP. Se pega la dirección en
// Claude (Conectores › Agregar conector personalizado), Claude abre /autorizar y
// queda conectado con el usuario y el perfil de quien autorizó. Cada uno ve y
// corta sus conexiones; quien edita Integraciones, las de todos.
// Ver docs/FUNCIONES.md › Claude (MCP).

// Las fechas vienen en hora de Argentina guardadas como UTC (igual que el resto).
function fechaHora(v) {
  if (!v) return null;
  const d = new Date(v);
  return Number.isNaN(d.getTime()) ? null : d.toLocaleString('es-AR', { timeZone: 'UTC', day: '2-digit', month: '2-digit', year: '2-digit', hour: '2-digit', minute: '2-digit' });
}

const EJEMPLOS = [
  '¿Cuánto vendí esta semana comparado con la anterior?',
  '¿Qué chats están esperando que alguien les responda?',
  'Resumime los reclamos pendientes y qué pidió cada cliente',
  '¿Qué productos me preguntan más y cuáles no tienen stock?',
];

export default function ClaudeConexion({ clienteId }) {
  const avisar = useAvisar();
  const toast = useToast();
  const confirmar = useConfirm();
  const { data, error, reload } = useApi(`/clientes/${clienteId}/claude`);
  const [copiado, setCopiado] = useState(false);
  const [cortando, setCortando] = useState(null);

  const conexiones = data?.conexiones || [];
  const mias = conexiones.filter(c => c.mia);
  const sinPermiso = data && data.nivel < 1;

  const copiar = () => {
    navigator.clipboard.writeText(data.url)
      .then(() => { toast('success', 'Dirección Copiada'); setCopiado(true); setTimeout(() => setCopiado(false), 1800); })
      .catch(() => toast('warning', 'No Se Pudo Copiar: Seleccionala A Mano'));
  };

  const desconectar = async c => {
    const ok = await confirmar({
      titulo: 'Desconectar Claude',
      mensaje: c.mia ? 'Claude deja de poder consultar el portal. Para volver a usarlo, tocá Conectar de nuevo en Claude.' : `Se corta el Claude de ${c.email}. Lo puede volver a conectar cuando quiera (si su perfil lo permite).`,
      boton: 'Desconectar',
    });
    if (!ok) return;
    setCortando(c.id);
    try { avisar(await api(`/clientes/${clienteId}/claude/${c.id}/desconectar`, { method: 'POST' })); reload(); } catch (err) { avisar(err); }
    setCortando(null);
  };

  return (
    <div className="card integracion-card claude-card" id="claude">
      <div className="integracion-head">
        <div className="integracion-logo"><Icon name="bot" /></div>
        <div>
          <h2>Claude</h2>
          <p>Preguntale a Claude por tus ventas, chats, pedidos y reclamos, con los datos reales de tu negocio</p>
        </div>
        {data && !data.sinSql && (
          <span className={`badge ${mias.length ? 'badge-activo' : 'badge-neutral'}`}>{mias.length ? 'Conectado' : 'Sin conectar'}</span>
        )}
      </div>

      {error && !data ? <ErrorCarga error={error} onReintentar={reload} compacto />
        : !data ? <div style={{ padding: '1rem 0' }}><span className="skeleton" style={{ width: '70%' }} /><br /><span className="skeleton" style={{ width: '45%', marginTop: '0.6rem' }} /></div>
          : data.sinSql ? <div className="alert alert-warning">Falta correr el SQL del conector de Claude.</div>
            : (
              <div className="claude-cuerpo">
                <div className="claude-pasos">
                  {sinPermiso ? (
                    <div className="alert alert-info">Tu perfil no tiene permiso para conectar Claude. Pedíselo a quien administra los usuarios de tu negocio (Configuración › Usuarios).</div>
                  ) : (
                    <>
                      <ol className="claude-lista-pasos">
                        <li>
                          <span>Copiá la dirección del conector:</span>
                          <div className="claude-url">
                            <code>{data.url}</code>
                            <button type="button" className={`btn btn-outline btn-sm ${copiado ? 'is-copiado' : ''}`} onClick={copiar}>
                              <Icon name={copiado ? 'check' : 'copy'} /> {copiado ? 'Copiada' : 'Copiar'}
                            </button>
                          </div>
                        </li>
                        <li>En Claude (claude.ai o la app de escritorio) andá a <strong>Configuración › Conectores</strong> y tocá <strong>Agregar conector personalizado</strong>.</li>
                        <li>Ponele de nombre <strong>Ryu Hub</strong>, pegá la dirección y tocá <strong>Agregar</strong>.</li>
                        <li>Tocá <strong>Conectar</strong>: se abre el portal para que elijas <strong>Permitir</strong>. Listo, en un chat nuevo activá Ryu Hub y preguntale lo que quieras.</li>
                      </ol>
                      <p className="field-hint">Si usás Claude en una organización (Team o Enterprise), puede que el conector lo tenga que agregar quien la administra.</p>
                    </>
                  )}
                </div>

                <div className="claude-lado">
                  <div className="claude-seguridad">
                    <Icon name="lock" />
                    <p>
                      Claude entra <strong>con tu usuario y tu perfil</strong>: ve solo las secciones que vos ves.
                      {data.nivel >= 2
                        ? ' Puede hacer cambios donde vos podés editar (por ejemplo responder un chat), siempre preguntándote antes.'
                        : data.nivel === 1 ? ' Con tu perfil, Claude solo puede consultar: no cambia nada.' : ''}
                    </p>
                  </div>
                  {!sinPermiso && (
                    <div className="claude-ejemplos">
                      <span className="campo-titulo">Probá preguntarle</span>
                      <ul>{EJEMPLOS.map(e => <li key={e}>«{e}»</li>)}</ul>
                    </div>
                  )}
                </div>

                {conexiones.length > 0 && (
                  <div className="claude-conexiones">
                    <span className="campo-titulo">{data.todas ? 'Conexiones de tu negocio' : 'Tus conexiones'}</span>
                    <ul>
                      {conexiones.map(c => (
                        <li key={c.id}>
                          <span className="claude-conexion-icono"><Icon name="bot" /></span>
                          <span className="claude-conexion-texto">
                            <strong>{c.nombreApp || 'Claude'}{data.todas && <span className="muted"> · {c.mia ? 'vos' : c.email}</span>}</strong>
                            <small>Conectado el {fechaHora(c.fechaAlta)}{c.ultimoUso ? ` · Último uso ${fechaHora(c.ultimoUso)}` : ' · Todavía sin usar'}</small>
                          </span>
                          <button type="button" className="btn btn-danger-outline btn-sm" onClick={() => desconectar(c)} disabled={cortando === c.id}>
                            {cortando === c.id ? <><span className="spinner spinner-sm" /> Desconectando…</> : 'Desconectar'}
                          </button>
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
              </div>
            )}
    </div>
  );
}
