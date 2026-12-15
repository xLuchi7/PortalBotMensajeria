import Icon from './Icon.jsx';

// Cómo le llega una plantilla al cliente en WhatsApp: la burbuja con el formato de
// WhatsApp (*negrita*, _cursiva_, ~tachado~, ```mono```), los datos {{n}} con su
// ejemplo resaltado y los botones pegados abajo. Lo usan /plantillas y su asistente.

const REGLAS = [
  { tipo: 'var', re: /\{\{(\d+)\}\}/ },
  { tipo: 'code', re: /```([^`]+?)```/ },
  { tipo: 'strong', re: /(?<![\p{L}\p{N}*])\*(?=\S)([^*\n]*?\S)\*(?![\p{L}\p{N}*])/u },
  { tipo: 'em', re: /(?<![\p{L}\p{N}_])_(?=\S)([^_\n]*?\S)_(?![\p{L}\p{N}_])/u },
  { tipo: 's', re: /(?<![\p{L}\p{N}~])~(?=\S)([^~\n]*?\S)~(?![\p{L}\p{N}~])/u },
];

function partir(texto, ejemplos, etiquetas, clave) {
  const out = [];
  let resto = texto;
  let i = 0;
  while (resto) {
    let mejor = null;
    for (const r of REGLAS) {
      const m = r.re.exec(resto);
      if (m && (!mejor || m.index < mejor.m.index)) mejor = { m, r };
    }
    if (!mejor) { out.push(resto); break; }
    const { m, r } = mejor;
    if (m.index) out.push(resto.slice(0, m.index));
    const k = `${clave}.${i++}`;
    if (r.tipo === 'var') {
      const n = Number(m[1]);
      const ejemplo = ejemplos?.[n - 1];
      const etiqueta = etiquetas?.[n - 1] || `Dato ${n}`;
      out.push(
        <mark key={k} className={`wsp-dato ${ejemplo ? '' : 'is-vacio'}`} title={ejemplo ? `${etiqueta}: se reemplaza al mandar` : etiqueta}>
          {ejemplo || `{{${n}}}`}
        </mark>,
      );
    } else {
      const Tag = r.tipo;
      out.push(<Tag key={k}>{partir(m[1], ejemplos, etiquetas, k)}</Tag>);
    }
    resto = resto.slice(m.index + m[0].length);
  }
  return out;
}

export function TextoWhatsApp({ texto, ejemplos, etiquetas }) {
  return <>{partir(String(texto || ''), ejemplos, etiquetas, 't')}</>;
}

const ICONO_BOTON = { QUICK_REPLY: 'cornerDownLeft', URL: 'externalLink', FLOW: 'list', PHONE_NUMBER: 'phone', COPY_CODE: 'copy' };

// Burbuja de un mensaje recibido. vacio = lo que se ve si todavía no hay texto.
export function Burbuja({ p, ejemplos, etiquetas, vacio = 'Tu mensaje va a aparecer acá', hora = '10:24', compacta = false }) {
  const botones = (p.botones || []).filter(b => String(b.texto || '').trim());
  const media = p.formatoEncabezado && p.formatoEncabezado !== 'TEXT';
  return (
    <div className={`wsp-msj ${compacta ? 'is-compacta' : ''}`}>
      <div className="wsp-burbuja">
        {media && (
          <div className="wsp-media"><Icon name={p.formatoEncabezado === 'IMAGE' ? 'image' : p.formatoEncabezado === 'VIDEO' ? 'camera' : 'file'} /></div>
        )}
        {p.encabezado && <strong className="wsp-titulo">{p.encabezado}</strong>}
        {String(p.cuerpo || '').trim()
          ? <p className="wsp-cuerpo"><TextoWhatsApp texto={p.cuerpo} ejemplos={ejemplos ?? p.ejemplos} etiquetas={etiquetas} /></p>
          : <p className="wsp-cuerpo is-vacio">{vacio}</p>}
        <span className="wsp-pie-fila">
          {p.pie ? <small className="wsp-pie">{p.pie}</small> : <span />}
          <small className="wsp-hora">{hora}</small>
        </span>
      </div>
      {botones.length > 0 && (
        <div className="wsp-botones">
          {botones.map((b, i) => <span key={i}><Icon name={ICONO_BOTON[b.tipo] || 'cornerDownLeft'} />{b.texto}</span>)}
        </div>
      )}
    </div>
  );
}

// Un teléfono con la barra del chat del negocio, para la vista previa grande.
// encima: lo que se abre sobre el chat (la hoja de un formulario).
export function Telefono({ negocio, children, encima = null }) {
  const nombre = negocio || 'Tu negocio';
  return (
    <div className={`wsp-tel ${encima ? 'con-hoja' : ''}`}>
      <div className="wsp-tel-barra">
        <Icon name="arrowLeft" />
        <span className="wsp-tel-avatar" aria-hidden="true">{nombre.trim()[0]?.toUpperCase()}</span>
        <span className="wsp-tel-nombre">
          <strong>{nombre} <Icon name="checkCircle" /></strong>
          <small>Cuenta de empresa</small>
        </span>
      </div>
      <div className="wsp-tel-chat">
        <span className="wsp-tel-dia">Hoy</span>
        {children}
      </div>
      {encima}
    </div>
  );
}
