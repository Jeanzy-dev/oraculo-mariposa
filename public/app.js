(() => {
  'use strict';

  const MAX_DECISION_LENGTH = 250;
  const DEFAULT_TONE = 'comedia-absurda';
  const STAGE_KEYS = ['inmediato', 'horas_24', 'ano_1', 'anos_10'];

  const STAGE_META = [
    { key: 'inmediato', index: '01', time: 'INMEDIATO', title: 'El Detonante', isFinale: false },
    { key: 'horas_24', index: '02', time: '24 HORAS', title: 'La Reacción en Cadena', isFinale: false },
    { key: 'ano_1', index: '03', time: 'AÑO 1', title: 'Escala Global', isFinale: false },
    { key: 'anos_10', index: '✦', time: 'AÑO 10', title: 'El Desenlace Final', isFinale: true }
  ];

  const TONE_META = {
    'dramatico-apocaliptico': {
      label: 'Dramático Apocalíptico',
      titlePrefix: 'El Presagio de',
      fallbackTitle: 'Crónica del Colapso Inevitable'
    },
    'comedia-absurda': {
      label: 'Comedia Absurda',
      titlePrefix: 'La Insólita Crónica de',
      fallbackTitle: 'Crónica de un Caos Absurdo'
    },
    'ciencia-ficcion-futurista': {
      label: 'Ciencia Ficción Futurista',
      titlePrefix: 'La Singularidad de',
      fallbackTitle: 'Archivo Causal del Año 2036'
    }
  };

  // Referencias del DOM
  const querySection = document.getElementById('query-section');
  const form = document.getElementById('oracle-form');
  const decisionInput = document.getElementById('decision-input');
  const charCount = document.getElementById('char-count');
  const charCounter = document.querySelector('.char-counter');
  const exampleChips = document.querySelectorAll('.example-chip[data-example]');
  const toneRadios = document.querySelectorAll('input[name="tone"]');
  const formError = document.getElementById('form-error');
  const submitBtn = document.getElementById('submit-btn');
  const submitBtnLabel = submitBtn?.querySelector('.btn-label');

  const loadingState = document.getElementById('loading-state');
  const resultCard = document.getElementById('result-card');
  const resultToneBadge = document.getElementById('result-tone-badge');
  const prophecyTitle = document.getElementById('prophecy-title');
  const prophecySeedText = document.getElementById('prophecy-seed-text');

  const stageElements = {
    inmediato: document.querySelector('[data-stage-text="inmediato"]'),
    horas_24: document.querySelector('[data-stage-text="horas_24"]'),
    ano_1: document.querySelector('[data-stage-text="ano_1"]'),
    anos_10: document.querySelector('[data-stage-text="anos_10"]')
  };

  const shareBtn = document.getElementById('share-btn');
  const resetBtn = document.getElementById('reset-btn');
  const shareFeedback = document.getElementById('share-feedback');

  // Modal de tarjeta descargable
  const shareModal = document.getElementById('share-modal');
  const closeShareModalBtn = document.getElementById('close-share-modal');
  const modalBackdrop = shareModal?.querySelector('[data-close-modal]');
  const shareCardPreview = document.getElementById('share-card-preview');
  const downloadCardBtn = document.getElementById('download-card-btn');
  const nativeShareBtn = document.getElementById('native-share-btn');
  const modalShareFeedback = document.getElementById('modal-share-feedback');

  let isSubmitting = false;
  let currentProphecy = null;
  let generatedCardBlob = null;
  let generatedCardUrl = null;
  let feedbackTimer = null;

  function updateCharCounter() {
    if (!decisionInput || !charCount) return;
    const length = decisionInput.value.length;
    charCount.textContent = String(length);
    if (charCounter) {
      charCounter.classList.toggle('is-limit', length >= MAX_DECISION_LENGTH);
    }
  }

  function showError(message) {
    if (!formError) return;
    formError.textContent = message;
    formError.classList.remove('is-hidden');
  }

  function clearError() {
    if (!formError) return;
    formError.textContent = '';
    formError.classList.add('is-hidden');
  }

  function clearShareFeedback() {
    if (feedbackTimer) {
      clearTimeout(feedbackTimer);
      feedbackTimer = null;
    }
    [shareFeedback, modalShareFeedback].forEach((el) => {
      if (!el) return;
      el.textContent = '';
      el.classList.add('is-hidden');
      el.classList.remove('share-feedback--error');
    });
  }

  function showShareFeedback(targetEl, message, isError = false) {
    if (!targetEl) return;
    if (feedbackTimer) {
      clearTimeout(feedbackTimer);
    }
    targetEl.textContent = message;
    targetEl.classList.toggle('share-feedback--error', isError);
    targetEl.classList.remove('is-hidden');

    feedbackTimer = setTimeout(() => {
      targetEl.classList.add('is-hidden');
      targetEl.textContent = '';
      targetEl.classList.remove('share-feedback--error');
      feedbackTimer = null;
    }, 4500);
  }

  function revokeGeneratedCard() {
    if (generatedCardUrl) {
      URL.revokeObjectURL(generatedCardUrl);
      generatedCardUrl = null;
    }
    generatedCardBlob = null;
  }

  function getSelectedTone() {
    const checked = document.querySelector('input[name="tone"]:checked');
    const value = checked?.value;
    return value && Object.prototype.hasOwnProperty.call(TONE_META, value)
      ? value
      : DEFAULT_TONE;
  }

  function buildProphecyTitle(decision, tone) {
    const meta = TONE_META[tone] || TONE_META[DEFAULT_TONE];
    const clean = decision
      .replace(/["'«»“”]/g, '')
      .replace(/\s+/g, ' ')
      .trim();

    if (!clean) {
      return meta.fallbackTitle;
    }

    const words = clean.split(' ');
    let snippet = words.slice(0, 6).join(' ');
    if (snippet.length > 44) {
      snippet = `${snippet.slice(0, 41).trimEnd()}…`;
    } else if (words.length > 6) {
      snippet = `${snippet}…`;
    }

    const formattedSnippet = snippet.charAt(0).toLowerCase() + snippet.slice(1);
    return `${meta.titlePrefix} «${formattedSnippet}»`;
  }

  function setLoading(loading) {
    isSubmitting = loading;

    if (submitBtn) {
      submitBtn.disabled = loading;
    }
    if (submitBtnLabel) {
      submitBtnLabel.textContent = loading
        ? 'Consultando al Oráculo...'
        : 'Consultar al Oráculo';
    }
    if (loadingState) {
      loadingState.classList.toggle('is-hidden', !loading);
      loadingState.setAttribute('aria-busy', loading ? 'true' : 'false');
    }
  }

  function resolveApiErrorMessage(status, payload) {
    const code = payload?.code;
    const serverMessage =
      typeof payload?.error === 'string' && payload.error.trim()
        ? payload.error.trim()
        : '';

    if (status === 429 || code === 'RATE_LIMIT_429') {
      return (
        serverMessage ||
        'El Oráculo alcanzó temporalmente el límite del plan gratuito. Espera unos segundos e inténtalo de nuevo.'
      );
    }

    if (code === 'MODEL_OVERLOADED') {
      return (
        serverMessage ||
        'Los servidores de Gemini presentan alta demanda temporalmente. Inténtalo de nuevo en unos segundos.'
      );
    }

    if (status === 503 || code === 'MISSING_API_KEY') {
      return (
        serverMessage ||
        'El servidor no tiene configurada la clave GEMINI_API_KEY en su archivo .env.'
      );
    }

    if (status === 401 || code === 'INVALID_API_KEY') {
      return (
        serverMessage ||
        'La clave GEMINI_API_KEY del servidor es inválida o carece de permisos.'
      );
    }

    if (status === 400) {
      return (
        serverMessage ||
        'Revisa los datos ingresados: escribe una decisión válida de máximo 250 caracteres.'
      );
    }

    return (
      serverMessage ||
      'Ocurrió una perturbación inesperada al consultar al Oráculo. Inténtalo de nuevo en unos instantes.'
    );
  }

  function isValidTimelinePayload(data) {
    if (!data || typeof data !== 'object') return false;
    return STAGE_KEYS.every(
      (key) => typeof data[key] === 'string' && data[key].trim().length > 0
    );
  }

  function scrollIntoViewSmooth(element) {
    if (!element || typeof element.scrollIntoView !== 'function') return;
    const prefersReducedMotion = window.matchMedia?.(
      '(prefers-reduced-motion: reduce)'
    ).matches;
    element.scrollIntoView({
      behavior: prefersReducedMotion ? 'auto' : 'smooth',
      block: 'start'
    });
  }

  function renderProphecy({ decision, tone, timeline }) {
    const toneMeta = TONE_META[tone] || TONE_META[DEFAULT_TONE];
    const title = buildProphecyTitle(decision, tone);

    if (resultToneBadge) {
      resultToneBadge.textContent = `Tono: ${toneMeta.label}`;
      resultToneBadge.dataset.resultTone = tone;
    }

    if (prophecyTitle) {
      prophecyTitle.textContent = title;
    }

    if (prophecySeedText) {
      prophecySeedText.textContent = `«${decision}»`;
    }

    for (const key of STAGE_KEYS) {
      const target = stageElements[key];
      if (target) {
        target.textContent = timeline[key].trim();
      }
    }

    revokeGeneratedCard();
    currentProphecy = {
      decision,
      tone,
      toneLabel: toneMeta.label,
      title,
      timeline: {
        inmediato: timeline.inmediato.trim(),
        horas_24: timeline.horas_24.trim(),
        ano_1: timeline.ano_1.trim(),
        anos_10: timeline.anos_10.trim()
      }
    };

    clearShareFeedback();
    if (resultCard) {
      resultCard.classList.remove('is-hidden');
      scrollIntoViewSmooth(resultCard);
    }
  }

  /* ========================================================================
     GENERADOR DE TARJETA VISUAL DESCARGABLE (CANVAS 2D -> PNG)
     ======================================================================== */

  function drawRoundedRect(ctx, x, y, width, height, radius) {
    const r = Math.min(radius, width / 2, height / 2);
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.lineTo(x + width - r, y);
    ctx.quadraticCurveTo(x + width, y, x + width, y + r);
    ctx.lineTo(x + width, y + height - r);
    ctx.quadraticCurveTo(x + width, y + height, x + width - r, y + height);
    ctx.lineTo(x + r, y + height);
    ctx.quadraticCurveTo(x, y + height, x, y + height - r);
    ctx.lineTo(x, y + r);
    ctx.quadraticCurveTo(x, y, x + r, y);
    ctx.closePath();
  }

  function wrapText(ctx, text, maxWidth) {
    const words = String(text || '').trim().split(/\s+/).filter(Boolean);
    if (words.length === 0) return [];

    const lines = [];
    let currentLine = '';

    for (const word of words) {
      const candidate = currentLine ? `${currentLine} ${word}` : word;
      if (ctx.measureText(candidate).width <= maxWidth) {
        currentLine = candidate;
      } else {
        if (currentLine) {
          lines.push(currentLine);
          currentLine = '';
        }
        // Si una palabra suelta excede el ancho, se fragmenta de forma segura
        if (ctx.measureText(word).width > maxWidth) {
          let chunk = '';
          for (const ch of word) {
            if (ctx.measureText(chunk + ch).width <= maxWidth) {
              chunk += ch;
            } else {
              if (chunk) lines.push(chunk);
              chunk = ch;
            }
          }
          currentLine = chunk;
        } else {
          currentLine = word;
        }
      }
    }

    if (currentLine) {
      lines.push(currentLine);
    }
    return lines;
  }

  function drawButterflyEmblem(ctx, cx, cy, scale = 1) {
    ctx.save();
    ctx.translate(cx, cy);
    ctx.scale(scale, scale);

    // Aura radial sutil
    const aura = ctx.createRadialGradient(0, 0, 2, 0, 0, 44);
    aura.addColorStop(0, 'rgba(245, 158, 11, 0.32)');
    aura.addColorStop(0.55, 'rgba(109, 40, 217, 0.16)');
    aura.addColorStop(1, 'rgba(11, 15, 25, 0)');
    ctx.fillStyle = aura;
    ctx.beginPath();
    ctx.arc(0, 0, 44, 0, Math.PI * 2);
    ctx.fill();

    // Órbita exterior
    ctx.strokeStyle = 'rgba(167, 139, 250, 0.42)';
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.arc(0, 0, 38, 0, Math.PI * 2);
    ctx.stroke();

    // Órbita punteada dorada
    ctx.save();
    ctx.setLineDash([2.5, 5.5]);
    ctx.strokeStyle = 'rgba(245, 158, 11, 0.48)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.arc(0, 0, 31, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();

    const goldGrad = ctx.createLinearGradient(-26, -22, 26, 22);
    goldGrad.addColorStop(0, '#FDE68A');
    goldGrad.addColorStop(0.5, '#F59E0B');
    goldGrad.addColorStop(1, '#D97706');

    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';

    // Alas superiores
    for (const dir of [-1, 1]) {
      ctx.beginPath();
      ctx.moveTo(dir * 2, -2);
      ctx.lineTo(dir * 21, -20);
      ctx.quadraticCurveTo(dir * 29, -22, dir * 27, -11);
      ctx.lineTo(dir * 20, -1);
      ctx.lineTo(dir * 2, 2);
      ctx.closePath();
      ctx.fillStyle = 'rgba(76, 29, 149, 0.42)';
      ctx.fill();
      ctx.strokeStyle = goldGrad;
      ctx.lineWidth = 1.6;
      ctx.stroke();

      // Alas inferiores
      ctx.beginPath();
      ctx.moveTo(dir * 2, 3);
      ctx.lineTo(dir * 19, 2);
      ctx.lineTo(dir * 23, 13);
      ctx.quadraticCurveTo(dir * 19, 21, dir * 11, 16);
      ctx.lineTo(dir * 2, 6);
      ctx.closePath();
      ctx.fillStyle = 'rgba(76, 29, 149, 0.28)';
      ctx.fill();
      ctx.strokeStyle = goldGrad;
      ctx.lineWidth = 1.4;
      ctx.stroke();
    }

    // Cuerpo central
    ctx.beginPath();
    ctx.moveTo(0, -11);
    ctx.lineTo(2.4, -1);
    ctx.lineTo(0, 14);
    ctx.lineTo(-2.4, -1);
    ctx.closePath();
    ctx.fillStyle = goldGrad;
    ctx.fill();

    ctx.beginPath();
    ctx.arc(0, -2, 2.2, 0, Math.PI * 2);
    ctx.fillStyle = '#F8FAFC';
    ctx.fill();

    ctx.restore();
  }

  function drawCornerAccents(ctx, x, y, w, h, len = 26) {
    ctx.save();
    ctx.strokeStyle = 'rgba(245, 158, 11, 0.72)';
    ctx.lineWidth = 2;
    ctx.lineCap = 'round';

    const corners = [
      [x, y + len, x, y, x + len, y],
      [x + w - len, y, x + w, y, x + w, y + len],
      [x, y + h - len, x, y + h, x + len, y + h],
      [x + w - len, y + h, x + w, y + h, x + w, y + h - len]
    ];

    for (const [x1, y1, x2, y2, x3, y3] of corners) {
      ctx.beginPath();
      ctx.moveTo(x1, y1);
      ctx.lineTo(x2, y2);
      ctx.lineTo(x3, y3);
      ctx.stroke();
    }
    ctx.restore();
  }

  async function generateProphecyCardBlob(prophecy) {
    if (document.fonts && document.fonts.ready) {
      try {
        await document.fonts.ready;
      } catch {
        // Continuar con las fuentes disponibles si ocurre algún problema
      }
    }

    const WIDTH = 1080;
    const OUTER_PAD = 46;
    const INNER_X = 92;
    const CONTENT_W = WIDTH - INNER_X * 2;
    const NODE_R = 24;
    const NODE_CX = INNER_X + NODE_R + 4;
    const CARD_X = NODE_CX + NODE_R + 28;
    const CARD_W = INNER_X + CONTENT_W - CARD_X;
    const CARD_PAD_X = 32;
    const CARD_PAD_Y = 26;
    const STAGE_GAP = 24;

    const FONT_DISPLAY = '"Cinzel", Georgia, serif';
    const FONT_SANS = '"Plus Jakarta Sans", -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
    const FONT_MONO = '"JetBrains Mono", Consolas, monospace';

    // Canvas temporal para medir alturas dinámicamente
    const measureCanvas = document.createElement('canvas');
    const mCtx = measureCanvas.getContext('2d');

    mCtx.font = `700 40px ${FONT_DISPLAY}`;
    const titleLines = wrapText(mCtx, prophecy.title, CONTENT_W - 24);

    mCtx.font = `italic 400 24px ${FONT_SANS}`;
    const seedLines = wrapText(mCtx, `«${prophecy.decision}»`, CONTENT_W - 40);

    mCtx.font = `400 23px ${FONT_SANS}`;
    const stageLayouts = STAGE_META.map((stage) => {
      const text = prophecy.timeline[stage.key] || '';
      const textLines = wrapText(mCtx, text, CARD_W - CARD_PAD_X * 2);
      const headerHeight = 36;
      const bodyHeight = textLines.length * 34;
      const cardHeight = CARD_PAD_Y * 2 + headerHeight + 12 + bodyHeight;
      return { ...stage, textLines, cardHeight };
    });

    // Cálculo vertical total para garantizar encuadre sin cortes
    let cursorY = 110; // espacio emblema superior
    cursorY += 56; // encabezado marca
    cursorY += 36; // metadata profecía / tono
    cursorY += titleLines.length * 52 + 18;
    cursorY += seedLines.length * 34 + 34;
    cursorY += 28; // divisor horizontal

    const timelineStartY = cursorY;
    const timelineHeight = stageLayouts.reduce(
      (acc, item, idx) => acc + item.cardHeight + (idx > 0 ? STAGE_GAP : 0),
      0
    );
    cursorY += timelineHeight + 52;
    const footerY = cursorY;
    const HEIGHT = Math.max(1320, footerY + 86);

    const canvas = document.createElement('canvas');
    canvas.width = WIDTH;
    canvas.height = HEIGHT;
    const ctx = canvas.getContext('2d');

    // 1. Fondo azul profundo #0B0F19
    ctx.fillStyle = '#0B0F19';
    ctx.fillRect(0, 0, WIDTH, HEIGHT);

    // 2. Orbes atmosféricos radiales
    const violetOrb = ctx.createRadialGradient(180, 140, 20, 180, 140, 540);
    violetOrb.addColorStop(0, 'rgba(76, 29, 149, 0.36)');
    violetOrb.addColorStop(1, 'rgba(11, 15, 25, 0)');
    ctx.fillStyle = violetOrb;
    ctx.fillRect(0, 0, WIDTH, HEIGHT);

    const goldOrb = ctx.createRadialGradient(WIDTH - 140, HEIGHT - 220, 20, WIDTH - 140, HEIGHT - 220, 480);
    goldOrb.addColorStop(0, 'rgba(245, 158, 11, 0.16)');
    goldOrb.addColorStop(0.5, 'rgba(76, 29, 149, 0.14)');
    goldOrb.addColorStop(1, 'rgba(11, 15, 25, 0)');
    ctx.fillStyle = goldOrb;
    ctx.fillRect(0, 0, WIDTH, HEIGHT);

    // 3. Retícula geométrica ultra sutil
    ctx.save();
    ctx.strokeStyle = 'rgba(148, 163, 184, 0.045)';
    ctx.lineWidth = 1;
    const gridStep = 48;
    for (let x = gridStep; x < WIDTH; x += gridStep) {
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x, HEIGHT);
      ctx.stroke();
    }
    for (let y = gridStep; y < HEIGHT; y += gridStep) {
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(WIDTH, y);
      ctx.stroke();
    }
    ctx.restore();

    // 4. Marco glassmorphism principal
    const frameX = OUTER_PAD;
    const frameY = OUTER_PAD;
    const frameW = WIDTH - OUTER_PAD * 2;
    const frameH = HEIGHT - OUTER_PAD * 2;

    drawRoundedRect(ctx, frameX, frameY, frameW, frameH, 28);
    ctx.fillStyle = 'rgba(15, 22, 41, 0.76)';
    ctx.fill();
    ctx.strokeStyle = 'rgba(76, 29, 149, 0.85)';
    ctx.lineWidth = 2;
    ctx.stroke();

    // Línea especular superior
    const topSpec = ctx.createLinearGradient(frameX + 80, frameY, frameX + frameW - 80, frameY);
    topSpec.addColorStop(0, 'rgba(245, 158, 11, 0)');
    topSpec.addColorStop(0.5, 'rgba(245, 158, 11, 0.55)');
    topSpec.addColorStop(1, 'rgba(245, 158, 11, 0)');
    ctx.strokeStyle = topSpec;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(frameX + 80, frameY + 1);
    ctx.lineTo(frameX + frameW - 80, frameY + 1);
    ctx.stroke();

    drawCornerAccents(ctx, frameX + 16, frameY + 16, frameW - 32, frameH - 32, 26);

    // 5. Emblema y encabezado
    drawButterflyEmblem(ctx, WIDTH / 2, 112, 1.05);

    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';

    let y = 172;
    ctx.font = `600 17px ${FONT_MONO}`;
    ctx.fillStyle = '#F59E0B';
    ctx.fillText('ORÁCULO DEL EFECTO MARIPOSA', WIDTH / 2, y);

    y += 32;
    ctx.font = `500 16px ${FONT_MONO}`;
    ctx.fillStyle = '#94A3B8';
    ctx.fillText(
      `PROFECÍA REVELADA   /   TONO: ${prophecy.toneLabel.toUpperCase()}`,
      WIDTH / 2,
      y
    );

    y += 38;
    const titleGrad = ctx.createLinearGradient(0, y, 0, y + titleLines.length * 52);
    titleGrad.addColorStop(0, '#F8FAFC');
    titleGrad.addColorStop(0.65, '#FDE68A');
    titleGrad.addColorStop(1, '#F59E0B');
    ctx.font = `700 40px ${FONT_DISPLAY}`;
    ctx.fillStyle = titleGrad;
    for (const line of titleLines) {
      ctx.fillText(line, WIDTH / 2, y);
      y += 52;
    }

    y += 12;
    ctx.font = `italic 400 24px ${FONT_SANS}`;
    ctx.fillStyle = '#CBD5E1';
    for (const line of seedLines) {
      ctx.fillText(line, WIDTH / 2, y);
      y += 34;
    }

    // Separador sutil
    y += 22;
    const divGrad = ctx.createLinearGradient(INNER_X, y, INNER_X + CONTENT_W, y);
    divGrad.addColorStop(0, 'rgba(76, 29, 149, 0.15)');
    divGrad.addColorStop(0.5, 'rgba(139, 92, 246, 0.7)');
    divGrad.addColorStop(1, 'rgba(245, 158, 11, 0.35)');
    ctx.strokeStyle = divGrad;
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(INNER_X, y);
    ctx.lineTo(INNER_X + CONTENT_W, y);
    ctx.stroke();

    // 6. Línea temporal de 4 etapas
    let stageY = Math.max(y + 34, timelineStartY);
    const nodeCentersY = [];
    let scanY = stageY;
    for (const item of stageLayouts) {
      nodeCentersY.push(scanY + 42);
      scanY += item.cardHeight + STAGE_GAP;
    }

    // Conector vertical violeta -> dorado
    const lineGrad = ctx.createLinearGradient(
      NODE_CX,
      nodeCentersY[0],
      NODE_CX,
      nodeCentersY[nodeCentersY.length - 1]
    );
    lineGrad.addColorStop(0, '#4C1D95');
    lineGrad.addColorStop(0.45, '#7C3AED');
    lineGrad.addColorStop(0.75, '#A855F7');
    lineGrad.addColorStop(1, '#F59E0B');

    ctx.save();
    ctx.strokeStyle = lineGrad;
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(NODE_CX, nodeCentersY[0]);
    ctx.lineTo(NODE_CX, nodeCentersY[nodeCentersY.length - 1]);
    ctx.stroke();
    ctx.restore();

    ctx.textAlign = 'left';

    for (let i = 0; i < stageLayouts.length; i++) {
      const stage = stageLayouts[i];
      const nodeCy = nodeCentersY[i];

      // Nodo circular
      ctx.save();
      ctx.beginPath();
      ctx.arc(NODE_CX, nodeCy, NODE_R + 5, 0, Math.PI * 2);
      ctx.fillStyle = '#0E1426';
      ctx.fill();

      ctx.beginPath();
      ctx.arc(NODE_CX, nodeCy, NODE_R, 0, Math.PI * 2);
      ctx.fillStyle = stage.isFinale ? '#261B0A' : '#12182C';
      ctx.fill();
      ctx.strokeStyle = stage.isFinale ? '#F59E0B' : '#7C3AED';
      ctx.lineWidth = 2.2;
      ctx.stroke();

      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.font = stage.isFinale ? `600 20px ${FONT_SANS}` : `600 17px ${FONT_MONO}`;
      ctx.fillStyle = stage.isFinale ? '#FDE68A' : '#DDD6FE';
      ctx.fillText(stage.index, NODE_CX, nodeCy + 1);
      ctx.restore();

      // Tarjeta de etapa
      drawRoundedRect(ctx, CARD_X, stageY, CARD_W, stage.cardHeight, 18);
      if (stage.isFinale) {
        const finaleBg = ctx.createLinearGradient(CARD_X, stageY, CARD_X + CARD_W, stageY + stage.cardHeight);
        finaleBg.addColorStop(0, 'rgba(245, 158, 11, 0.14)');
        finaleBg.addColorStop(0.55, 'rgba(76, 29, 149, 0.22)');
        finaleBg.addColorStop(1, 'rgba(14, 20, 38, 0.92)');
        ctx.fillStyle = finaleBg;
        ctx.fill();
        ctx.strokeStyle = 'rgba(245, 158, 11, 0.72)';
        ctx.lineWidth = 1.8;
        ctx.stroke();
      } else {
        ctx.fillStyle = 'rgba(14, 21, 39, 0.84)';
        ctx.fill();
        ctx.strokeStyle = 'rgba(76, 29, 149, 0.65)';
        ctx.lineWidth = 1.5;
        ctx.stroke();
      }

      // Cabecera de etapa: TIEMPO — TÍTULO
      const textX = CARD_X + CARD_PAD_X;
      let textY = stageY + CARD_PAD_Y;
      ctx.textAlign = 'left';
      ctx.textBaseline = 'top';

      ctx.font = `600 17px ${FONT_MONO}`;
      ctx.fillStyle = stage.isFinale ? '#F59E0B' : '#C4B5FD';
      const timeLabel = `${stage.time}  —  `;
      ctx.fillText(timeLabel, textX, textY + 4);
      const timeWidth = ctx.measureText(timeLabel).width;

      ctx.font = `600 24px ${FONT_DISPLAY}`;
      ctx.fillStyle = stage.isFinale ? '#FDE68A' : '#F8FAFC';
      ctx.fillText(stage.title, textX + timeWidth, textY);

      textY += 46;
      ctx.font = `400 23px ${FONT_SANS}`;
      ctx.fillStyle = stage.isFinale ? '#F8FAFC' : '#CBD5E1';
      for (const line of stage.textLines) {
        ctx.fillText(line, textX, textY);
        textY += 34;
      }

      stageY += stage.cardHeight + STAGE_GAP;
    }

    // 7. Pie editorial dentro de la tarjeta descargable
    const cardFooterY = HEIGHT - OUTER_PAD - 46;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = `500 15px ${FONT_MONO}`;
    ctx.fillStyle = 'rgba(148, 163, 184, 0.78)';
    ctx.fillText('✦   ORÁCULO DEL EFECTO MARIPOSA  ·  HORIZONTE 10 AÑOS   ✦', WIDTH / 2, cardFooterY);

    return new Promise((resolve, reject) => {
      canvas.toBlob((blob) => {
        if (blob) {
          resolve(blob);
        } else {
          reject(new Error('No se pudo generar la imagen PNG de la tarjeta.'));
        }
      }, 'image/png');
    });
  }

  function buildDownloadFilename(prophecy) {
    const slug = (prophecy?.decision || 'profecia')
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 36);
    return `oraculo-mariposa-${slug || 'profecia'}.png`;
  }

  function canUseNativeImageShare(blob, filename) {
    if (!navigator.share || !navigator.canShare) return false;
    try {
      const file = new File([blob], filename, { type: 'image/png' });
      return navigator.canShare({ files: [file] });
    } catch {
      return false;
    }
  }

  async function openShareModal() {
    if (!currentProphecy || !shareModal) return;
    clearShareFeedback();

    try {
      if (!generatedCardBlob) {
        generatedCardBlob = await generateProphecyCardBlob(currentProphecy);
        generatedCardUrl = URL.createObjectURL(generatedCardBlob);
      }

      if (shareCardPreview) {
        shareCardPreview.src = generatedCardUrl;
      }

      const filename = buildDownloadFilename(currentProphecy);
      if (nativeShareBtn) {
        const supported = canUseNativeImageShare(generatedCardBlob, filename);
        nativeShareBtn.classList.toggle('is-hidden', !supported);
      }

      shareModal.classList.remove('is-hidden');
      document.body.classList.add('modal-open');
      downloadCardBtn?.focus();
    } catch {
      showShareFeedback(
        shareFeedback,
        'No se pudo generar la tarjeta visual. Inténtalo nuevamente.',
        true
      );
    }
  }

  function closeShareModal() {
    if (!shareModal || shareModal.classList.contains('is-hidden')) return;
    shareModal.classList.add('is-hidden');
    document.body.classList.remove('modal-open');
    shareBtn?.focus();
  }

  function handleDownloadCard() {
    if (!currentProphecy || !generatedCardUrl) return;
    const filename = buildDownloadFilename(currentProphecy);
    const link = document.createElement('a');
    link.href = generatedCardUrl;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);

    showShareFeedback(modalShareFeedback, '✓ Tarjeta descargada en formato PNG.');
  }

  async function handleNativeShare() {
    if (!currentProphecy || !generatedCardBlob) return;
    const filename = buildDownloadFilename(currentProphecy);
    try {
      const file = new File([generatedCardBlob], filename, { type: 'image/png' });
      await navigator.share({
        title: currentProphecy.title,
        text: `Mi profecía en el Oráculo del Efecto Mariposa: «${currentProphecy.decision}»`,
        files: [file]
      });
      showShareFeedback(modalShareFeedback, '✓ Tarjeta compartida correctamente.');
    } catch (err) {
      if (err?.name !== 'AbortError') {
        showShareFeedback(
          modalShareFeedback,
          'No se pudo abrir el menú de compartir. Puedes descargar la imagen PNG.',
          true
        );
      }
    }
  }

  async function handleFormSubmit(event) {
    event.preventDefault();
    if (isSubmitting || !decisionInput) return;

    const decision = decisionInput.value.trim();

    if (!decision) {
      showError(
        'Escribe una pequeña decisión cotidiana antes de consultar al Oráculo.'
      );
      decisionInput.focus();
      return;
    }

    if (decision.length > MAX_DECISION_LENGTH) {
      showError(
        `Tu decisión supera el máximo permitido de ${MAX_DECISION_LENGTH} caracteres.`
      );
      decisionInput.focus();
      return;
    }

    const tone = getSelectedTone();

    clearError();
    clearShareFeedback();
    if (resultCard) {
      resultCard.classList.add('is-hidden');
    }
    setLoading(true);
    scrollIntoViewSmooth(loadingState);

    try {
      const response = await fetch('/api/oraculo', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json'
        },
        body: JSON.stringify({ decision, tone })
      });

      let payload = null;
      try {
        payload = await response.json();
      } catch {
        payload = null;
      }

      if (!response.ok) {
        setLoading(false);
        showError(resolveApiErrorMessage(response.status, payload));
        return;
      }

      if (!isValidTimelinePayload(payload)) {
        setLoading(false);
        showError(
          'El Oráculo devolvió una profecía incompleta. Intenta consultar de nuevo.'
        );
        return;
      }

      setLoading(false);
      renderProphecy({ decision, tone, timeline: payload });
    } catch {
      setLoading(false);
      showError(
        'No se pudo conectar con el servidor del Oráculo. Verifica tu conexión e inténtalo nuevamente.'
      );
    }
  }

  function handleReset() {
    closeShareModal();
    revokeGeneratedCard();
    currentProphecy = null;
    clearError();
    clearShareFeedback();

    if (resultCard) {
      resultCard.classList.add('is-hidden');
    }
    if (decisionInput) {
      decisionInput.value = '';
      updateCharCounter();
    }

    scrollIntoViewSmooth(querySection);
    if (decisionInput) {
      decisionInput.focus({ preventScroll: true });
    }
  }

  // Inicialización de eventos
  if (decisionInput) {
    decisionInput.addEventListener('input', () => {
      updateCharCounter();
      clearError();
    });
    updateCharCounter();
  }

  exampleChips.forEach((chip) => {
    chip.addEventListener('click', () => {
      const example = chip.dataset.example || '';
      if (!decisionInput || !example) return;
      decisionInput.value = example.slice(0, MAX_DECISION_LENGTH);
      updateCharCounter();
      clearError();
      decisionInput.focus();
      const end = decisionInput.value.length;
      decisionInput.setSelectionRange(end, end);
    });
  });

  toneRadios.forEach((radio) => {
    radio.addEventListener('change', () => {
      clearError();
    });
  });

  if (form) {
    form.addEventListener('submit', handleFormSubmit);
  }

  if (shareBtn) {
    shareBtn.addEventListener('click', openShareModal);
  }

  if (closeShareModalBtn) {
    closeShareModalBtn.addEventListener('click', closeShareModal);
  }

  if (modalBackdrop) {
    modalBackdrop.addEventListener('click', closeShareModal);
  }

  if (downloadCardBtn) {
    downloadCardBtn.addEventListener('click', handleDownloadCard);
  }

  if (nativeShareBtn) {
    nativeShareBtn.addEventListener('click', handleNativeShare);
  }

  if (resetBtn) {
    resetBtn.addEventListener('click', handleReset);
  }

  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape' && shareModal && !shareModal.classList.contains('is-hidden')) {
      closeShareModal();
    }
  });
})();
