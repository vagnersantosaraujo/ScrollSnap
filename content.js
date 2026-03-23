/**
 * content.js — ScrollSnap Content Script
 *
 * Responsabilidades:
 *  1. Informar dimensões da página ao background
 *  2. Rolar a página para posições específicas
 *  3. Ocultar/exibir scrollbar durante a captura
 *  4. Costurar os fragmentos PNG num único Canvas e retornar dataUrl
 */

/**
 * Aguarda o próximo frame de animação do browser.
 * @returns {Promise<void>}
 */
const waitForFrame = () =>
  new Promise((resolve) => requestAnimationFrame(() => resolve()));

/**
 * Aguarda um tempo em ms.
 * @param {number} ms
 * @returns {Promise<void>}
 */
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * Carrega uma imagem a partir de um dataUrl e retorna o HTMLImageElement.
 * @param {string} dataUrl
 * @returns {Promise<HTMLImageElement>}
 */
function loadImage(dataUrl) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = (e) => reject(new Error(`Falha ao carregar fragmento: ${e}`));
    img.src = dataUrl;
  });
}

// ─── Manipulação de Elementos Fixos/Sticky ────────────────────────────────────

let frozenElements = [];

/**
 * Identifica e altera temporariamente elementos fixed/sticky para que não se repitam.
 * É essencial que isso seja chamado quando a página está no topo (scrollY = 0).
 */
function freezeFixedElements() {
  const all = document.querySelectorAll("*");
  frozenElements = [];

  for (const el of all) {
    const style = window.getComputedStyle(el);
    const position = style.getPropertyValue("position");

    if (position === "fixed" || position === "sticky") {
      const rect = el.getBoundingClientRect();
      
      frozenElements.push({
        element: el,
        originalPosition: el.style.position,
        originalDisplay: el.style.display,
      });

      if (position === "fixed") {
        // Lógica Clean Capture:
        // Se estiver no topo (header) e for largo o suficiente, mantemos como absolute.
        // Se for lateral, inferior ou pequeno (banners/widgets), ocultamos para não cobrir o conteúdo.
        const isHeader = rect.top < 100 && rect.height < 300 && rect.width > window.innerWidth * 0.5;
        
        if (isHeader) {
          el.style.setProperty("position", "absolute", "important");
        } else {
          el.style.setProperty("display", "none", "important");
        }
      } else if (position === "sticky") {
        // Sticky geralmente é um sub-header ou elemento de contexto; tornamos relativo.
        el.style.setProperty("position", "relative", "important");
      }
    }
  }
}

/**
 * Restaura o posicionamento e visibilidade original dos elementos.
 */
function unfreezeFixedElements() {
  for (const item of frozenElements) {
    item.element.style.position = item.originalPosition;
    item.element.style.display = item.originalDisplay;
  }
  frozenElements = [];
}

// ─── Manipulação de Scrollbar ─────────────────────────────────────────────────

let originalOverflow = "";

function hideScrollbar() {
  originalOverflow = document.documentElement.style.overflow;
  document.documentElement.style.overflow = "hidden";
}

function showScrollbar() {
  document.documentElement.style.overflow = originalOverflow;
}

