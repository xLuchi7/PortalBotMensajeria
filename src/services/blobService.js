// Archivos de los chats (MensajeAdjuntos.blobRuta) en Azure Blob Storage, contenedor
// privado. Los sube el bot; acá solo se arma un link SAS de lectura corto (igual que AguirreSRL).
const {
  BlobServiceClient, BlobSASPermissions, SASProtocol, generateBlobSASQueryParameters,
} = require('@azure/storage-blob');
const config = require('../config');

let contenedor = null;
function obtenerContenedor() {
  if (!contenedor) {
    if (!config.adjuntos.blobConexion) return null;
    contenedor = BlobServiceClient.fromConnectionString(config.adjuntos.blobConexion)
      .getContainerClient(config.adjuntos.blobContenedor);
  }
  return contenedor;
}

// El vencimiento se redondea a la hora: el mismo archivo da el mismo link durante esa
// hora y el navegador lo cachea. null = falta AZURE_STORAGE_CONNECTION_STRING.
function linkLectura(ruta, contentType, contentDisposition) {
  const cont = obtenerContenedor();
  if (!cont) return null;
  const hora = new Date();
  hora.setUTCMinutes(0, 0, 0);
  const sas = generateBlobSASQueryParameters({
    containerName: cont.containerName,
    blobName: ruta,
    permissions: BlobSASPermissions.parse('r'),
    startsOn: new Date(hora.getTime() - 5 * 60000),
    expiresOn: new Date(hora.getTime() + 3 * 3600000),
    protocol: SASProtocol.Https,
    contentType,
    contentDisposition,
  }, cont.credential);
  return `${cont.getBlobClient(ruta).url}?${sas.toString()}`;
}

module.exports = { linkLectura };
