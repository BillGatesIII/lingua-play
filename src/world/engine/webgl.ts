let cachedWebGL2Support: boolean | null = null;

/** Safely checks whether WebGL2 is available (three r163+ dropped WebGL1 support). */
export function isWebGLAvailable(): boolean {
  if (typeof document === 'undefined' || typeof window === 'undefined') return false;
  if (cachedWebGL2Support !== null) return cachedWebGL2Support;
  try {
    const canvas = document.createElement('canvas');
    if (typeof canvas.getContext !== 'function') {
      cachedWebGL2Support = false;
      return false;
    }
    const gl = canvas.getContext('webgl2');
    const supported = Boolean(gl);
    gl?.getExtension?.('WEBGL_lose_context')?.loseContext();
    cachedWebGL2Support = supported;
    return supported;
  } catch {
    cachedWebGL2Support = false;
    return false;
  }
}

/** @internal Clears cached WebGL2 detection between unit tests. */
export function resetWebGLCacheForTest(): void {
  cachedWebGL2Support = null;
}
