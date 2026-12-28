// Fontes gratuitas do Google, com os pesos que cada uma realmente tem.
const range = (from: number, to: number) => Array.from({ length: (to - from) / 100 + 1 }, (_, i) => from + i * 100);
/** [pesos, pesos em itálico] */
export const FONT_WEIGHTS: Record<string, [number[], number[]]> = Object.fromEntries(([
  ['Poppins', range(100, 900)], ['Plus Jakarta Sans', range(200, 800)], ['Montserrat', range(100, 900)], ['Inter', range(100, 900)], ['Roboto', range(100, 900)],
  ['Open Sans', range(300, 800)], ['Lato', [100, 300, 400, 700, 900]], ['Nunito', range(200, 900)], ['Raleway', range(100, 900)], ['Work Sans', range(100, 900)], ['DM Sans', range(100, 900)],
  ['Oswald', range(200, 700), []], ['Bebas Neue', [400], []], ['Anton', [400], []], ['Lora', range(400, 700)], ['Playfair Display', range(400, 900)], ['Merriweather', range(300, 900)],
  ['Cormorant Garamond', range(300, 700)], ['DM Serif Display', [400]], ['Libre Baskerville', [400, 700], [400]], ['Dancing Script', range(400, 700), []], ['Great Vibes', [400], []], ['Pacifico', [400], []],
] as Array<[string, number[], number[]?]>).map(([name, normal, italic]) => [name, [normal, italic ?? normal]]));

export const FONTS = Object.keys(FONT_WEIGHTS);
export const WEIGHT_NAMES: Record<number, string> = { 100: 'Fina', 200: 'Extraleve', 300: 'Leve', 400: 'Normal', 500: 'Média', 600: 'Seminegrito', 700: 'Negrito', 800: 'Extranegrito', 900: 'Preta' };

export const fontUrl = (name: string) => {
  const family = encodeURIComponent(name).replace(/%20/g, '+');
  const [normal, italic] = FONT_WEIGHTS[name] || [[400, 700], []];
  const axis = italic.length ? `:ital,wght@${[...normal.map(w => `0,${w}`), ...italic.map(w => `1,${w}`)].join(';')}`
    : normal.length > 1 ? `:wght@${normal.join(';')}` : '';
  return `https://fonts.googleapis.com/css2?family=${family}${axis}&display=swap`;
};

export const loadFont = (name: string) => {
  const id = `f5p-font-${name.replace(/\s+/g, '-')}`;
  if (document.getElementById(id)) return;
  const link = document.createElement('link');
  link.id = id;
  link.rel = 'stylesheet';
  link.href = fontUrl(name);
  document.head.appendChild(link);
};
