// Headless geometry tests do not create a browser window, but TextureLoader
// requires an <img> for the locally bundled GPART pitwall sponsor.
export function mockImageElement() {
  const listeners = new Map();
  return {
    width: 2048, height: 400, complete: true,
    addEventListener(type, listener) { listeners.set(type, listener); },
    removeEventListener(type) { listeners.delete(type); },
    set src(value) { this.url = value; listeners.get('load')?.call(this); },
    get src() { return this.url; },
  };
}
