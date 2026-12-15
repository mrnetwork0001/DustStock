import { loadFont as loadDisplay } from "@remotion/google-fonts/Fraunces";
import { loadFont as loadSans } from "@remotion/google-fonts/Manrope";
import { loadFont as loadMono } from "@remotion/google-fonts/DMMono";

/** DustStock's three families, as on duststock.vercel.app: Fraunces, Manrope, DM Mono. */
loadDisplay("italic", { weights: ["400", "500"], subsets: ["latin"] });
export const display = loadDisplay("normal", { weights: ["400", "500"], subsets: ["latin"] }).fontFamily;
export const sans = loadSans("normal", { weights: ["400", "500", "600", "700"], subsets: ["latin"] }).fontFamily;
export const mono = loadMono("normal", { weights: ["400", "500"], subsets: ["latin"] }).fontFamily;

/** DustStock's palette, from src/app/globals.css (@theme). Lime is the one accent: where dust becomes solid. */
export const C = {
  ink: "#0a0f0d",
  panel: "#101815",
  panel2: "#17221e",
  line: "#25342e",
  bone: "#f1eee4",
  mute: "#a3afa8",
  faint: "#6b7871",
  lime: "#c8f751",
  dust: "#e8d9a8",
  down: "#ff8370",
  boneInk: "#0a0f0d",
  boneMute: "#59635d",
  boneLine: "#d6d1c1",
};
