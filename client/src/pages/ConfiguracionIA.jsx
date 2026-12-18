import { useEffect, useRef, useState } from 'react';
import { useBlocker, useLocation } from 'react-router-dom';
import { useClienteId } from '../lib/auth.jsx';
import Icon from '../components/Icon.jsx';
import BotSwitch from '../components/BotSwitch.jsx';
import Aprendizajes from '../components/Aprendizajes.jsx';
import ModeloIA from '../components/ModeloIA.jsx';
import { ErrorCarga, PageHead, useTitulo } from '../components/ui.jsx';
import { useAvisar } from '../components/Toasts.jsx';
import { useConfirm } from '../components/Confirm.jsx';
import { useCliente } from '../components/Layout.jsx';
import { api, useApi } from '../lib/api.js';

const IDEAS = [
  ['Horarios', 'Horarios de atención: '],
  ['Envíos', 'Envíos (zonas, costos y demora): '],
  ['Formas de pago', 'Formas de pago: '],
  ['Cambios', 'Cambios y devoluciones: '],
  ['Dirección', 'Dirección del local: '],
  ['Promociones', 'Promociones vigentes: '],
  ['Forma de hablar', 'Cómo quiero que hable el bot (tono, emojis, firma): '],
  ['Lo que no hace', 'Lo que NO tiene que hacer el bot: '],
];

// Todo lo que define cómo responde el bot: estado, modelo, horario, avisos, contexto y aprendizajes.
export default function ConfiguracionIA() {
  useTitulo('Configuración IA');
  const clienteId = useClienteId();
  const { hash } = useLocation();
  // Links viejos a /aprendizajes llegan con #aprendizajes: bajar hasta esa sección.
  useEffect(() => {
    if (!hash) return;
    const t = setTimeout(() => document.getElementById(hash.slice(1))?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 300);
    return () => clearTimeout(t);
  }, [hash]);
  const { cliente, setCliente } = useCliente();
  const { data, error, reload } = useApi(`/clientes/${clienteId}/negocio`);
  const avisar = useAvisar();
  const [guardandoBot, setGuardandoBot] = useState(false);

  const cambiarBot = async (activo) => {
    setGuardandoBot(true);
    try {
      const r = await api(`/clientes/${clienteId}/negocio/bot`, { method: 'POST', body: { activo } });
      setCliente(c => ({ ...c, botActivo: r.activo }));
      avisar(r);
    } catch (err) { avisar(err); }
    setGuardandoBot(false);
  };

  const cambiarChatsNuevos = async (activo) => {
    if (cliente?.botChatsNuevosActivo === activo) return;
    try {
      const r = await api(`/clientes/${clienteId}/negocio/chats-nuevos`, { method: 'POST', body: { activo } });
      setCliente(c => ({ ...c, botChatsNuevosActivo: r.activo }));
      avisar(r);
    } catch (err) { avisar(err); }
  };

  return (
    <>
      <PageHead icono="sparkles" titulo="Configuración IA" sub="Prendé o apagá el bot, contale cómo es tu negocio y enseñale qué responder para que conteste como vos." />

      {/* Una sola tarjeta: prendido/apagado + modelo de IA a la derecha + cómo arrancan los números nuevos. */}
      <section className="seccion" id="modelo">
        <h2 className="seccion-titulo"><Icon name="power" /> Estado del bot</h2>
        {cliente ? (
          <div className={`bot-panel ${cliente.botActivo !== false ? 'is-on' : 'is-off'}`}>
            <BotSwitch
              activo={cliente.botActivo !== false}
              onToggle={cambiarBot}
              guardando={guardandoBot}
              titulo={{ on: 'El bot está respondiendo', off: 'El bot está apagado' }}
              texto={{
                on: 'Contesta solo a todos tus chats, salvo los que pausaste desde Chats.',
                off: 'No le responde a nadie. Los mensajes se siguen guardando y los ves en Chats.',
              }}
              extra={<ModeloIA clienteId={clienteId} />}
            />
            <div className="bot-panel-nuevos" title="No cambia los chats que ya existen.">
              <Icon name="userPlus" />
              <span>
                <strong>Números nuevos:</strong>{' '}
                {cliente.botChatsNuevosActivo
                  ? 'el bot les responde desde el primer mensaje.'
                  : 'arrancan con el bot pausado y los atendés vos.'}
              </span>
              <div className="segmentado segmentado-chico" role="radiogroup" aria-label="Chats de números nuevos">
                <button type="button" role="radio" aria-checked={Boolean(cliente.botChatsNuevosActivo)}
                        className={cliente.botChatsNuevosActivo ? 'active is-on' : ''} onClick={() => cambiarChatsNuevos(true)}>Responde</button>
                <button type="button" role="radio" aria-checked={!cliente.botChatsNuevosActivo}
                        className={cliente.botChatsNuevosActivo ? '' : 'active is-off'} onClick={() => cambiarChatsNuevos(false)}>No responde</button>
              </div>
            </div>
          </div>
        ) : <div className="bot-panel"><div className="bot-switch"><span className="skeleton" style={{ width: '50%' }} /></div></div>}
      </section>

      <section className="seccion">
        <h2 className="seccion-titulo"><Icon name="clock" /> Horario de atención del bot</h2>
        {error && !data ? <ErrorCarga error={error} onReintentar={reload} compacto />
          : !data ? <div className="card editor-card"><span className="skeleton" style={{ width: '60%' }} /></div>
          : <HorarioBot clienteId={clienteId} inicial={data.horarioBot} />}
      </section>

      <section className="seccion">
        <h2 className="seccion-titulo"><Icon name="phone" /> Aviso de revisión humana</h2>
        {error && !data ? <ErrorCarga error={error} onReintentar={reload} compacto />
          : !data ? <div className="card editor-card"><span className="skeleton" style={{ width: '60%' }} /></div>
          : <TelefonoAlertas clienteId={clienteId} inicial={data.telefonoAlertas || ''} />}
      </section>

      <section className="seccion" id="alertas-mail">
        <h2 className="seccion-titulo"><Icon name="mail" /> Alertas por mail</h2>
        <AlertasMail clienteId={clienteId} />
      </section>

      <section className="seccion">
        <h2 className="seccion-titulo"><Icon name="sparkles" /> Lo que el bot sabe de tu negocio</h2>
        {error && !data ? <ErrorCarga error={error} onReintentar={reload} compacto />
          : !data ? <div className="card editor-card"><span className="skeleton" style={{ width: '80%' }} /></div>
          : <EditorContexto clienteId={clienteId} inicial={data.contexto || ''} />}
      </section>

      <Aprendizajes clienteId={clienteId} />
    </>
  );
}

