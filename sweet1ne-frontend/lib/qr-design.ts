export type QrTemplate = "classic" | "minimal" | "bold" | "elegant" | "frame" | "ticket";

export type QrDesign = {
  template: QrTemplate;
  accent: string;
  paper: string;
  code: string;
  plate: string;
  text: string;
  subtext: string;
  header_text: string;
  table_prefix: string;
  footer_text: string;
  show_branch: boolean;
  show_region: boolean;
  header_size: number;
  table_size: number;
  subtitle_size: number;
  margin: number;
  radius: number;
  font: "sans" | "serif" | "condensed";
  module_style: "square" | "rounded" | "dots" | "gapped";
  show_badge: boolean;
  badge_text: string;
  show_logo: boolean;
};

export type QrPreset = { key: string; name: string; design: Partial<QrDesign> };
export type QrGalleryItem = QrPreset & { image: string };

/** Colours worth offering for the main colour, from the brand and the menu. */
export const ACCENT_SWATCHES = [
  "#C9A24A",
  "#E06E00",
  "#FF8100",
  "#2563EB",
  "#0F766E",
  "#9F1239",
  "#6D28D9",
  "#1B1813",
];

function luminance(hex: string) {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);
  const lin = (c: number) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
  return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
}

export function contrast(a: string, b: string) {
  const [la, lb] = [luminance(a), luminance(b)];
  return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
}

/** Shown for what each template draws on the page itself rather than the card. */
export const USES_PAPER: Record<QrTemplate, boolean> = {
  classic: false,
  bold: false,
  minimal: true,
  elegant: true,
  frame: true,
  ticket: true,
};

/** The original look: what the server uses until a design is saved. */
export const DEFAULT_LOOK: Pick<
  QrDesign,
  "template" | "accent" | "paper" | "code" | "plate" | "text" | "subtext" | "font" | "module_style" | "show_badge" | "header_text"
> = {
  template: "classic",
  accent: "#2563EB",
  paper: "#FFFFFF",
  code: "#0F172A",
  plate: "#FFFFFF",
  text: "#FFFFFF",
  subtext: "#DBEAFE",
  font: "sans",
  module_style: "square",
  show_badge: true,
  header_text: "SCAN FOR MENU",
};