// ─── Manipulação de HUD (Heads-Up Display) ────────────────────────────────────
 
 let hudContainer = null;
 let hudShadow = null;
 
 /**
  * Cria e injeta o HUD de progresso na página usando Shadow DOM.
  */
 function createHUD() {
   if (hudContainer) return;
 
   hudContainer = document.createElement("div");
   hudContainer.id = "scrollsnap-hud-container";
   
   // Estilos básicos do host para garantir que ele fique flutuando
   Object.assign(hudContainer.style, {
     position: "fixed",
     top: "24px",
     left: "50%",
     transform: "translateX(-50%)",
     zIndex: "2147483647",
     pointerEvents: "none",
     fontFamily: "'Roboto', system-ui, sans-serif"
   });
 
   hudShadow = hudContainer.attachShadow({ mode: "closed" });
 
   const style = document.createElement("style");
   style.textContent = `
     :host {
       --primary: #1A73E8;
       --on-primary: #FFFFFF;
       --surface: #FFFFFF;
       --error: #B00020;
       --outline: #DADCE0;
       --shadow: 0 4px 12px rgba(0,0,0,0.15);
     }
     .hud-card {
       background: var(--surface);
       color: #202124;
       padding: 16px 20px;
       border-radius: 12px;
       box-shadow: var(--shadow);
       min-width: 300px;
       display: flex;
       flex-direction: column;
       gap: 12px;
       pointer-events: auto;
       border: 1px solid var(--outline);
       animation: slideDown 0.3s cubic-bezier(0.2, 0, 0, 1);
     }
     @keyframes slideDown {
       from { transform: translateY(-20px); opacity: 0; }
       to   { transform: translateY(0); opacity: 1; }
     }
     .hud-header {
       display: flex;
       align-items: center;
       gap: 10px;
       font-weight: 700;
       font-size: 14px;
       color: var(--primary);
     }
     .progress-bar {
       width: 100%;
       height: 6px;
       background: #E8F0FE;
       border-radius: 3px;
       overflow: hidden;
     }
     .progress-fill {
       height: 100%;
       width: 0%;
       background: var(--primary);
       transition: width 0.3s ease;
     }
     .hud-label {
       font-size: 12px;
       color: #5F6368;
       text-align: center;
     }
     .error-box {
       display: none;
       background: #FDECEA;
       color: var(--error);
       padding: 10px;
       border-radius: 8px;
       font-size: 12px;
       margin-top: 4px;
     }
     .btn-close {
       margin-top: 8px;
       background: var(--primary);
       color: white;
       border: none;
       padding: 8px;
       border-radius: 20px;
       cursor: pointer;
       font-size: 12px;
       font-weight: 500;
     }
   `;
 
   const card = document.createElement("div");
   card.className = "hud-card";
   card.innerHTML = `
     <div class="hud-header">
       <span style="font-size: 18px">📸</span>
       <span>ScrollSnap — Capturando</span>
     </div>
     <div class="progress-bar">
       <div class="progress-fill" id="fill"></div>
     </div>
     <div class="hud-label" id="label">Iniciando captura...</div>
     <div class="error-box" id="error"></div>
     <button class="btn-close" id="close" style="display: none">Fechar</button>
   `;
 
   hudShadow.appendChild(style);
   hudShadow.appendChild(card);
   document.body.appendChild(hudContainer);
 
   hudShadow.getElementById("close").onclick = () => hideHUD();
 }
 
 function updateHUD(percent, status) {
   createHUD();
   const fill = hudShadow.getElementById("fill");
   const label = hudShadow.getElementById("label");
   fill.style.width = `${percent}%`;
   if (status) label.textContent = status;
 }
 
 function showHUDError(msg) {
   createHUD();
   const error = hudShadow.getElementById("error");
   const label = hudShadow.getElementById("label");
   const close = hudShadow.getElementById("close");
   const bar = hudShadow.querySelector(".progress-bar");
 
   error.textContent = msg;
   error.style.display = "block";
   label.style.display = "none";
   bar.style.display = "none";
   close.style.display = "block";
 }
 
 function hideHUD() {
   if (hudContainer) {
     hudContainer.remove();
     hudContainer = null;
     hudShadow = null;
   }
 }
 
 async function setHUDVisibility(visible) {
   if (hudContainer) {
     hudContainer.style.display = visible ? "block" : "none";
     // Se estiver escondendo, aguarda dois frames para garantir que o Chrome 
     // aplicou a mudança visual antes de prosseguir com a captura.
     if (!visible) {
       return new Promise(resolve => {
         requestAnimationFrame(() => {
           requestAnimationFrame(resolve);
         });
       });
     }
   }
 }
 
 // ─── Costura dos Fragmentos ───────────────────────────────────────────────────