// Fuera de este horario (hora de Argentina) el bot no contesta: guarda los mensajes y a la
// hora de inicio de cada tramo responde todo lo que quedó pendiente, leyendo la conversación completa.
// Hasta 5 tramos (ej. de 08:00 a 13:00 y de 16:00 a 21:00); el servidor los valida y los ordena.
const TOPE_TRAMOS = 5;
const horarioDe = h => {
  const tramos = h?.tramos?.length ? h.tramos : (h?.desde && h?.hasta ? [{ desde: h.desde, hasta: h.hasta }] : []);
  return { activo: tramos.length > 0, tramos: tramos.length ? tramos : [{ desde: '08:00', hasta: '19:00' }] };
};
const mismoHorario = (a, b) => a.activo === b.activo && (!a.activo || JSON.stringify(a.tramos) === JSON.stringify(b.tramos));

function HorarioBot({ clienteId, inicial }) {
  const [valor, setValor] = useState(() => horarioDe(inicial));
  const [guardado, setGuardado] = useState(() => horarioDe(inicial));
  const [guardando, setGuardando] = useState(false);
  const avisar = useAvisar();
  const sucio = !mismoHorario(valor, guardado);
  const cambiar = cambio => setValor(v => ({ ...v, ...cambio }));
  const cambiarTramo = (i, cambio) => setValor(v => ({ ...v, tramos: v.tramos.map((t, j) => (j === i ? { ...t, ...cambio } : t)) }));
  // El tramo nuevo arranca una hora después de que termina el último.
  const agregarTramo = () => setValor(v => {
    const ultimo = v.tramos[v.tramos.length - 1];
    const h = (Number((ultimo?.hasta || '19:00').slice(0, 2)) + 1) % 24;
    const hh = n => `${String(n % 24).padStart(2, '0')}:00`;
    return { ...v, tramos: [...v.tramos, { desde: hh(h), hasta: hh(h + 3) }] };
  });
  const quitarTramo = i => setValor(v => ({ ...v, tramos: v.tramos.filter((_, j) => j !== i) }));

  const guardar = async (e) => {
    e.preventDefault();
    if (valor.activo && valor.tramos.some(t => t.desde === t.hasta)) {
      avisar({ tipo: 'warning', mensaje: 'La Hora De Inicio Y De Fin No Pueden Ser Iguales' });
      return;
    }
    setGuardando(true);
    try {
      const r = await api(`/clientes/${clienteId}/negocio/horario`, { method: 'PUT', body: valor });
      avisar(r);
      const nuevo = horarioDe(r.horarioBot);
      setValor(nuevo);
      setGuardado(nuevo);
    } catch (err) { avisar(err); }
    setGuardando(false);
  };

  return (
    <div className="card alertas-card">
      <p className="alertas-ayuda">
        Fuera de estos horarios el bot no responde: los mensajes se guardan (los ves en Chats) y al empezar cada horario
        el bot contesta todo lo que quedó pendiente, leyendo la conversación completa. Podés cargar hasta {TOPE_TRAMOS} (por ejemplo, de 08:00 a 13:00 y de 16:00 a 21:00).
      </p>
      <form onSubmit={guardar} className="horario-form">
        <div className="segmentado" role="radiogroup" aria-label="Horario del bot">
          <button type="button" role="radio" aria-checked={!valor.activo} className={valor.activo ? '' : 'active'} onClick={() => cambiar({ activo: false })}>Las 24 hs</button>
          <button type="button" role="radio" aria-checked={valor.activo} className={valor.activo ? 'active' : ''} onClick={() => cambiar({ activo: true })}>En horarios</button>
        </div>
        {valor.activo && (
          <div className="horario-tramos">
            {valor.tramos.map((t, i) => (
              <div key={i} className="horario-rango">
                <span className="horario-num">{i + 1}</span>
                <label>De <input type="time" value={t.desde} onChange={e => cambiarTramo(i, { desde: e.target.value })} required /></label>
                <label>a <input type="time" value={t.hasta} onChange={e => cambiarTramo(i, { hasta: e.target.value })} required /></label>
                {valor.tramos.length > 1 && (
                  <button type="button" className="icon-btn danger" onClick={() => quitarTramo(i)} title="Quitar este horario" aria-label={`Quitar el horario ${i + 1}`}>
                    <Icon name="trash" />
                  </button>
                )}
              </div>
            ))}
            {valor.tramos.length < TOPE_TRAMOS && (
              <button type="button" className="btn btn-outline btn-sm horario-agregar" onClick={agregarTramo}><Icon name="plus" /> Agregar horario</button>
            )}
          </div>
        )}
        <button type="submit" className="btn btn-primary" disabled={guardando || !sucio}><Icon name="save" /> {guardando ? 'Guardando…' : 'Guardar'}</button>
      </form>
      <p className="alertas-nota">
        Hora de Argentina. Los chats en Atención Humana o con el bot pausado no se responden solos al abrir.
        WhatsApp deja contestar hasta 24 hs después del último mensaje del cliente: lo que tenga más de 24 hs ya no se responde.
      </p>
    </div>
  );
}

