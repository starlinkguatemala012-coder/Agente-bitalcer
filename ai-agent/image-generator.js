// ─── Image Generation Module (DALL-E) ────────────────────────────────────
// Genera imágenes usando OpenAI DALL-E desde el chat

/**
 * Generar imagen usando DALL-E de OpenAI
 * @param {string} prompt - Descripción de la imagen a generar
 * @param {string} apiKey - OpenAI API Key
 * @param {Object} options - Opciones adicionales
 * @returns {Promise<{url: string, revised_prompt: string, created: number}>}
 */
export async function generateImageWithDallE(prompt, apiKey, options = {}) {
  if (!apiKey) {
    throw new Error('OpenAI API key is required for image generation');
  }

  if (!prompt || typeof prompt !== 'string' || prompt.trim().length === 0) {
    throw new Error('Prompt cannot be empty');
  }

  const size = options.size || '1024x1024'; // 256x256, 512x512, 1024x1024, 1024x1792, 1792x1024
  const quality = options.quality || 'standard'; // standard, hd
  const style = options.style || 'vivid'; // vivid, natural
  const n = options.n || 1; // número de imágenes (1 por defecto)

  try {
    const response = await fetch('https://api.openai.com/v1/images/generations', {
      method: 'POST',
      headers: {
        'Authorization': `Bearer ${apiKey}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({
        model: 'dall-e-3',
        prompt: prompt,
        n: n,
        size: size,
        quality: quality,
        style: style,
        response_format: 'url'
      })
    });

    if (!response.ok) {
      const error = await response.json();
      throw new Error(`OpenAI API error: ${error.error?.message || response.statusText}`);
    }

    const data = await response.json();

    if (!data.data || data.data.length === 0) {
      throw new Error('No image data received from OpenAI');
    }

    // Retornar primer resultado + prompt revisado
    return {
      url: data.data[0].url,
      revised_prompt: data.data[0].revised_prompt || prompt,
      created: Math.floor(Date.now() / 1000)
    };
  } catch (error) {
    console.error('[ImageGenerator] Error generating image:', error);
    throw error;
  }
}

/**
 * Validar si el prompt es apropiado para generación de imagen
 * @param {string} prompt
 * @returns {boolean}
 */
export function isValidImagePrompt(prompt) {
  if (!prompt || typeof prompt !== 'string') return false;
  if (prompt.trim().length < 5) return false;
  if (prompt.trim().length > 4000) return false; // OpenAI límite
  return true;
}

/**
 * Mejorar prompt para DALL-E (opcional)
 * @param {string} basicPrompt
 * @returns {string}
 */
export function enhancePromptForDallE(basicPrompt) {
  // Agregar detalles técnicos para mejor calidad
  const enhancements = [
    'high quality',
    'detailed',
    'professional',
    'sharp focus',
    '4k',
    'art'
  ];

  // Si el prompt es muy corto, añadir detalles
  if (basicPrompt.length < 50) {
    return `${basicPrompt}, ${enhancements.join(', ')}`;
  }

  return basicPrompt;
}

export default {
  generateImageWithDallE,
  isValidImagePrompt,
  enhancePromptForDallE
};
