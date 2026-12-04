import 'dotenv/config';
import express from 'express';
import path from 'path';
import { fileURLToPath } from 'url';
import { GoogleGenAI, Type } from '@google/genai';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
const PORT = Number(process.env.PORT) || 3000;
const MODEL_NAME = (process.env.GEMINI_MODEL || 'gemini-3.5-flash-lite').trim();
const FALLBACK_MODELS = Array.from(
  new Set([MODEL_NAME, 'gemini-3.5-flash-lite', 'gemini-3.5-flash', 'gemini-flash-lite-latest'])
);
const MAX_DECISION_LENGTH = 250;
const DEFAULT_TONE = 'dramatico-apocaliptico';

const TONE_PROFILES = {
  'dramatico-apocaliptico': {
    label: 'Dramático / Apocalíptico',
    guidance:
      'Adopta un tono solemne, épico, cinematográfico y apocalíptico, como un narrador de tragedia histórica que lamenta el colapso grandioso provocado por un gesto minúsculo, con un toque de ironía cósmica.'
  },
  'comedia-absurda': {
    label: 'Comedia Absurda',
    guidance:
      'Adopta un tono de comedia absurda, satírica y delirante: encadena malentendidos ridículos, burocracia surrealista, tendencias virales insólitas y exageraciones hilarantes, manteniendo siempre lógica interna entre cada eslabón.'
  },
  'ciencia-ficcion-futurista': {
    label: 'Ciencia Ficción Futurista',
    guidance:
      'Adopta un tono de ciencia ficción especulativa y futurista: combina tecnología disruptiva, inteligencias artificiales, geopolítica orbital, paradojas de datos y transformaciones civilizatorias con elegancia irónica.'
  }
};

const ORACULO_RESPONSE_SCHEMA = {
  type: Type.OBJECT,
  properties: {
    inmediato: {
      type: Type.STRING,
      description: 'Consecuencia inmediata y trivial de la decisión (aproximadamente 2 líneas).'
    },
    horas_24: {
      type: Type.STRING,
      description: 'Cómo el evento escala de forma inesperada en 24 horas (aproximadamente 2 líneas).'
    },
    ano_1: {
      type: Type.STRING,
      description: 'Impacto social, tecnológico o global al cabo de 1 año (aproximadamente 2 líneas).'
    },
    anos_10: {
      type: Type.STRING,
      description: 'El desenlace definitivo y exagerado del mundo en 10 años (2 a 3 líneas).'
    }
  },
  required: ['inmediato', 'horas_24', 'ano_1', 'anos_10'],
  propertyOrdering: ['inmediato', 'horas_24', 'ano_1', 'anos_10']
};

const SYSTEM_INSTRUCTION = [
  'Eres el Cronista Dramático del Futuro, una entidad cósmica de archivo histórico con humor irónico y pulso cinematográfico.',
  'Tu oficio es documentar, desde una década adelante, cómo una microdecisión cotidiana y aparentemente inofensiva desencadenó un Efecto Mariposa imparable que reescribió el destino del planeta.',
  'Reglas narrativas estrictas:',
  '1. Escribe siempre en español natural, ingenioso, vívido y con gran ritmo literario.',
  '2. Cada una de las cuatro etapas (inmediato -> horas_24 -> ano_1 -> anos_10) debe conectarse causalmente de forma explícita con la etapa anterior, escalando progresivamente desde lo diminuto hasta lo planetario.',
  '3. Respeta rigurosamente el tono narrativo solicitado por el usuario.',
  '4. Mantén textos concisos y contundentes: alrededor de 2 líneas para inmediato, horas_24 y ano_1, y 2 a 3 líneas para anos_10.',
  '5. Devuelve únicamente texto limpio en cada campo del JSON, sin encabezados, sin viñetas y sin formato Markdown.'
].join('\n');

app.use(express.json({ limit: '16kb' }));

// Manejo limpio de JSON malformado o payloads excesivos
app.use((err, _req, res, next) => {
  if (err?.type === 'entity.too.large') {
    return res.status(413).json({
      error: 'La solicitud excede el tamaño máximo permitido.',
      code: 'PAYLOAD_TOO_LARGE'
    });
  }
  if (err instanceof SyntaxError && err.status === 400 && 'body' in err) {
    return res.status(400).json({
      error: 'El cuerpo de la solicitud no es un JSON válido.',
      code: 'INVALID_JSON'
    });
  }
  return next(err);
});

