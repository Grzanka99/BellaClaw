// whether the page runs on an iPhone, by its user agent
export function isIPhone(): boolean {
  return /iPhone/.test(navigator.userAgent);
}