/**
 * Costura os fragmentos capturados num único canvas e retorna dataUrl PNG.
 *
 * Cada fragmento captura o viewport inteiro, mas apenas a fatia correspondente
 * ao intervalo [scrollY, scrollY + fragmentHeight] é desenhada, eliminando
 * sobreposições causadas pelo scroll não exato em páginas com conteúdo fixo.
 *
 * @param {object[]} fragments
 * @param {number} totalHeight
 * @param {number} viewportWidth
 * @param {number} devicePixelRatio
 * @returns {Promise<string>} dataUrl
 */
async function stitchFragments(fragments, totalHeight, viewportWidth, devicePixelRatio) {
  const dpr = devicePixelRatio || 1;

  const canvas = document.createElement("canvas");
  canvas.width = Math.round(viewportWidth * dpr);
  canvas.height = Math.round(totalHeight * dpr);

  const ctx = canvas.getContext("2d");

  for (const fragment of fragments) {
    const img = await loadImage(fragment.dataUrl);

    // A porção que nos interessa neste fragmento começa no topo da imagem
    // pois o browser captura o viewport exatamente a partir de scrollY.
    // Precisamos compensar quando a página não rolou exatamente pelo stepSize
    // (ex.: no último fragmento ou em páginas com scroll limitado).
    const srcY = 0;
    const srcHeight = Math.round(fragment.fragmentHeight * dpr);
    const destY = Math.round(fragment.scrollY * dpr);

    ctx.drawImage(
      img,
      0, srcY,                        // origem no fragmento
      img.width, srcHeight,           // dimensão do recorte
      0, destY,                       // destino no canvas final
      canvas.width, srcHeight         // dimensão no canvas final
    );
  }

  return canvas.toDataURL("image/png");
}

// ─── Listener de Mensagens ────────────────────────────────────────────────────

chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  switch (message.action) {
    case "GET_PAGE_INFO": {
      sendResponse({
        totalHeight: document.documentElement.scrollHeight,
        viewportHeight: window.innerHeight,
        viewportWidth: document.documentElement.clientWidth,
        devicePixelRatio: window.devicePixelRatio || 1,
      });
      return false;
    }

    case "SCROLL_TO": {
      (async () => {
        window.scrollTo({ top: message.y, behavior: "instant" });
        // Aguarda dois frames + 150ms para lazy-load e animações.
        await waitForFrame();
        await waitForFrame();
        await sleep(150);
        sendResponse({ ok: true, y: window.scrollY });
      })();
      return true; // Assíncrono
    }

    case "FREEZE_FIXED": {
      freezeFixedElements();
      sendResponse({ ok: true });
      return false;
    }
 
    case "UNFREEZE_FIXED": {
      unfreezeFixedElements();
      sendResponse({ ok: true });
      return false;
    }
 
    case "HIDE_SCROLLBAR": {
      hideScrollbar();
      sendResponse({ ok: true });
      return false;
    }

    case "SHOW_SCROLLBAR": {
      showScrollbar();
      sendResponse({ ok: true });
      return false;
    }

    case "STITCH": {
      (async () => {
        try {
          const dataUrl = await stitchFragments(
            message.fragments,
            message.totalHeight,
            message.viewportWidth,
            message.devicePixelRatio
          );
          sendResponse({ ok: true, dataUrl });
        } catch (error) {
          sendResponse({ ok: false, error: error.message });
        }
      })();
      return true; // Assíncrono
    }

    case "UPDATE_HUD": {
      updateHUD(message.percent, message.status);
      sendResponse({ ok: true });
      return false;
    }

    case "SHOW_ERROR_HUD": {
      showHUDError(message.error);
      sendResponse({ ok: true });
      return false;
    }

    case "HIDE_HUD": {
      hideHUD();
      sendResponse({ ok: true });
      return false;
    }

    case "SET_HUD_VISIBILITY": {
      (async () => {
        await setHUDVisibility(message.visible);
        sendResponse({ ok: true });
      })();
      return true; // Assíncrono
    }

    default:
      return false;
  }
});