// "+54 9 11 5486-8604" a partir de los dígitos guardados (5491154868604).
function lindo(digitos) {
  const d = String(digitos || '').replace(/\D/g, '');
  const m = /^549(11|\d{3,4})(\d{3,4})(\d{4})$/.exec(d);
  if (m) return `+54 9 ${m[1]} ${m[2]}-${m[3]}`;
  return d ? `+${d}` : '';
}

// Número al que el bot le escribe por WhatsApp cuando un chat pasa a revisión
// humana (alguien pide una persona o insulta).
function TelefonoAlertas({ clienteId, inicial }) {
  const [telefono, setTelefono] = useState(lindo(inicial));
  const [guardado, setGuardado] = useState(lindo(inicial));
  const [guardando, setGuardando] = useState(false);
  const avisar = useAvisar();
  const sucio = telefono.trim() !== guardado;

  const guardar = async (e) => {
    e.preventDefault();
    setGuardando(true);
    try {
      const r = await api(`/clientes/${clienteId}/negocio/alertas`, { method: 'PUT', body: { telefonoAlertas: telefono } });
      avisar(r);
      setTelefono(lindo(r.telefonoAlertas));
      setGuardado(lindo(r.telefonoAlertas));
    } catch (err) { avisar(err); }
    setGuardando(false);
  };

  return (
    <div className="card alertas-card">
      <p className="alertas-ayuda">
        Si alguien pide hablar con una persona o insulta, el bot le responde <em>“Esperame un momento que lo estoy consultando”</em>,
        deja de contestar en ese chat y le manda un WhatsApp a este número avisando. En el portal el chat aparece como <strong>Humano Solicitado</strong>.
      </p>
      <form onSubmit={guardar} className="alertas-form">
        <input type="tel" inputMode="tel" value={telefono} onChange={e => setTelefono(e.target.value)}
               placeholder="+54 9 11 1234-5678" aria-label="Número para los avisos" maxLength={30} />
        <button type="submit" className="btn btn-primary" disabled={guardando || !sucio}><Icon name="save" /> {guardando ? 'Guardando…' : 'Guardar'}</button>
      </form>
      <p className="alertas-nota">
        Con código de país. Para que el aviso llegue, ese número tiene que haberle escrito al número del bot en las últimas 24 hs
        (es una regla de WhatsApp); si no, solo llega si el admin configuró la plantilla de alerta. Igual el chat siempre se marca acá en el portal.
      </p>
    </div>
  );
}

