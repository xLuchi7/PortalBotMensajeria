import { useState } from 'react';
import SelectorEstado from './SelectorEstado.jsx';
import { useAvisar } from './Toasts.jsx';
import { api } from '../lib/api.js';

// Estados que se pueden elegir a mano (mismas claves que ESTADOS en chatService).
const OPCIONES = [
  { valor: 'reclamo', label: 'Reclamo Abierto', clase: 'badge-danger', tono: 'rojo', icono: 'alertTriangle', ayuda: 'Tiene un problema o reclamo sin resolver.' },
  { valor: 'compro', label: 'Compró', clase: 'badge-success', tono: 'verde', icono: 'checkCircle', ayuda: 'Ya compró (con el link del bot o por otro lado).' },
  { valor: 'pedido', label: 'Link Enviado', clase: 'badge-link', tono: 'oro', icono: 'link', ayuda: 'Le mandaron el link de compra y todavía no compró.' },
  { valor: 'intencion', label: 'Intención De Compra', clase: 'badge-info', tono: 'celeste', icono: 'shoppingCart', ayuda: 'Consultó productos que tenés y puede comprar.' },
  { valor: 'consulta', label: 'Solo Consulta', clase: 'badge-neutral', tono: 'gris', icono: 'message', ayuda: 'Preguntó algo, sin intención de compra por ahora.' },
];
const HUMANO = { label: 'Humano Solicitado', tono: 'rojo', icono: 'user' };

// El estado del chat, arriba de la conversación: la misma píldora que se ve en la
// lista, que se despliega para elegirlo a mano o volver al automático (el que
// calcula el sistema con links de compra, reclamos y consultas).
export default function EstadoChat({ base, chat, setChat, onCambio, soloVer = false }) {
  const avisar = useAvisar();
  const [guardando, setGuardando] = useState(false);
  const manual = chat.estadoManual || '';
  const auto = chat.estadoAutoInfo;

  const opciones = [
    {
      valor: 'auto', label: 'Automático', tono: 'oro', icono: 'refresh',
      ayuda: `Lo decide el sistema según la conversación${auto ? `. Hoy: ${auto.label}` : ''}.`,
    },
    ...OPCIONES.map((o, i) => ({ ...o, separado: i === 0 })),
  ];

  // La píldora muestra lo que se ve en la lista (Humano Solicitado tapa todo).
  const mostrar = chat.estado === 'revision'
    ? HUMANO
    : OPCIONES.find(o => o.valor === chat.estado) || { label: chat.estadoInfo.label, tono: 'gris', icono: 'message' };

  const titulo = chat.estado === 'revision'
    ? 'Pidió hablar con una persona. Tocá para cambiar el estado del chat'
    : manual
      ? `Elegido a mano${chat.estadoManualPor ? ` por ${chat.estadoManualPor}` : ''}. Tocá para cambiarlo`
      : 'Estado automático. Tocá para cambiarlo a mano';

  const cambiar = async (elegido) => {
    if (elegido === (manual || 'auto')) return;
    setGuardando(true);
    try {
      const r = await api(`${base}/estado`, { method: 'POST', body: { estado: elegido } });
      avisar(r);
      // La conversación y la bandeja se vuelven a pedir (badge, filtros y contadores).
      setChat(c => {
        if (c.revisionHumana) return { ...c, estadoManual: r.estado };
        const o = OPCIONES.find(x => x.valor === r.estado);
        return {
          ...c,
          estadoManual: r.estado,
          estado: o ? o.valor : c.estadoAuto,
          estadoInfo: o ? { label: o.label, clase: o.clase } : c.estadoAutoInfo,
        };
      });
      onCambio();
    } catch (err) { avisar(err); }
    setGuardando(false);
  };

  return (
    <SelectorEstado
      className={`selector-estado-chico ${manual ? 'is-manual' : ''}`}
      opciones={opciones}
      valor={manual || 'auto'}
      mostrar={mostrar}
      onCambiar={cambiar}
      etiqueta="Estado del chat"
      titulo={titulo}
      alinear="izq"
      deshabilitado={guardando || soloVer}
      pie={chat.revisionHumana
        ? 'Mientras espere a una persona se va a seguir viendo como Humano Solicitado.'
        : 'Se usa para los filtros y contadores. Elegido a mano queda fijo hasta que vuelvas a Automático.'}
    />
  );
}
