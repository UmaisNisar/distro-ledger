// ---- Accent (per-tenant) ----
/**
 * Bridges the tenant accent color into DaisyUI's primary color token.
 *
 * `--color-primary` is used for fills (buttons, the brand mark) AND for text,
 * links, badges and focus rings, so the value written is a shade of the accent
 * that stays readable on the current theme's surfaces: lighter in dark mode,
 * darker in light mode when the accent itself is too pale. An accent that is
 * already readable (e.g. the forest-green default in light mode) is used as-is.
 * Re-applied automatically when the light/dark mode changes.
 */
export function applyAccent(hex: string) {
  currentAccent = isHex(hex) ? hex : DEFAULT_ACCENT
  const root = document.documentElement
  const mode: Mode = root.getAttribute('data-theme') === 'dark' ? 'dark' : 'light'
  const primary = readableAccent(currentAccent, mode)
  root.style.setProperty('--color-primary', primary)
  root.style.setProperty('--color-primary-content', contrastColor(primary))
}

/** Text color (near-black or white) with the higher WCAG contrast on `hex`. */
export function contrastColor(hex: string): string {
  const l = luminance(hexToRgb(hex))
  return contrastRatio(l, luminance(hexToRgb('#111111'))) > contrastRatio(l, 1) ? '#111111' : '#ffffff'
}

/**
 * The accent shade used for the given mode: the accent itself when it reaches
 * the minimum contrast on that mode's surfaces, otherwise the nearest shade (same
 * hue and chroma in OKLCH, only lightness moved) that does.
 */
export function readableAccent(hex: string, mode: Mode): string {
  const target = MIN_CONTRAST[mode]
  const bg = luminance(hexToRgb(SURFACE[mode]))
  const ok = (c: string) => contrastRatio(luminance(hexToRgb(c)), bg) >= target
  if (ok(hex)) return hex
  const [l0, c0, h] = toOklch(hexToRgb(hex))
  for (let i = 1; i <= 50; i++) {
    const l = mode === 'dark' ? l0 + (1 - l0) * (i / 50) : l0 * (1 - i / 50)
    const shade = oklchToHex(l, c0, h)
    if (ok(shade)) return shade
  }
  return mode === 'dark' ? '#ffffff' : '#000000'
}

/** Surfaces accent text sits on (mirrors index.css): the dark theme's base-100,
 * and the light theme's base-200 page canvas (darker than its white cards). */
const SURFACE: Record<Mode, string> = { light: '#f5f3ee', dark: '#1b2420' }
/** WCAG AA for body text, with headroom in dark mode for soft badge tints. */
const MIN_CONTRAST: Record<Mode, number> = { light: 4.5, dark: 5.1 }

type Rgb = [number, number, number]

function isHex(hex: string): boolean {
  return /^#?([0-9a-f]{3}|[0-9a-f]{6})$/i.test(hex.trim())
}

function hexToRgb(hex: string): Rgb {
  let h = hex.trim().replace('#', '')
  if (h.length === 3) h = h.split('').map((c) => c + c).join('')
  const int = parseInt(h.slice(0, 6), 16)
  return [(int >> 16) & 255, (int >> 8) & 255, int & 255]
}

const toLinear = (c: number) => {
  const v = c / 255
  return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4
}
const fromLinear = (v: number) => 255 * (v <= 0.0031308 ? 12.92 * v : 1.055 * v ** (1 / 2.4) - 0.055)

function luminance([r, g, b]: Rgb): number {
  return 0.2126 * toLinear(r) + 0.7152 * toLinear(g) + 0.0722 * toLinear(b)
}

function contrastRatio(a: number, b: number): number {
  return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05)
}

function toOklch(rgb: Rgb): [number, number, number] {
  const [r, g, b] = rgb.map(toLinear)
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b)
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b)
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b)
  const L = 0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s
  const A = 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s
  const B = 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s
  return [L, Math.hypot(A, B), Math.atan2(B, A)]
}

function oklchToLinearRgb(L: number, C: number, H: number): Rgb {
  const A = C * Math.cos(H)
  const B = C * Math.sin(H)
  const l = (L + 0.3963377774 * A + 0.2158037573 * B) ** 3
  const m = (L - 0.1055613458 * A - 0.0638541728 * B) ** 3
  const s = (L - 0.0894841775 * A - 1.291485548 * B) ** 3
  return [
    4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
    -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
    -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s,
  ]
}

/** OKLCH → hex, reducing chroma until the color fits in sRGB. */
function oklchToHex(L: number, C: number, H: number): string {
  let c = C
  let rgb = oklchToLinearRgb(L, c, H)
  while (c > 0 && rgb.some((v) => v < -1e-4 || v > 1 + 1e-4)) {
    c = Math.max(0, c - 0.002)
    rgb = oklchToLinearRgb(L, c, H)
  }
  const byte = (v: number) => Math.round(fromLinear(Math.min(1, Math.max(0, v))))
  return '#' + rgb.map((v) => byte(v).toString(16).padStart(2, '0')).join('')
}

// ---- Light / dark mode ----
export type Mode = 'light' | 'dark'
const MODE_KEY = 'dl_theme'

export function getMode(): Mode {
  try {
    const saved = localStorage.getItem(MODE_KEY) as Mode | null
    if (saved === 'light' || saved === 'dark') return saved
  } catch {
    /* ignore */
  }
  return window.matchMedia?.('(prefers-color-scheme: dark)').matches ? 'dark' : 'light'
}

export function applyMode(mode: Mode) {
  document.documentElement.setAttribute('data-theme', mode)
  applyAccent(currentAccent) // the readable accent shade differs per mode
  try {
    localStorage.setItem(MODE_KEY, mode)
  } catch {
    /* ignore */
  }
}

/** Call once before React renders so there's no flash of the wrong theme. */
export function initTheme() {
  currentAccent = DEFAULT_ACCENT // consistent branding before a tenant loads
  applyMode(getMode())
}

export const DEFAULT_ACCENT = '#17613F'
/** The tenant accent as chosen (before the per-mode readable shade is derived). */
let currentAccent: string = DEFAULT_ACCENT

export const ACCENT_PRESETS = [
  '#17613F', // forest (default)
  '#0F766E', // teal
  '#1D4ED8', // blue
  '#7C3AED', // violet
  '#B45309', // amber
  '#BE123C', // rose
  '#0369A1', // ocean
  '#4D7C0F', // olive
]
