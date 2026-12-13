import * as THREE from 'three';

export const RESENHA_EYES_PNG_URL = '/assets/aistudio/Eye-Emoji-PNG-Isolated-HD_030c1fdf.png';

/**
 * Detects if a chat message should summon or re-trigger the Resenha / 👀 eyes effect.
 */
export function hasResenhaTrigger(text: string): boolean {
  const lower = text.toLowerCase();
  return lower.includes('resenha') || text.includes('👀');
}

/**
 * Loads the isolated HD 👀 eyes PNG texture with sRGB color space and clean alpha.
 */
export function createResenhaEyesTexture(): THREE.Texture {
  const loader = new THREE.TextureLoader();
  const texture = loader.load(RESENHA_EYES_PNG_URL);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}
