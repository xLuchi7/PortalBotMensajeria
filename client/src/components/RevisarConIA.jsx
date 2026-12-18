import { useState } from 'react';
import { Link } from 'react-router-dom';
import Icon from './Icon.jsx';
import Modal from './Modal.jsx';
import { CargaRyu, ErrorCarga } from './ui.jsx';
import { useToast } from './Toasts.jsx';
import { useApi } from '../lib/api.js';
import { Inicial, copiarYa, linkChat, misAsistentes } from '../lib/asistentesIA.jsx';

// Chats › "Revisar y aprender": la IA que conectó el usuario (Claude, ChatGPT…, por MCP) lee
// los chats de los últimos días, lo que el bot ya sabe, y propone aprendizajes y cambios al
// texto del negocio; los aplica cuando el usuario se lo confirma (herramientas
// revisar_chats_recientes, ver_configuracion_bot, guardar_aprendizaje… de mcpHerramientas.js).
// El análisis lo hace (y lo paga) la IA del usuario: no gasta Saldo de IA.
// El pedido sale de GET /claude (`promptRevisar`, mismo texto que el prompt MCP).

const PERIODOS = [7, 14, 30];

export default function RevisarConIA({ clienteId, onCerrar }) {
  const toast = useToast();
  const { data, error, reload } = useApi(`/clientes/${clienteId}/claude`);
  const [dias, setDias] = useState(7);

  const conectadas = misAsistentes(data);
  const pedido = (data?.promptRevisar || '').replace('{dias}', String(dias));
  const puedeActuar = data?.nivel >= 2;

  // Copia primero (en el mismo click) y después abre la IA: si la IA no deja el texto
  // escrito, queda para pegarlo.
  const abrirEn = a => {
    const copio = copiarYa(pedido);
    const link = linkChat(a, pedido);
    if (link) window.open(link, '_blank', 'noopener');
    if (!link) toast(copio ? 'success' : 'warning', copio ? `Pedido Copiado: Pegalo En Un Chat Nuevo De ${a.nombre}` : 'No Se Pudo Copiar: Seleccioná El Pedido A Mano');
    else if (copio) toast('success', `Abriendo ${a.nombre}: Si No Aparece Escrito, Pegalo`);
  };

  const copiar = () => {
    const copio = copiarYa(pedido);
    toast(copio ? 'success' : 'warning', copio ? 'Pedido Copiado' : 'No Se Pudo Copiar: Seleccioná El Pedido A Mano');
  };

  return (
    <Modal open onClose={onCerrar} className="asistente-modal revisar-ia">
      <header className="asistente-modal-cabeza">
        <span className="asistente-inicial is-grande" aria-hidden="true"><Icon name="sparkles" /></span>
        <div>
          <h3>Revisar chats y aprender</h3>
          <p>Tu IA lee los chats, encuentra dónde el bot respondió mal y te propone qué enseñarle.</p>
        </div>
      </header>

      {error && !data ? <ErrorCarga error={error} onReintentar={reload} compacto />
        : !data ? <CargaRyu chico texto="Buscando tus asistentes…" />
        : data.nivel < 1 ? (
          <p className="revisar-ia-aviso"><Icon name="lock" /> Tu perfil no tiene permiso para usar asistentes de IA. Lo habilita quien administra los usuarios del negocio.</p>
        ) : (
          <>
            <div className="ajuste revisar-ia-periodo">
              <div className="ajuste-texto"><strong>Qué chats revisa</strong><span>Los que tuvieron mensajes en ese período.</span></div>
              <div className="segmentado" role="radiogroup" aria-label="Período">
                {PERIODOS.map(d => (
                  <button key={d} type="button" role="radio" aria-checked={dias === d} className={dias === d ? 'active' : ''} onClick={() => setDias(d)}>
                    {d} días
                  </button>
                ))}
              </div>
            </div>

            <ol className="revisar-ia-pasos">
              <li>Abrís tu IA con el pedido ya escrito y lo mandás.</li>
              <li>Lee los chats y lo que el bot ya sabe, y te propone aprendizajes nuevos o corregidos (y cambios al texto de tu negocio), con el chat donde vio cada caso.</li>
              <li>Le decís cuáles aplicar y los guarda: el bot los usa desde su próxima respuesta.</li>
            </ol>

            {conectadas.length ? (
              <div className="revisar-ia-abrir">
                {conectadas.map(a => (
                  <button key={a.clave} type="button" className="btn btn-primary" onClick={() => abrirEn(a)}>
                    <Inicial a={a} conectado /> {a.clave === 'otra' ? 'Copiar para mi IA' : `Abrir en ${a.nombre}`}
                  </button>
                ))}
              </div>
            ) : (
              <div className="revisar-ia-aviso">
                <Icon name="plug" />
                <div>
                  <strong>Primero conectá tu IA.</strong> Claude, ChatGPT, Gemini o la que uses, en un par de pasos desde Integraciones.
                  <div><Link to="/integraciones#asistentes" className="btn btn-outline btn-sm" onClick={onCerrar}>Conectar mi IA</Link></div>
                </div>
              </div>
            )}

            {conectadas.some(a => a.clave === 'claude') && (
              <p className="asistente-modal-usar"><strong>En Claude:</strong> si no usa Ryu Hub, tocá <strong>+</strong> › <strong>Conectores</strong> y prendelo. También está en <strong>+</strong> como <em>Revisar chats y aprender</em>.</p>
            )}
            {!puedeActuar && (
              <p className="asistente-modal-usar"><strong>Ojo:</strong> tu perfil deja que la IA lea pero no que guarde cambios. Los que te proponga cargalos vos en <Link to="/configuracion-ia#aprendizajes" onClick={onCerrar}>Configuración IA</Link>, o pedí el permiso "Consultar y actuar".</p>
            )}

            <details className="revisar-ia-pedido">
              <summary>Ver el pedido que se le manda</summary>
              <pre>{pedido}</pre>
              <button type="button" className="btn btn-outline btn-sm" onClick={copiar}><Icon name="copy" /> Copiar</button>
            </details>
            <p className="alertas-nota">El análisis lo hace tu IA con tu cuenta: no gasta tu Saldo de IA.</p>
          </>
        )}

      <div className="modal-actions">
        <button type="button" className="btn btn-outline" onClick={onCerrar}>Cerrar</button>
      </div>
    </Modal>
  );
}