// Avisos importantes por mail para los admins (alertasMailService): hasta 4 mails y cada alerta se prende o apaga.
const GRUPOS_ALERTAS = [
  { titulo: 'Saldo de IA', icono: 'wallet', alertas: [
    ['saldoBajo', d => `Baja de US$ ${d.avisoUsd}`],
    ['saldoAgotado', () => 'Llega a US$ 0'],
    ['botCortado', () => 'El bot deja de responder por falta de saldo'],
    ['recargaAcreditada', () => 'Se acredita una recarga'],
  ] },
  { titulo: 'Reportes de ventas', icono: 'barChart', alertas: [
    ['reporteSemanal', () => 'Reporte semanal (los lunes a la mañana)'],
    ['reporteMensual', () => 'Reporte mensual (el día 1 de cada mes)'],
  ], ayuda: 'Cuánto facturaste, cuánto vendió tu asistente y cómo te fue contra las semanas o meses anteriores.' },
];
const clavesAlertas = GRUPOS_ALERTAS.flatMap(g => g.alertas.map(([k]) => k));
const formaAlertas = d => ({
  mails: Array.from({ length: d.maximoMails || 4 }, (_, i) => d.mails?.[i] || ''),
  ...Object.fromEntries(clavesAlertas.map(k => [k, Boolean(d[k])])),
});

function AlertasMail({ clienteId }) {
  const { data, error, reload } = useApi(`/clientes/${clienteId}/negocio/alertas-mail`);
  const [valor, setValor] = useState(null);
  const [guardado, setGuardado] = useState(null);
  const [ocupado, setOcupado] = useState('');
  const avisar = useAvisar();

  useEffect(() => {
    if (!data) return;
    setValor(formaAlertas(data));
    setGuardado(formaAlertas(data));
  }, [data]);

  if (error && !data) return <ErrorCarga error={error} onReintentar={reload} compacto />;
  if (!data || !valor) return <div className="card editor-card"><span className="skeleton" style={{ width: '60%' }} /></div>;

  const sucio = JSON.stringify(valor) !== JSON.stringify(guardado);
  const cambiarMail = (i, mail) => setValor(v => ({ ...v, mails: v.mails.map((m, j) => (j === i ? mail : m)) }));

  const guardar = async (e) => {
    e.preventDefault();
    setOcupado('guardar');
    try {
      const body = { ...valor, mails: valor.mails.map(m => m.trim()).filter(Boolean) };
      const r = await api(`/clientes/${clienteId}/negocio/alertas-mail`, { method: 'PUT', body });
      avisar(r);
      const nuevo = { ...valor, mails: valor.mails.map((_, i) => r.mails[i] || '') };
      setValor(nuevo);
      setGuardado(nuevo);
    } catch (err) { avisar(err); }
    setOcupado('');
  };

  const probar = async () => {
    setOcupado('probar');
    try {
      avisar(await api(`/clientes/${clienteId}/negocio/alertas-mail/probar`, { method: 'POST' }));
    } catch (err) { avisar(err); }
    setOcupado('');
  };

  return (
    <form className="card alertas-card" onSubmit={guardar}>
      <p className="alertas-ayuda">Avisos importantes para los administradores: el saldo de la IA y cómo vienen las ventas. Hasta {valor.mails.length} mails.</p>
      {data.externo && <p className="alertas-nota">Este negocio usa su propio sistema: estas alertas las manda ese sistema con su cuenta de mail.</p>}
      <div className="alertas-mail-lista">
        {valor.mails.map((m, i) => (
          <input key={i} type="email" value={m} onChange={e => cambiarMail(i, e.target.value)} maxLength={200}
                 placeholder={i === 0 ? 'nombre@gmail.com' : 'Opcional'} aria-label={`Mail ${i + 1}`} />
        ))}
      </div>
      <div className="alertas-mail-grupos">
        {GRUPOS_ALERTAS.map(g => (
          <div key={g.titulo} className="alertas-mail-grupo">
            <strong><Icon name={g.icono} /> {g.titulo}</strong>
            {g.alertas.map(([k, etiqueta]) => (
              <label key={k} className="meta-check">
                <input type="checkbox" checked={valor[k]} onChange={e => setValor(v => ({ ...v, [k]: e.target.checked }))} />
                <span>{etiqueta(data)}</span>
              </label>
            ))}
            {g.ayuda && <p className="alertas-nota">{g.ayuda}</p>}
          </div>
        ))}
      </div>
      <div className="alertas-mail-acciones">
        <button type="button" className="btn btn-outline" onClick={probar} disabled={Boolean(ocupado) || sucio || !guardado.mails.some(Boolean)}
                title={sucio ? 'Guardá los cambios primero' : 'Te manda ya el reporte de la semana pasada'}>
          <Icon name="send" /> {ocupado === 'probar' ? 'Enviando…' : 'Mandar un reporte de prueba'}
        </button>
        <button type="submit" className="btn btn-primary" disabled={Boolean(ocupado) || !sucio}>
          <Icon name="save" /> {ocupado === 'guardar' ? 'Guardando…' : 'Guardar'}
        </button>
      </div>
    </form>
  );
}

