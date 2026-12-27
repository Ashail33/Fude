/**
 * Instructions are written for phones ("Tap…"). On a computer with a mouse or
 * trackpad, say "Click" instead.
 */
export function finePointer(): boolean {
  if (typeof window === 'undefined' || !window.matchMedia) return false
  return window.matchMedia('(hover: hover) and (pointer: fine)').matches && !window.matchMedia('(any-pointer: coarse)').matches
}

export function forPointer(text: string, fine = finePointer()): string {
  if (!fine) return text
  return text
    .replace(/\bTapping\b/g, 'Clicking')
    .replace(/\btapping\b/g, 'clicking')
    .replace(/\bTap\b/g, 'Click')
    .replace(/\btap\b/g, 'click')
}