app.use(express.static(path.join(__dirname, 'public')));

function isMissingOrPlaceholderApiKey(rawKey) {
  const key = typeof rawKey === 'string' ? rawKey.trim() : '';
  if (!key) return true;
  const normalized = key.toLowerCase();
  return (
    normalized.startsWith('tu_api_key') ||
    normalized.includes('api_key_de_google') ||
    normalized === 'your_api_key' ||
    normalized === 'changeme'
  );
}

function resolveTone(body) {
  const rawTone = body?.tone !== undefined ? body.tone : body?.tono;

  if (rawTone === undefined || rawTone === null || rawTone === '') {
    return { ok: true, tone: DEFAULT_TONE };
  }

  if (typeof rawTone !== 'string') {
    return {
      ok: false,
      error: `El tono narrativo debe ser una cadena válida. Valores permitidos: ${Object.keys(TONE_PROFILES).join(', ')}.`
    };
  }

  const normalized = rawTone.trim().toLowerCase();
  if (!normalized) {
    return { ok: true, tone: DEFAULT_TONE };
  }

  if (!Object.prototype.hasOwnProperty.call(TONE_PROFILES, normalized)) {
    return {
      ok: false,
      error: `Tono narrativo no válido. Valores permitidos: ${Object.keys(TONE_PROFILES).join(', ')}.`
    };
  }

  return { ok: true, tone: normalized };
}

function classifyGeminiError(err) {
  const status = Number(err?.status ?? err?.code ?? err?.error?.code ?? err?.response?.status);
  const statusText = String(err?.error?.status ?? err?.statusText ?? '').toUpperCase();
  const message = String(err?.message ?? err?.error?.message ?? '');

  const isRateLimit =
    status === 429 ||
    statusText === 'RESOURCE_EXHAUSTED' ||
    /429|resource_exhausted|quota|rate\s*limit|too many requests/i.test(message);

  if (isRateLimit) {
    return {
      httpStatus: 429,
      body: {
        error:
          'El Oráculo alcanzó temporalmente el límite de consultas del plan gratuito de Gemini. Espera unos segundos e inténtalo de nuevo.',
        code: 'RATE_LIMIT_429'
      }
    };
  }

  const isInvalidApiKey =
    status === 401 ||
    status === 403 ||
    statusText === 'UNAUTHENTICATED' ||
    statusText === 'PERMISSION_DENIED' ||
    /api_key_invalid|api key not valid|invalid api key|unauthenticated|permission_denied/i.test(message);

  if (isInvalidApiKey) {
    return {
      httpStatus: 401,
      body: {
        error:
          'La clave GEMINI_API_KEY configurada en el servidor es inválida o no tiene permisos. Verifica tu clave en Google AI Studio.',
        code: 'INVALID_API_KEY'
      }
    };
  }

  const isModelNotFound =
    status === 404 ||
    statusText === 'NOT_FOUND' ||
    /not_found|no longer available|model.*not found/i.test(message);

  if (isModelNotFound) {
    return {
      httpStatus: 502,
      body: {
        error: `El modelo configurado (${MODEL_NAME}) no está disponible para tu clave de Gemini. Actualiza GEMINI_MODEL en el archivo .env.`,
        code: 'MODEL_NOT_FOUND'
      }
    };
  }

  const isOverloaded =
    status === 503 ||
    statusText === 'UNAVAILABLE' ||
    /unavailable|high demand|overloaded/i.test(message);

  if (isOverloaded) {
    return {
      httpStatus: 503,
      body: {
        error:
          'Los servidores de Gemini presentan alta demanda temporalmente. Inténtalo de nuevo en unos segundos.',
        code: 'MODEL_OVERLOADED'
      }
    };
  }

  return {
    httpStatus: 500,
    body: {
      error:
        'El Oráculo sufrió una perturbación temporal al consultar la línea del tiempo. Inténtalo de nuevo en unos instantes.',
      code: 'ORACULO_ERROR'
    }
  };
}

