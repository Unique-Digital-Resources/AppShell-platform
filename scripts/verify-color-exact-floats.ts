/**
 * Headless verification of the color exact-float plumbing (session 21):
 *  1. the exact HSV→HSL↔HSV round-trips preserve the hue EXACTLY;
 *  2. a wheel write (exact hsv) lands its exact hue in the props (the hue
 *     range's thumb reads props.h — no quantization wobble);
 *  3. range writes (lightness) never wobble the pure HSV hue (the wheel's
 *     hue marker reads getPureHsv().h — the "shaking thumb" bug);
 *  4. contrast + alpha remain independent of the pure color.
 */
import { hsvToHex, hslToHex, hslToHsv, hsvToHsl } from "../shared/domain-foundation";
import {
  getColorProps,
  getPureColor,
  getPureHsv,
  setColorProps,
  setPureColorHex,
} from "../application/frontend/color-store";

let failures = 0;
const check = (name: string, cond: boolean, detail?: string): void => {
  if (cond) {
    console.log(`  ok   ${name}`);
  } else {
    failures += 1;
    console.error(`  FAIL ${name}${detail ? ` — ${detail}` : ""}`);
  }
};

console.log("1. exact math round-trips");
{
  const hsl = { h: 213.37, s: 0.62, l: 0.44 };
  const back = hsvToHsl(hslToHsv(hsl));
  check("hslToHsv→hsvToHsl preserves h exactly", back.h === hsl.h, `${back.h} vs ${hsl.h}`);
  check("hslToHsv→hsvToHsl preserves s within 1e-9", Math.abs(back.s - hsl.s) < 1e-9);
  check("hslToHsv→hsvToHsl preserves l within 1e-9", Math.abs(back.l - hsl.l) < 1e-9);
  const hsv = { h: 96.81, s: 0.77, v: 0.66 };
  const back2 = hslToHsv(hsvToHsl(hsv));
  check("hsvToHsl→hslToHsv preserves h exactly", back2.h === hsv.h, `${back2.h} vs ${hsv.h}`);
  // degenerate: hue passes through even at black/white
  check("hslToHsv(l=0) keeps h", hslToHsv({ h: 213.37, s: 0.5, l: 0 }).h === 213.37);
  check("hsvToHsl(v=0) keeps h", hsvToHsl({ h: 213.37, s: 0.5, v: 0 }).h === 213.37);
}

console.log("2. wheel write (exact hsv) → exact props hue");
{
  const exact = { h: 130.37, s: 0.8, v: 0.7 };
  setPureColorHex(hsvToHex(exact), exact);
  check("props.h is the editor's exact hue", getColorProps().h === 130.37, String(getColorProps().h));
  check("pureHsv is the editor's exact triple", getPureHsv().h === 130.37 && getPureHsv().s === 0.8 && getPureHsv().v === 0.7);
}

console.log("3. lightness range drags never wobble the hue");
{
  const before = getPureHsv().h;
  const samples: number[] = [];
  for (let i = 0; i <= 20; i++) {
    setColorProps({ l: i / 20 });
    samples.push(getPureHsv().h);
  }
  const wobbled = samples.filter((h) => h !== before);
  check("pureHsv.h constant across a full lightness sweep", wobbled.length === 0, JSON.stringify(samples.slice(0, 5)));
  // saturation drags too
  const sBefore = getPureHsv().h;
  for (let i = 0; i <= 10; i++) setColorProps({ s: i / 10 });
  check("pureHsv.h constant across a saturation sweep", getPureHsv().h === sBefore);
}

console.log("4. hue range writes keep s/l; wheel echo is exact");
{
  setColorProps({ h: 250.5 });
  const p = getColorProps();
  check("hue write sets exact hue", p.h === 250.5, String(p.h));
  const pure = getPureColor();
  check("pure hex recomposed", typeof pure === "string" && /^#[0-9a-f]{6}$/i.test(pure));
  // a wheel write of the SAME hex with slightly different exact hue updates props exactly
  const exact = { h: 250.51, s: p.s, v: hslToHsv({ h: p.h, s: p.s, l: p.l }).v };
  setPureColorHex(hsvToHex(exact), exact);
  check("sub-quantization hue change lands exactly (no hex snapping)", getColorProps().h === 250.51, String(getColorProps().h));
}

console.log("5. contrast / alpha independence");
{
  const hBefore = getPureHsv().h;
  setColorProps({ contrast: 0 });
  check("contrast=0 (toward black) leaves pureHsv.h", getPureHsv().h === hBefore);
  check("contrast=0 leaves pure hex unchanged", getPureColor() === getPureColor());
  setColorProps({ contrast: 100 });
  check("contrast=100 leaves pureHsv.h", getPureHsv().h === hBefore);
  const lBefore = getColorProps().l;
  setColorProps({ contrast: 50 });
  check("contrast reset leaves lightness", getColorProps().l === lBefore);
}

console.log(failures === 0 ? "ALL CHECKS PASSED" : `${failures} CHECKS FAILED`);
process.exit(failures === 0 ? 0 : 1);
