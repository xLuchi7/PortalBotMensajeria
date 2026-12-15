import { Link, useParams } from 'react-router-dom';
import Icon from '../components/Icon.jsx';
import { CargaRyu, ErrorCarga, useTitulo } from '../components/ui.jsx';
import { useApi } from '../lib/api.js';
import { useClienteId } from '../lib/auth.jsx';

// Comprobante para imprimir o guardar en PDF (Imprimir › Guardar como PDF): datos
// del emisor y del comprador, importes, CAE y el QR de ARCA (RG 4892). Al imprimir
// solo sale la hoja (styles.css › "Factura para imprimir").

const pesos = n => `$${Number(n || 0).toLocaleString('es-AR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const dia = f => (f ? new Date(`${String(f).slice(0, 10)}T12:00:00Z`).toLocaleDateString('es-AR', { day: '2-digit', month: '2-digit', year: 'numeric' }) : '');
const cuit = c => (String(c || '').length === 11 ? `${c.slice(0, 2)}-${c.slice(2, 10)}-${c.slice(10)}` : c || '');
const CONCEPTO = { 1: 'Productos', 2: 'Servicios', 3: 'Productos y servicios' };

export default function FacturaImprimir() {
  const { id } = useParams();
  const clienteId = useClienteId();
  const { data, error, reload } = useApi(`/clientes/${clienteId}/facturas/comprobantes/${id}`);
  const c = data?.comprobante;
  useTitulo(c ? `${c.nombre} ${c.numero || ''}` : 'Comprobante');

  if (error && !data) return <ErrorCarga error={error} onReintentar={reload} />;
  if (!c) return <CargaRyu grande texto="Armando el comprobante…" />;
  const esNota = c.tipo === 'NotaDeCredito';

  return (
    <div className="factura-imprimir">
      <div className="factura-imprimir-acciones no-imprimir">
        <Link to="/facturas?ver=emitidas" className="btn btn-outline"><Icon name="arrowLeft" /> Volver</Link>
        <button type="button" className="btn btn-primary" onClick={() => window.print()}><Icon name="printer" /> Imprimir o guardar PDF</button>
      </div>

      <article className="factura-hoja">
        {c.entorno === 'Homologacion' && <div className="factura-hoja-marca">SIN VALIDEZ FISCAL · PRUEBA</div>}
        {c.resultado === 'Anulada' && <div className="factura-hoja-marca is-anulada">ANULADA</div>}
        <header className="factura-hoja-cabeza">
          <div className="factura-hoja-emisor">
            <h1>{c.emisor.razonSocial}</h1>
            <p>CUIT {cuit(c.emisor.cuit)}</p>
            <p>{c.emisor.condicionIva}</p>
          </div>
          <div className="factura-hoja-letra">
            <span>{c.letra}</span>
            <small>Cód. {String(c.codigo).padStart(3, '0')}</small>
          </div>
          <div className="factura-hoja-numero">
            <h2>{esNota ? 'NOTA DE CRÉDITO' : 'FACTURA'}</h2>
            <p><strong>N.º {c.numero}</strong></p>
            <p>Fecha: {dia(c.fecha)}</p>
            {c.asociada && <p>Anula: {c.asociada}</p>}
          </div>
        </header>

        <section className="factura-hoja-receptor">
          <div><span>Señor/es</span><strong>{c.receptor || 'Consumidor Final'}</strong></div>
          <div><span>{c.documento || 'Documento'}</span><strong>{c.docTipo === 99 ? '—' : c.docTipo === 80 ? cuit(c.docNumero) : c.docNumero}</strong></div>
          <div><span>Condición IVA</span><strong>{c.condicionIvaReceptor}</strong></div>
          <div><span>Condición de venta</span><strong>Contado</strong></div>
        </section>

        <table className="factura-hoja-items">
          <thead><tr><th>Descripción</th><th className="col-num">Importe</th></tr></thead>
          <tbody>
            <tr>
              <td>{CONCEPTO[c.concepto] || 'Venta'}{c.ventaNumero ? ` — venta ${c.ventaNumero}` : ''}</td>
              <td className="col-num">{pesos(c.importeIva > 0 ? c.importeNeto : c.importeTotal)}</td>
            </tr>
          </tbody>
        </table>

        <section className="factura-hoja-totales">
          {c.importeIva > 0 && (
            <>
              <div><span>Neto gravado</span><strong>{pesos(c.importeNeto)}</strong></div>
              <div><span>IVA {String(c.alicuotaIva).replace('.', ',')}%</span><strong>{pesos(c.importeIva)}</strong></div>
            </>
          )}
          <div className="is-total"><span>Total</span><strong>{pesos(c.importeTotal)}</strong></div>
        </section>

        <footer className="factura-hoja-pie">
          {c.qrSvg && <div className="factura-hoja-qr" dangerouslySetInnerHTML={{ __html: c.qrSvg }} aria-label="Código QR de ARCA" />}
          <div className="factura-hoja-cae">
            <p><span>CAE</span> <strong>{c.cae || '—'}</strong></p>
            <p><span>Vto. CAE</span> <strong>{dia(c.caeVence)}</strong></p>
            <p className="factura-hoja-arca">Comprobante autorizado por ARCA</p>
          </div>
          <div className="factura-hoja-ryu">
            <img src="/brand/ryu-dragon-medio.svg" alt="" width="16" height="16" /> Powered by <b>Ryu Hub</b>
          </div>
        </footer>
      </article>
    </div>
  );
}