function EditorContexto({ clienteId, inicial }) {
  const [texto, setTexto] = useState(inicial);
  const [guardado, setGuardado] = useState(inicial);
  const [guardando, setGuardando] = useState(false);
  const area = useRef(null);
  const avisar = useAvisar();
  const confirmar = useConfirm();
  const sucio = texto !== guardado;

  // Cambios sin guardar: avisa al cerrar la pestaña o al ir a otra página.
  useEffect(() => {
    const alSalir = e => { if (sucio) e.preventDefault(); };
    window.addEventListener('beforeunload', alSalir);
    return () => window.removeEventListener('beforeunload', alSalir);
  }, [sucio]);
  const blocker = useBlocker(({ currentLocation, nextLocation }) => sucio && currentLocation.pathname !== nextLocation.pathname);
  useEffect(() => {
    if (blocker.state !== 'blocked') return;
    confirmar({
      titulo: '¿Salir sin guardar?',
      mensaje: 'Hiciste cambios en lo que el bot sabe de tu negocio y no los guardaste.',
      boton: 'Salir sin guardar',
    }).then(ok => (ok ? blocker.proceed() : blocker.reset()));
  }, [blocker, confirmar]);

  const agregar = (plantilla) => {
    const base = texto.replace(/\s+$/, '');
    const nuevo = (base ? base + '\n' : '') + plantilla;
    setTexto(nuevo);
    requestAnimationFrame(() => {
      const el = area.current;
      if (!el) return;
      el.focus();
      el.setSelectionRange(nuevo.length, nuevo.length);
      el.scrollTop = el.scrollHeight;
    });
  };

  const guardar = async (e) => {
    e.preventDefault();
    setGuardando(true);
    try {
      avisar(await api(`/clientes/${clienteId}/negocio`, { method: 'PUT', body: { contextoNegocio: texto } }));
      setGuardado(texto);
    } catch (err) { avisar(err); }
    setGuardando(false);
  };

  return (
    <div className="negocio-layout">
      <div className="card editor-card">
        <form onSubmit={guardar}>
          <textarea
            ref={area}
            rows={16}
            maxLength={8000}
            value={texto}
            onChange={e => setTexto(e.target.value)}
            onKeyDown={e => { if ((e.ctrlKey || e.metaKey) && e.key === 's') { e.preventDefault(); if (sucio) guardar(e); } }}
            placeholder="Ej: Somos un almacén de barrio en Palermo. Atendemos de lunes a sábado de 8 a 21 hs. Hacemos envíos en el día dentro de 20 cuadras. Aceptamos efectivo, transferencia y Mercado Pago. Hablá cercano y con buena onda."
          />
          <div className="editor-footer">
            <span className={`editor-estado ${sucio ? 'is-dirty' : ''}`}>
              {texto.length} caracteres · el bot lo lee antes de cada respuesta
            </span>
            <button type="submit" className="btn btn-primary" disabled={guardando || !sucio}><Icon name="save" /> {guardando ? 'Guardando…' : 'Guardar'}</button>
          </div>
        </form>
      </div>

      <div className="card negocio-tips">
        <div className="negocio-tips-header"><Icon name="sparkles" /> Tocá para agregar</div>
        <p>Cuanto más le cuentes, mejor responde. Tocá una idea y completala.</p>
        <div className="tips">
          {IDEAS.map(([label, plantilla]) => (
            <button key={label} type="button" onClick={() => agregar(plantilla)}>{label}</button>
          ))}
        </div>
      </div>
    </div>
  );
}
