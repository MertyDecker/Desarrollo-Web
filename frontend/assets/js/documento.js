// Visor de documentos imprimibles (boleta y orden de despacho).
// El documento es una ruta protegida: se pide con el token en la cabecera y se
// muestra en un iframe aislado (sin scripts). Así el token nunca va en la URL.
import { api } from './api.js';
import { escapar } from './ui.js';

export async function abrirDocumento(ruta, titulo) {
  const html = await api('GET', ruta, { crudo: true });
  let d = document.querySelector('dialog.documento');
  if (!d) {
    d = document.createElement('dialog');
    d.className = 'documento';
    document.body.appendChild(d);
  }
  d.innerHTML = `<div class="barra"><button class="btn btn-secundario btn-chico" data-imprimir>Imprimir</button><button class="btn btn-primario btn-chico" data-cerrar>Cerrar</button></div>
    <iframe title="${escapar(titulo)}" sandbox="allow-same-origin allow-modals"></iframe>`;
  const marco = d.querySelector('iframe');
  // El documento trae su propio botón "Imprimir" con script; aquí no se ejecutan scripts,
  // así que se oculta y se usa el botón de la barra.
  marco.srcdoc = `<style>button{display:none!important}</style>${String(html)}`;
  d.querySelector('[data-cerrar]').addEventListener('click', () => d.close());
  d.querySelector('[data-imprimir]').addEventListener('click', () => marco.contentWindow.print());
  d.showModal();
}
