import Icon from './Icon.jsx';
import { DIRECCION } from '../lib/asistentesIA.jsx';

// Dibujo de la pantalla de cada paso para conectar una IA (modal de
// AsistentesIAConexion): una ventana con la forma de esa pantalla y lo que hay que
// tocar resaltado con un anillo y el cursor. No es una foto: los textos salen de
// `captura` en lib/asistentesIA.jsx, así se corrigen sin sacar capturas nuevas.
//
// Tipos: conectar (este portal), menu (botón + opciones), form (los campos donde se
// pega la dirección), permitir (la pantalla /autorizar) y usar (el chat de la IA).

function Toque({ children, className = '' }) {
  return (
    <span className={`captura-toque ${className}`.trim()}>
      {children}
      <Icon name="mousePointer" className="captura-cursor" />
    </span>
  );
}

function Lineas({ n = 3 }) {
  return <span className="captura-lineas">{Array.from({ length: n }, (_, i) => <i key={i} />)}</span>;
}

function Conectar({ asistente }) {
  return (
    <div className="captura-conectar">
      <span className="captura-titulo"><Icon name="sparkles" /> Asistentes de IA</span>
      <Lineas n={2} />
      <Toque><span className="captura-boton is-lleno"><Icon name="externalLink" /> {asistente.abrir ? `Conectar ${asistente.nombre}` : 'Copiar dirección'}</span></Toque>
      <span className="captura-toast"><Icon name="check" /> Dirección copiada</span>
    </div>
  );
}

function Menu({ c }) {
  const conOpciones = Array.isArray(c.opciones) && c.opciones.length > 0;
  return (
    <div className="captura-menu">
      <div className="captura-cabeza">
        <span className="captura-titulo">{c.titulo}</span>
        {conOpciones
          ? <span className="captura-boton is-marcado">{c.boton} <Icon name="chevronDown" /></span>
          : <Toque><span className="captura-boton is-lleno">{c.boton}</span></Toque>}
      </div>
      {conOpciones && (
        <span className="captura-opciones">
          {c.opciones.map((o, i) => (i === c.elegida
            ? <Toque key={o}><span className="captura-opcion is-elegida">{o}</span></Toque>
            : <span key={o} className="captura-opcion">{o}</span>))}
        </span>
      )}
      <span className="captura-filas"><i /><i /><i /></span>
    </div>
  );
}

function Form({ c, url }) {
  return (
    <div className="captura-velo">
      <div className="captura-dialogo">
        <span className="captura-titulo">{c.titulo}</span>
        {c.campos.map(f => (
          <span key={f.label} className="captura-campo">
            <small>{f.label}</small>
            <span className={`captura-input ${f.valor === DIRECCION ? 'is-pegado' : ''}`}>
              {f.valor === DIRECCION ? url : f.valor}
            </span>
          </span>
        ))}
        <span className="captura-acciones">
          <span className="captura-boton">Cancelar</span>
          <Toque><span className="captura-boton is-lleno">{c.boton}</span></Toque>
        </span>
      </div>
    </div>
  );
}

function Permitir({ asistente }) {
  return (
    <div className="captura-permitir">
      <span className="captura-par">
        <span className="captura-ia">{asistente.clave === 'otra' ? <Icon name="plug" /> : asistente.nombre[0]}</span>
        <i />
        <img src="/brand/ryu-dragon-medio.svg" alt="" width="34" height="34" />
      </span>
      <span className="captura-titulo">{asistente.clave === 'otra' ? 'Tu IA' : asistente.nombre} quiere entrar a Ryu Hub</span>
      <small>Con tu usuario y lo que tu perfil permite</small>
      <span className="captura-acciones">
        <span className="captura-boton">Cancelar</span>
        <Toque><span className="captura-boton is-lleno">Permitir</span></Toque>
      </span>
    </div>
  );
}

function Usar({ c }) {
  return (
    <div className="captura-usar">
      <Lineas n={2} />
      {c.menu && (
        <span className="captura-popup">
          <small>{c.menu}</small>
          <Toque><span className="captura-opcion is-elegida"><img src="/brand/ryu-dragon-medio.svg" alt="" width="16" height="16" /> Ryu Hub <span className="captura-switch" /></span></Toque>
        </span>
      )}
      <span className="captura-composer">
        {c.menu ? <span className="captura-mas is-marcado"><Icon name="plus" /></span> : <span className="captura-mas"><Icon name="plus" /></span>}
        <span className="captura-escrito">{c.texto || 'Preguntá lo que quieras'}</span>
        <span className="captura-enviar"><Icon name="arrowUp" /></span>
      </span>
    </div>
  );
}

export default function CapturaIA({ captura: c, asistente, url }) {
  if (!c) return null;
  const host = typeof window !== 'undefined' ? window.location.host : 'ryuhub.net';
  const direccion = c.tipo === 'conectar' ? `${host}/integraciones` : c.tipo === 'permitir' ? `${host}/autorizar` : c.url;
  return (
    <figure className={`captura is-${c.tipo}`} aria-hidden="true">
      <div className="captura-barra">
        <span className="captura-puntos"><i /><i /><i /></span>
        <span className="captura-url"><Icon name="lock" /> {direccion}</span>
      </div>
      <div className="captura-pantalla">
        {c.lado && (
          <span className="captura-lado">
            {c.lado.map((l, i) => <span key={l} className={i === c.ladoActivo ? 'is-activo' : ''}>{l}</span>)}
          </span>
        )}
        <div className="captura-cuerpo">
          {c.tipo === 'conectar' && <Conectar asistente={asistente} />}
          {c.tipo === 'menu' && <Menu c={c} />}
          {c.tipo === 'form' && <Form c={c} url={url} />}
          {c.tipo === 'permitir' && <Permitir asistente={asistente} />}
          {c.tipo === 'usar' && <Usar c={c} />}
        </div>
      </div>
    </figure>
  );
}
