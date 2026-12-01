'use strict';

const fs = require('node:fs');

/**
 * Envío de la boleta digital por correo (RF8).
 * En el entorno local no hay proveedor de correo: el adaptador "dev" registra
 * el envío en el log con la marca [CORREO-SIMULADO] y, si se configura
 * MAIL_OUTBOX_FILE, lo deja en una bandeja de archivo. Un proveedor real se
 * conecta implementando la misma función.
 */
function crearMailer({ adaptador = 'dev', logger = console, bandeja = process.env.MAIL_OUTBOX_FILE } = {}) {
  if (adaptador !== 'dev') throw new Error(`Adaptador de correo no soportado: ${adaptador}`);
  return {
    async enviarBoleta(correo, boleta, pedido) {
      const linea = `[CORREO-SIMULADO] Para ${correo}: boleta electrónica N° ${boleta.folio} del pedido ${pedido.id} por $${boleta.total} (neto $${boleta.neto}, IVA $${boleta.iva}).`;
      logger.info(linea);
      if (bandeja) fs.appendFileSync(bandeja, `${new Date().toISOString()} ${correo} BOLETA-${boleta.folio}\n`);
    }
  };
}

module.exports = { crearMailer };
