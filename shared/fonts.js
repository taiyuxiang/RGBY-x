// Embedded WOFF2, never a request to a font server. Embedded OFL notices: see fonts/ in the archive.
// The JS version uses ArrayBuffers so it also works in windows that disallow data: font URLs.
function installThemeFonts() {
  if (!document.fonts?.add || typeof window.FontFace !== 'function') return () => {};
  const added = [];
  const remove = () => {
    for (const face of added.splice(0)) document.fonts.delete(face);
  };
  const decode = text => {
    if (typeof Uint8Array.fromBase64 === 'function') return Uint8Array.fromBase64(text);
    const raw = atob(text);
    const bytes = new Uint8Array(raw.length);
    for (let i = 0; i < raw.length; ++i) bytes[i] = raw.charCodeAt(i);
    return bytes;
  };
  // This literal is produced from the pinned, hashed WOFF2 assets by build.py.
  const fonts = /*__OFFLINE_FONTS__*/[];
  try {
    for (const [family, descriptors, encoded] of fonts) {
      const face = new FontFace(family, decode(encoded), descriptors);
      document.fonts.add(face);
      added.push(face);
      face.loaded.catch(() => {
        document.fonts.delete(face);
        console.warn('RGBY-x: unavailable theme face:', family);
      });
    }
  } catch (error) {
    remove();
    console.warn('RGBY-x: using installed font fallbacks.');
  }
  return remove;
}