function parseOraculoPayload(rawText) {
  if (typeof rawText !== 'string' || !rawText.trim()) {
    throw new Error('Respuesta vacía del modelo Gemini.');
  }

  const cleaned = rawText
    .trim()
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim();

  const parsed = JSON.parse(cleaned);
  const requiredKeys = ['inmediato', 'horas_24', 'ano_1', 'anos_10'];
  const result = {};

  for (const key of requiredKeys) {
    const value = parsed?.[key];
    if (typeof value !== 'string' || !value.trim()) {
      throw new Error(`El modelo devolvió un campo inválido o vacío: ${key}`);
    }
    result[key] = value.trim();
  }

  return result;
}

app.get('/api/health', (_req, res) => {
  res.status(200).json({ ok: true });
});

app.post('/api/oraculo', async (req, res) => {
  const body = req.body && typeof req.body === 'object' ? req.body : {};

  if (typeof body.decision !== 'string') {
    return res.status(400).json({
      error: 'Debes enviar una decisión cotidiana en formato de texto.',
      code: 'INVALID_DECISION'
    });
  }

  const decision = body.decision.trim();
  if (!decision) {
    return res.status(400).json({
      error: 'La decisión no puede estar vacía. Escribe una pequeña acción cotidiana para consultar al Oráculo.',
      code: 'INVALID_DECISION'
    });
  }

  if (decision.length > MAX_DECISION_LENGTH) {
    return res.status(400).json({
      error: `La decisión no puede exceder los ${MAX_DECISION_LENGTH} caracteres.`,
      code: 'DECISION_TOO_LONG'
    });
  }

  const toneCheck = resolveTone(body);
  if (!toneCheck.ok) {
    return res.status(400).json({
      error: toneCheck.error,
      code: 'INVALID_TONE'
    });
  }

  const apiKey = process.env.GEMINI_API_KEY;
  if (isMissingOrPlaceholderApiKey(apiKey)) {
    return res.status(503).json({
      error: 'Falta configurar GEMINI_API_KEY en el archivo .env del servidor.',
      code: 'MISSING_API_KEY'
    });
  }

  const selectedTone = TONE_PROFILES[toneCheck.tone];
  const userPrompt = [
    `Microdecisión cotidiana inicial: "${decision}"`,
    `Tono narrativo elegido: ${selectedTone.label} (${toneCheck.tone}).`,
    `Directriz de estilo: ${selectedTone.guidance}`,
    'Traza la cadena causal del Efecto Mariposa desde lo inmediato hasta 10 años después siguiendo exactamente el esquema JSON solicitado.'
  ].join('\n');

  try {
    const ai = new GoogleGenAI({ apiKey: apiKey.trim() });
    let response;
    let lastError;

    for (const candidateModel of FALLBACK_MODELS) {
      try {
        response = await ai.models.generateContent({
          model: candidateModel,
          contents: userPrompt,
          config: {
            systemInstruction: SYSTEM_INSTRUCTION,
            temperature: 0.9,
            responseMimeType: 'application/json',
            responseSchema: ORACULO_RESPONSE_SCHEMA
          }
        });
        break;
      } catch (modelErr) {
        lastError = modelErr;
        const errStatus = Number(modelErr?.status ?? modelErr?.code ?? modelErr?.error?.code);
        const errMsg = String(modelErr?.message ?? '');
        const shouldTryFallback =
          errStatus === 503 ||
          errStatus === 404 ||
          /unavailable|high demand|not_found|no longer available/i.test(errMsg);

        if (!shouldTryFallback) {
          throw modelErr;
        }
        console.warn(`[Oráculo] Modelo ${candidateModel} no disponible temporalmente (${errStatus || 'error'}), probando respaldo...`);
      }
    }

    if (!response) {
      throw lastError ?? new Error('No se pudo obtener respuesta de ningún modelo Gemini.');
    }

    const timeline = parseOraculoPayload(response?.text);
    return res.status(200).json(timeline);
  } catch (err) {
    console.error('[Oráculo] Error al generar predicción:', err);
    const { httpStatus, body: errorBody } = classifyGeminiError(err);
    return res.status(httpStatus).json(errorBody);
  }
});

// Middleware final para evitar fugas de trazas internas
app.use((err, _req, res, _next) => {
  console.error('[Servidor] Error no controlado:', err);
  res.status(500).json({
    error: 'Ocurrió un error interno en el servidor.',
    code: 'INTERNAL_SERVER_ERROR'
  });
});

if (!process.env.VERCEL) {
  app.listen(PORT, () => {
    console.log(`Oráculo del Efecto Mariposa escuchando en http://localhost:${PORT}`);
  });
}

export default app;
