// What "size" means on each part type (ROADMAP decision 2026-12-05). Size
// holds only the fitting measurement, the thing that decides whether a
// replacement fits; everything else goes to the catalog part's `details`.
// Drivetrain speeds live in drivetrain.ts.
//   Tires:     "29 x 2.4in", "27.5 x 2.6in", "700 x 38c", "650b x 47mm"
//   Rotors:    "180mm, Centerlock", "160mm, 6-bolt" (just "180mm" when the mount is unknown)
//   Handlebar: "780mm, 31.8mm clamp" (drop bars too: "420mm, 31.8mm clamp")
//   Stem:      "50mm, 31.8mm clamp"
//   Seatpost:  "31.6mm, 150mm travel" (dropper), "27.2 x 350mm" (rigid), or just "27.2mm"
//   Crankset:  "170mm, 32T", "172.5mm, 50/34T"
//   Rims:      "29in, 30mm inner, 32H"          Hubs: "15x110mm Boost, 32H, Centerlock" (rear adds HG / XD / XDR / MicroSpline)
//   Fork:      "29in, 140mm, 44mm offset, 15x110mm Boost"   Rear shock: "210 x 55mm"
//   Bottom bracket: "BSA 73mm, 24mm" / "PF92, DUB"           Brakes: "Hydraulic, 4-piston" / "Mechanical disc" / "Rim, caliper"
//   Saddle "143mm" (width), grips "135mm" (length), bar tape "3mm", headset "ZS44/ZS56", seatpost clamp "34.9mm",
//   battery "625Wh", motor "85Nm", chainring "42T".
//   No size (text goes to details): frame, charger, display and other small parts (NO_SIZE below).
// Parts that change with frame size: see sizeByFrame() and frame-sizes.ts.
import { normalizeSpeedPart } from '@/lib/drivetrain';
import { parseByFrameSize, sortFrameSizes } from '@/lib/frame-sizes';

type PartText = { name?: string | null; series?: string | null; model?: string | null; size?: string | null; details?: string | null };

export const isTire = (name: string | null | undefined) => /^\s*((front|rear)\s+)?(tire|tyre)s?\s*$/i.test(name || '');
export const isRotor = (name: string | null | undefined) => /^\s*((front|rear)\s+)?(brake\s+)?rotors?\s*$/i.test(name || '');
export const isHandlebar = (name: string | null | undefined) => /^\s*(handle\s*bars?|bars?)\s*$/i.test(name || '');
export const isStem = (name: string | null | undefined) => /^\s*stems?\s*$/i.test(name || '');
export const isSeatpost = (name: string | null | undefined) => /^\s*(seat\s*post|dropper(\s+post)?)s?\s*$/i.test(name || '');
export const isCrankset = (name: string | null | undefined) => /^\s*(crank\s*set|cranks?)s?\s*$/i.test(name || '');
/** Part types whose size is a cockpit or crank measurement (and may change with frame size). */
export const isFitPart = (name: string | null | undefined) => isHandlebar(name) || isStem(name) || isSeatpost(name) || isCrankset(name);

type Read = { size: string; used: string[] } | null;

// Bar clamp: 25.4 / 31.8 / 35, but not "35mm rise".
const CLAMP = /(?<![\d.])(25\.4|31\.8|35)(?:\s*mm)?(?!\s*(?:mm\s*)?(?:rise|reach|drop|length|offset|travel|x\s*\d))(?![\d.])/i;
const clampOf = (s: string) => { const m = s.match(/b\s*:\s*(25\.4|31\.8|35)\s*(?:mm)?/i) ?? s.match(/(25\.4|31\.8|35)\s*(?:mm)?\s*(?:clamp|bar bore|bore)/i) ?? s.match(/\d{3}\s*(?:mm)?\s*x\s*(25\.4|31\.8|35)(?![\d.])(?:\s*mm)?/i) ?? s.match(/(?<![\d.])(25\.4|31\.8|35)\s*x\s*\d{3}\s*mm/i) ?? s.match(CLAMP); return m ? { v: m[1], t: m[0] } : null; };

function handlebarSize(s: string): Read {
  const used: string[] = [];
  const c = clampOf(s); if (c) used.push(c.t);
  const w = s.match(/w\s*:\s*(\d{3})\s*mm/i) ?? s.match(/(?:width\s*)?(?<![\d.\-–])(\d{3})\s*mm(?:\s*width)?(?!\s*(?:rise|drop|reach|-|–))/i) ?? s.match(/(\d{3})\s*x\s*(?:25\.4|31\.8|35)/i);
  const wcm = !w ? s.match(/(?<![\d.-])(3[6-9]|4[0-9])\s*cm\b(?!\s*(?:-|–|\/))/i) : null;
  let width: string | null = null;
  if (w && +w[1] >= 340 && +w[1] <= 860) { width = `${w[1]}mm`; used.push(w[0]); }
  else if (wcm) { width = `${+wcm[1] * 10}mm`; used.push(wcm[0]); }
  const parts = [width, c ? `${c.v}mm clamp` : null].filter(Boolean);
  return parts.length ? { size: parts.join(', '), used } : null;
}

function stemSize(s: string): Read {
  const used: string[] = [];
  const c = clampOf(s); if (c) used.push(c.t);
  const rest = c ? s.replace(c.t, ' ') : s;
  const l = rest.match(/l\s*:\s*(\d{2,3})\s*mm/i) ?? rest.match(/length\s*(\d{2,3})\s*mm/i) ?? rest.match(/(?<![\d.-])(\d{2,3})\s*mm(?:\s*length)?(?!\s*(?:-|–|rise|offset|\())/i);
  let len: string | null = null;
  if (l && +l[1] >= 25 && +l[1] <= 150) { len = `${l[1]}mm`; used.push(l[0]); }
  const parts = [len, c ? `${c.v}mm clamp` : null].filter(Boolean);
  return parts.length ? { size: parts.join(', '), used } : null;
}

function seatpostSize(s: string): Read {
  const used: string[] = [];
  const d = s.match(/(?<![\d.])(25\.4|27\.2|30\.9|31\.6|34\.9)\s*(?:mm)?(?:\s*x\s*(\d{3})\s*mm)?/i);
  if (d) used.push(d[0]);
  const dropper = /dropper|travel/i.test(s);
  const tr = dropper ? s.match(/(?<![\d.-])(\d{2,3})\s*mm\s*(?:\(\s*[^)]*\)\s*)?travel/i) ?? s.match(/travel\s*(\d{2,3})\s*mm/i) : null;
  if (tr) used.push(tr[0]);
  const len = !dropper && !d?.[2] ? s.match(/(?<![\d.-])(2[5-9]\d|[34]\d\d)\s*mm(?:\s*length)?(?!\s*(?:-|–|\())/i) : null;
  if (len) used.push(len[0]);
  if (!d) return tr ? { size: `${tr[1]}mm travel`, used } : null;
  if (tr) return { size: `${d[1]}mm, ${tr[1]}mm travel`, used };
  const l = d[2] ?? len?.[1];
  return { size: l ? `${d[1]} x ${l}mm` : `${d[1]}mm`, used };
}

function cranksetSize(s: string): Read {
  const used: string[] = [];
  const l = s.match(/(?<![\d.\/-])(1[5-8]\d(?:\.5)?)\s*mm(?:\s*(?:length|arms?))?(?!\s*(?:-|–|\/|\())/i) ?? s.match(/(?<![\d.-])(1[5-8]\d(?:\.5)?)\s*mm\s*length/i);
  if (l) used.push(l[0]);
  let rings: string | null = null;
  const two = s.match(/(?<![\d.])(\d{2})\s*\/\s*(\d{2})(?:\s*\/\s*(\d{2}))?\s*t?\b/i);
  const one = s.match(/(?<![\d.\/])(2[4-9]|[345]\d)\s*t\b/i);
  if (two && +two[1] >= 20 && +two[2] >= 20) { rings = `${[two[1], two[2], two[3]].filter(Boolean).map(Number).sort((a, b) => b - a).join('/')}T`; used.push(two[0]); }
  else if (one) { rings = `${one[1]}T`; used.push(one[0]); }
  const parts = [l ? `${l[1]}mm` : null, rings].filter(Boolean);
  return parts.length ? { size: parts.join(', '), used } : null;
}

// [is this type, reader, regex for the value that changes by frame size, how to label that value for the reader]
const FIT_READERS: [(n: string | null | undefined) => boolean, (s: string) => Read, string, (v: string, text: string) => string][] = [
  [isHandlebar, handlebarSize, String.raw`\d{3}\s*mm|\d{2}\s*cm`, (v) => (/cm/.test(v) ? v : `${v} width`)],
  [isStem, stemSize, String.raw`\d{2,3}\s*mm`, (v) => `length ${v}`],
  [isSeatpost, seatpostSize, String.raw`\d{2,3}\s*mm\s*travel(?:\s*\/\s*[\d.]+\s*x\s*\d{3}\s*mm)?(?:,\s*\d{3}\s*mm\s*length)?|\d{2,3}\s*mm(?:\s*length)?`, (v, text) => (/travel/.test(v) ? v : /dropper|travel/i.test(text) ? `${v} travel` : `${v} length`)],
  [isCrankset, cranksetSize, String.raw`1[5-8]\d(?:\.5)?\s*mm`, (v) => v],
];

/**
 * Bar, stem, seatpost and crank sizes that change with frame size. Returns the
 * size for each frame size named in the text (null when none is), the size
 * for frame sizes not listed (or just what they all share, e.g. "31.8mm
 * clamp"), and the leftover text for details.
 */
export function sizeByFrame(name: string | null | undefined, input: string | null | undefined, universe: string[] = []): { base: string | null; bySize: Record<string, string> | null; details: string | null } {
  const reader = FIT_READERS.find(([is]) => is(name));
  const raw = (input || '').trim();
  if (!reader || !raw) return { base: null, bySize: null, details: null };
  const [, read, value, label] = reader;
  // "B:35mm, L:50mm, R:30mm, W:800mm" notation: B = clamp, L = length (not Large), R = rise, W = width, D = drop.
  const text = /\bB\s*:\s*\d/i.test(raw)
    ? raw.replace(/\bL\s*:\s*/g, 'length ').replace(/\bW\s*:\s*/g, 'width ').replace(/\bR\s*:\s*/g, 'rise ').replace(/\bD\s*:\s*/g, 'drop ')
    : raw;
  const { bySize: values, used } = parseByFrameSize(text, value, universe);
  let rest = text;
  for (const u of used) rest = rest.replace(u, ' ');
  const base = read(rest);
  const keys = Object.keys(values);
  let bySize: Record<string, string> | null = null;
  if (keys.length >= 2 || (keys.length === 1 && base)) {
    bySize = {};
    for (const k of keys) { const r = read(`${label(values[k], text)}, ${rest}`); if (r) bySize[k] = r.size; }
    if (!Object.keys(bySize).length) bySize = null;
  }
  return { base: base?.size ?? null, bySize, details: leftovers(rest, base?.used ?? []) };
}

// ---- Stage 3: the rest of the bike ----
const nameIs = (re: RegExp) => (name: string | null | undefined) => re.test((name || '').trim());
export const isRim = nameIs(/^((front|rear)\s+)?rims?$/i);
export const isHub = nameIs(/^((front|rear)\s+)?hubs?$/i);
export const isFork = nameIs(/^(suspension\s+)?fork$/i);
export const isShock = nameIs(/^(rear\s+)?shock$/i);
export const isBottomBracket = nameIs(/^(bottom\s*bracket|bb)$/i);
export const isBrake = nameIs(/^((front|rear)\s+)?brakes?(\s+calipers?)?$/i);
export const isBrakeLever = nameIs(/^brake\s+levers?$/i);
export const isSaddle = nameIs(/^saddle$/i);
export const isGrips = nameIs(/^grips?$/i);
export const isBarTape = nameIs(/^bar\s*tape$/i);
export const isHeadset = nameIs(/^headset$/i);
export const isSeatClamp = nameIs(/^(seat\s*post\s+clamp|seat\s*clamp|seat\s+binder)$/i);
export const isBattery = nameIs(/^battery$/i);
export const isMotor = nameIs(/^motor$/i);
export const isChainring = nameIs(/^chainrings?$/i);
/** Part types with no size: their size text goes to details. */
export const NO_SIZE = /^(frame|frameset|charger|display|pedals?|spokes?|spokes\/nipples|nipples|chain\s*guide|dropper\s+remote|kickstand|fenders?|mudguards?|(tail|head)?lights?|(cargo\s+)?rack|(system\s+)?controller|rim\s+strips?|valves?|tubeless\s+sealant|battery\s+lock|micro\s+remote|chain\s*case)$/i;
export const isNoSizePart = (name: string | null | undefined) => NO_SIZE.test((name || '').trim());

const found = (used: string[], m: RegExpMatchArray | null | undefined) => { if (m) used.push(m[0]); return m; };

function wheelOf(s: string, used: string[]): string | null {
  const m = found(used, s.match(/(?<![\d.])(29|27\.5|26|24|20|16)\s*(?:in\b|["˝”]|er\b|-inch\b|\s*inch\b)/i) ?? s.match(/(?<![\d.])(700|650)\s*(c|b)\b/i) ?? s.match(/^\s*(29|27\.5)\s*(?=,|$)/));
  if (!m) return null;
  return /^(700|650)$/.test(m[1]) ? `${m[1]}${m[2].toLowerCase()}` : `${m[1]}in`;
}
function holesOf(s: string, used: string[]): string | null {
  const m = found(used, s.match(/(?<![\d.])(1[6-9]|2\d|3\d|40)\s*-?\s*(?:h\b|holes?\b|hole\b|spokes?\b)/i));
  return m ? `${m[1]}H` : null;
}
/** "15x110mm Boost", "12x142mm", "QR 100mm", "Thru-axle". */
function axleOf(s: string, used: string[], front?: boolean): string | null {
  const ta = found(used, s.match(/(?<![\d.])(9|10|12|15|20)\s*(?:mm)?\s*[x×]\s*(100|110|135|141|142|148|150|157|177|197)\s*(?:mm)?/i));
  const boostWord = found(used, s.match(/\bboost\s*(?:110|148|141)?\b/i));
  if (ta) found(used, s.match(/\bthru[\s-]*axle\b|\bTA\b/i));
  if (ta) return `${ta[1]}x${ta[2]}mm${(ta[2] === '110' && ta[1] === '15') || (ta[2] === '148' && ta[1] === '12') ? ' Boost' : ''}`;
  if (/\b(qr|quick[\s-]*release)\b/i.test(s) || /\b5\s*mm\s*qr\b/i.test(s)) {
    found(used, s.match(/\b(?:5\s*mm\s*)?(?:qr|quick[\s-]*release)\b(?:\s*x)?/i));
    const w = s.match(/(?<![\d.])(100|130|135|141)\s*mm\b/i) ?? s.match(/\bboost\s*(141)\b/i);
    if (w && !/^boost/i.test(w[0])) used.push(w[0]);
    return w ? `QR ${w[1]}mm` : 'QR';
  }
  if (boostWord) { const w = boostWord[0].match(/110|148/)?.[0]; return w === '110' || (!w && front) ? '15x110mm Boost' : w === '148' || (!w && front === false) ? '12x148mm Boost' : null; }
  if (found(used, s.match(/\bthru[\s-]*axle\b|\bTA\b/i))) return 'Thru-axle';
  return null;
}
function freehubOf(s: string, used: string[]): string | null {
  if (found(used, s.match(/micro\s*-?\s*spline(\s*(driver|freehub)(\s*body)?)?/i))) return 'MicroSpline';
  if (found(used, s.match(/\bxdr\b(\s*(driver|freehub)(\s*body)?)?/i))) return 'XDR';
  if (found(used, s.match(/\bxd\b(\s*(driver|freehub)(\s*body)?)?/i))) return 'XD';
  if (found(used, s.match(/\bhg\b(\s*(steel|alloy))?(\s*(driver|freehub)(\s*body)?)?|shimano\s*(?:8\/9\/10|8\/9|9\/10|10\/11|11)(?:\s*-?\s*(?:speed|sp|s))?\s*(?:road\s*)?(?:compatible\s*)?(?:driver|freehub)?(\s*body)?/i))) return 'HG';
  if (found(used, s.match(/\bfreewheel\b|\bthread(?:ed)?[\s-]*on\b/i))) return 'Freewheel';
  return null;
}

function rimSize(s: string, ctx: BikeContext): Read {
  const used: string[] = [];
  const wheel = wheelOf(s, used);
  const inner = found(used, s.match(/(?<![\d.])(\d{2}(?:\.\d)?)\s*mm\s*(?:inner|internal|inside|id\b|i\.d\.)(?:\s*width)?/i) ?? s.match(/(?:inner|internal)\s*(?:rim\s*)?(?:width)?\s*:?\s*(\d{2}(?:\.\d)?)\s*mm/i) ?? s.match(/\bi(\d{2})\b/i) ?? s.match(/(?<![\d.x×])(1[3-9]|[2-4]\d)\s*mm\b(?!\s*(?:deep|depth|height|tall|profile|rotor|offset))/i));
  const holes = holesOf(s, used);
  const innerOk = inner && +inner[1] >= 13 && +inner[1] <= 45 ? `${num(inner[1])}mm inner` : null;
  if (!innerOk && !holes) return null;
  return { size: [wheel ?? (ctx.wheel ? `${ctx.wheel}in` : null), innerOk, holes].filter(Boolean).join(', '), used };
}
function hubSize(s: string, name: string): Read {
  const used: string[] = [];
  const front = /front/i.test(name) ? true : /rear/i.test(name) ? false : undefined;
  const axle = axleOf(s, used, front);
  const holes = holesOf(s, used);
  const mm = s.match(/\bcent(?:er|re)\s*-?\s*lock\b|\bc-?lock\b|\b(?:6|six)[\s-]*bolt\b/i);
  if (mm) used.push(mm[0]);
  const mount = rotorMount(mm?.[0]);
  const fh = front ? null : freehubOf(s, used);
  const parts = [axle, holes, mount, fh].filter(Boolean);
  return parts.length ? { size: parts.join(', '), used } : null;
}
function forkSize(s: string, ctx: BikeContext): Read {
  const used: string[] = [];
  const wheel = wheelOf(s, used);
  const offset = found(used, s.match(/(?<![\d.])(\d{2}(?:\.\d)?)\s*(?:mm)?\s*(?:offset|rake)/i) ?? s.match(/(?:offset|rake)\s*:?\s*(\d{2}(?:\.\d)?)\s*mm/i));
  const axle = axleOf(s.replace(offset?.[0] ?? '\u0000', ' '), used, true);
  let rest = s; for (const u of used) rest = rest.replace(u, ' ');
  const tr = found(used, rest.match(/(?<![\d.x×])(\d{2,3})\s*mm\s*(?:of\s*)?travel/i) ?? rest.match(/travel\s*:?\s*(\d{2,3})\s*mm/i) ?? rest.match(/(?<![\d.x×\/-])(\d{2,3})\s*mm(?!\s*(?:offset|rake|axle|steerer|thru|x|[\d.]))/i));
  const travel = tr && +tr[1] >= 30 && +tr[1] <= 220 ? `${tr[1]}mm` : null;
  if (tr && !travel) used.pop();
  if (!travel && !offset && !axle) return null;
  return { size: [wheel ?? (ctx.wheel ? `${ctx.wheel}in` : null), travel, offset ? `${num(offset[1])}mm offset` : null, axle].filter(Boolean).join(', '), used };
}
function shockSize(s: string): Read {
  const used: string[] = [];
  const m = found(used, s.match(/(?<![\d.])(1[5-9]\d|2[0-5]\d)(?:\.\d)?\s*(?:mm)?\s*[x×\/]\s*(\d{2}(?:\.\d)?)\s*(?:mm)?/i));
  if (!m || +m[2] < 25 || +m[2] > 80) return null;
  return { size: `${m[1]} x ${num(m[2])}mm`, used };
}
function bottomBracketSize(s: string, model?: string | null): Read {
  const used: string[] = [];
  const both = `${s} | ${model ?? ''}`;
  let shell: string | null = null;
  const pick = (re: RegExp, v: string) => { if (shell) return; const m = both.match(re); if (m) { if (s.includes(m[0])) used.push(m[0]); shell = v; } };
  pick(/\bT\s*-?\s*47\b(\s*(?:threaded|bb))?/i, 'T47');
  pick(/\bBB\s*386\s*(?:evo)?\b/i, 'BB386EVO');
  pick(/\bPF\s*-?\s*30\b|\bpress\s*-?\s*fit\s*30\b/i, 'PF30');
  pick(/\bBB\s*30\b/i, 'BB30');
  pick(/\b(?:PF|BB)\s*-?\s*86\b/i, 'PF86');
  pick(/\b(?:PF|BB)\s*-?\s*92\b/i, 'PF92');
  pick(/\b(?:PF|BB)\s*-?\s*(?:41|89\.5|107)\b/i, 'Press-fit');
  pick(/\bITA\b|\bitalian\b/i, 'ITA');
  pick(/\bBSA\b|\bthreaded\b|\benglish\b|\bJIS\b(?!\s*taper)/i, 'BSA');
  pick(/\bpress\s*-?\s*fit\b/i, 'Press-fit');
  for (const w of s.matchAll(/\bBSA\b|\bthreaded\b|\benglish\b/gi)) if ((shell as string | null)?.startsWith('BSA')) used.push(w[0]);
  const width = both.match(/(?<![\d.])(68\s*\/\s*73|68|73|83|100)\s*mm\b(?!\s*(?:spindle|axle))/i) ?? both.match(/\bBSA\s*(68|73|83)\b/i);
  if (width && (shell === 'BSA' || shell === 'ITA' || !shell)) { if (s.includes(width[0])) used.push(width[0]); shell = `${shell ?? 'BSA'} ${width[1].replace(/\s/g, '')}mm`; }
  let spindle: string | null = null;
  const sp = (re: RegExp, v: string) => { if (spindle) return; const m = both.match(re); if (m) { if (s.includes(m[0])) used.push(m[0]); spindle = v; } };
  sp(/\bDUB(\s*wide)?\b/i, 'DUB');
  sp(/\bGXP\b/i, 'GXP');
  sp(/\bhollow\s*tech(\s*ii|\s*2)?\b|(?<![\d.])24\s*mm(\s*(?:spindle|axle))?/i, '24mm');
  sp(/(?<![\d.])30\s*mm(\s*(?:spindle|axle))?/i, '30mm');
  sp(/\bsquare[\s-]*taper\b|\bJIS\s*taper\b/i, 'Square taper');
  sp(/\boctalink\b/i, 'Octalink');
  sp(/\bISIS\b/i, 'ISIS');
  if (spindle === 'Square taper') { const l = s.match(/(?<![\d.])(1[0-3]\d(?:\.\d)?)\s*mm(\s*(?:spindle|axle))?/i); if (l) { used.push(l[0]); spindle = `Square taper ${num(l[1])}mm`; } }
  const parts = [shell, spindle].filter(Boolean);
  return parts.length ? { size: parts.join(', '), used } : null;
}
function brakeSize(s: string, model: string | null | undefined, lever: boolean): Read {
  const used: string[] = [];
  const both = `${s} ${model ?? ''}`;
  let type: string | null = null;
  const m = (re: RegExp) => { const x = s.match(re); if (x) used.push(x[0]); return x ?? both.match(re); };
  if (m(/\bv[\s-]*brake\b|\blinear[\s-]*pull\b/i)) type = 'Rim, V-brake';
  else if (m(/\bcantilever\b/i)) type = 'Rim, cantilever';
  else if (m(/\bcoaster\b/i)) type = 'Coaster';
  else if (m(/\bhydraulic\b|\bhydro\b/i)) type = 'Hydraulic';
  else if (m(/\bmechanical\b|\bcable[\s-]*(?:actuated|pull)\b/i)) type = lever ? 'Mechanical' : 'Mechanical disc';
  else if (!/\bdisc\b/i.test(both) && m(/\bdual[\s-]*pivot(?:\s*caliper)?\b|\bside[\s-]*pull\b|\brim\s*brake\b|\brim\s*caliper\b/i)) type = 'Rim, caliper';
  // Known hydraulic families by model name (Shimano MT/BR-M/Deore/SLX/XT, SRAM Code/Guide/Maven/Level/DB/HRD, Tektro HD, Magura MT).
  else if (/\b(MT\d{3}|BR-?[MU]\d|deore|slx|xtr?|code|guide|g2|maven|level|db[48]|hrd|HD-?[A-Z]?\d{3}|motive|tech\s*4)\b/i.test(model ?? '')) type = 'Hydraulic';
  if (type) { const d = s.match(/\bdisc(\s*brakes?)?\b/i); if (d) used.push(d[0]); }
  let pistons: string | null = null;
  if (!lever && (type === 'Hydraulic' || !type)) {
    const p = s.match(/\b([2-6])\s*-?\s*(?:pistons?|p)\b/i) ?? s.match(/\b(dual|two|twin|quad|four)[\s-]*pistons?\b/i) ?? (model ?? '').match(/\b([2-6])\s*-?\s*(?:pistons?|p)\b/i);
    if (p) { if (s.includes(p[0])) used.push(p[0]); pistons = `${/dual|two|twin/i.test(p[1]) ? 2 : /quad|four/i.test(p[1]) ? 4 : p[1]}-piston`; }
  }
  if (lever && type === 'Hydraulic') { const b = s.match(/\bbrake\s*lever\b/i); if (b) used.push(b[0]); }
  if (!type && pistons && +pistons[0] >= 4) type = 'Hydraulic';
  if (!type) return null;
  return { size: [type, pistons].filter(Boolean).join(', '), used };
}
const one = (re: RegExp, fmt: (m: RegExpMatchArray) => string | null) => (s: string): Read => { const m = s.match(re); const v = m ? fmt(m) : null; return v && m ? { size: v, used: [m[0]] } : null; };
function saddleSize(s: string, model?: string | null): Read {
  let all = [...s.matchAll(/(?<![\d.])(1[2-8]\d)\s*(?:mm(?:\s*width)?|x\s*\d{3}\s*mm)/gi)];
  if (!all.length) all = [...s.matchAll(/(?:^|,\s*)(1[2-8]\d)(?=\s*(?:,|$))/g)];
  if (!all.length) { const m = (model ?? '').match(/\b(1[2-8]\d)\s*(?:mm)?$/); if (m) return { size: `${m[1]}mm`, used: [] }; }
  if (!all.length) return null;
  const ws = new Set(all.map((x) => x[1]));
  if (ws.size !== 1 || /\d\s*\/\s*1[2-8]\d/.test(s)) return null;
  return { size: `${all[0][1]}mm`, used: all.map((x) => x[0]) };
}
function headsetSize(s: string): Read {
  const codes = [...s.matchAll(/\b(ZS|IS|EC|ZS)\s*(\d{2}(?:\.\d)?)(?:\s*\/\s*(?:28\.6|30|33|40|\d{2}(?:\.\d)?))?/gi)];
  if (codes.length) return { size: codes.slice(0, 2).map((c) => `${c[1].toUpperCase()}${c[2]}`).join('/'), used: codes.map((c) => c[0]) };
  const tap = s.match(/\btapered\b/i);
  if (tap) return { size: 'Tapered', used: [tap[0]] };
  const st = s.match(/1\s*-\s*1\/8\s*(?:["˝”]|in\b|inch\b)?/i);
  if (st) return { size: '1-1/8in', used: [st[0]] };
  return null;
}
const OTHER_READERS: [(n: string | null | undefined) => boolean, (s: string, name: string, model: string | null | undefined, ctx: BikeContext) => Read][] = [
  [isRim, (s, _n, _m, ctx) => rimSize(s, ctx)],
  [isHub, (s, n) => hubSize(s, n)],
  [isFork, (s, _n, _m, ctx) => forkSize(s, ctx)],
  [isShock, (s) => shockSize(s)],
  [isBottomBracket, (s, _n, m) => bottomBracketSize(s, m)],
  [isBrake, (s, _n, m) => brakeSize(s, m, false)],
  [isBrakeLever, (s, _n, m) => brakeSize(s, m, true)],
  [isSaddle, (s, _n, m) => saddleSize(s, m)],
  [isGrips, one(/(?<![\d.])(\d{3})\s*(?:x\s*\d{2}\s*)?mm(?:\s*(?:long|length))?/i, (m) => (+m[1] >= 90 && +m[1] <= 160 ? `${m[1]}mm` : null))],
  [isBarTape, one(/(?<![\d.])(\d(?:\.\d)?)\s*mm(?:\s*thick(?:ness)?)?/i, (m) => (+m[1] >= 1.5 && +m[1] <= 4.5 ? `${num(m[1])}mm` : null))],
  [isHeadset, (s) => headsetSize(s)],
  [isSeatClamp, one(/(?<![\d.])(2[5-9]\.\d|3\d\.\d)\s*(?:mm)?(?:\s*(?:id|i\.d\.|inner))?/i, (m) => `${num(m[1])}mm`)],
  [isBattery, one(/(?<![\d.])(\d{3,4})\s*-?\s*wh\b/i, (m) => `${m[1]}Wh`)],
  [isMotor, one(/(?<![\d.])(\d{2,3})\s*-?\s*nm\b(?:\s*(?:of\s*)?torque)?/i, (m) => `${m[1]}Nm`)],
  [isChainring, one(/(?<![\d.\/])(\d{2})\s*-?\s*t(?:eeth|ooth)?\b/i, (m) => (+m[1] >= 22 && +m[1] <= 58 ? `${m[1]}T` : null))],
];
/** Parts covered by stage 3 (sized or no-size). */
export const isOtherSizedPart = (name: string | null | undefined) => OTHER_READERS.some(([is]) => is(name));

/** Size for rims, hubs, forks, shocks, BB, brakes and small parts; null when it can't be read. */
export function otherPartSize(name: string | null | undefined, text: string | null | undefined, model?: string | null, ctx: BikeContext = {}): { size: string; details: string | null } | null {
  const r = OTHER_READERS.find(([is]) => is(name));
  const s = (text || '').trim();
  if (!r || !s) return null;
  // Values listed per wheel size or frame size ("27.5 = 38mm offset, 29 = 44mm", "XS: 80mm travel"): later, by hand.
  if (/\b27\.5\b[^;]*\b29\b|\b29\b[^;]*\b27\.5\b/.test(s) && /(=|:|\(27\.5\)|\(29\))/.test(s)) return null;
  if (/(?:^|[\s;,])(XXS|XS|S|M|ML|L|XL|XXL|S[1-6])\s*:/.test(s)) return null;
  const out = r[1](s, name || '', model, ctx);
  return out ? { size: out.size, details: leftovers(s, out.used) } : null;
}

const num = (s: string) => String(+s); // "2.40" -> "2.4", "38" -> "38"

/** Tire size from text like "29x2.4in, EXO", "700x38c", '29"x2.4"', "650Bx2.3", "27.5 x 2.5in". */
export function tireSize(text: string | null | undefined, fallbackWheel?: string | null): { size: string; match: string } | null {
  const s = text || '';
  const m = s.match(/(?:\b(29|27\.5|26)\s*(?:\/|or)\s*)?\b(29|27\.5|26|24|20|16|700|650\s*b?)\s*(?:c\b|in\b|["˝”])?\s*[x×]\s*(\d{1,2}(?:\.\d{1,2})?)\s*(c\b|mm\b|in\b|["˝”])?/i);
  if (m) {
    // "27.5/29x2.35": both wheel sizes listed; the bike's wheel picks one.
    let wheel = (m[1] && fallbackWheel === m[1] ? m[1] : m[2]).toLowerCase().replace(/\s+/g, '');
    const width = m[3];
    if (+width < 5) {                         // inches
      if (wheel === '700') wheel = '29';
      if (wheel === '650b' || wheel === '650') wheel = '27.5';
      return { size: `${wheel} x ${num(width)}in`, match: m[0] };
    }
    if (+width < 18 || +width > 80) return null;
    if (wheel === '29' || wheel === '700') return { size: `700 x ${num(width)}c`, match: m[0] };
    if (wheel === '27.5' || wheel.startsWith('650')) return { size: `650b x ${num(width)}mm`, match: m[0] };
    return { size: `${wheel} x ${num(width)}mm`, match: m[0] };
  }
  // Width only ("2.35in"): needs the wheel from the bike's other tire.
  const w = s.match(/(?<![\d.x×])(\d\.\d{1,2})\s*(?:in\b|["˝”])/i) ?? s.match(/^\s*([12]\.\d{1,2})\b(?!\s*[x×])/);
  if (w && fallbackWheel && /^(29|27\.5|26|24|20)$/.test(fallbackWheel)) return { size: `${fallbackWheel} x ${num(w[1])}in`, match: w[0] };
  return null;
}

/** Rotor diameter + mount from text like "6-bolt, 180mm", "160mm, C-lock", "203mm". */
export function rotorSize(text: string | null | undefined, model?: string | null, fallbackMount?: string | null): { size: string; matches: string[] } | null {
  const s = text || '';
  const d = s.match(/\b(1[2-9]\d|2[0-3]\d)\s*mm\b/i) ?? s.match(/^\s*(1[2-9]\d|2[0-3]\d)\s*$/) ?? (model || '').match(/\b(1[2-9]\d|2[0-3]\d)\s*mm\b/i);
  if (!d) return null;
  const mountRe = /\bcent(?:er|re)\s*-?\s*lock\b|\bc-?lock\b|\b(?:6|six)[\s-]*bolt\b/i;
  const mm = s.match(mountRe);
  const mount = rotorMount(mm?.[0]) ?? rotorMount(model) ?? fallbackMount ?? null;
  const matches = [d[0]].filter((x) => s.includes(x));
  if (mm) matches.push(mm[0]);
  return { size: mount ? `${d[1]}mm, ${mount}` : `${d[1]}mm`, matches };
}

/** "Centerlock" or "6-bolt" from text (hub or rotor), else null. SRAM "CenterLine" is a rotor name, not a mount. */
export function rotorMount(text: string | null | undefined): 'Centerlock' | '6-bolt' | null {
  const s = text || '';
  if (/\bcent(?:er|re)\s*-?\s*lock\b|\bc-?lock\b/i.test(s)) return 'Centerlock';
  if (/\b(?:6|six)[\s-]*bolt\b|\bis\s*mount\b/i.test(s)) return '6-bolt';
  return null;
}

/** What's left of a size text once the measurement is taken out, tidied into "a, b, c" (commas inside brackets kept). */
function leftovers(text: string, used: string[]): string | null {
  let t = text;
  for (const u of used) t = t.replace(u, ' ');
  const parts: string[] = [];
  let cur = '', depth = 0;
  for (const ch of t) {
    if (ch === '(') depth++;
    if (ch === ')') depth = Math.max(0, depth - 1);
    if ((ch === ',' || ch === ';') && depth === 0) { parts.push(cur); cur = ''; } else cur += ch;
  }
  parts.push(cur);
  const tidy = (p: string) => {
    let x = p.replace(/\(\s*[|\/,;&\s]*\)/g, ' ').replace(/(^|\s)\d{2,3}\s*x(?=\s|$)/g, ' ').replace(/\s+/g, ' ').replace(/^(?:[\s:/&]|[-–](?!\d))+|[\s\-–:/&]+$/g, '');
    if (/^\(.*\)$/.test(x) && !/\)./.test(x.slice(0, -1).slice(x.indexOf(')')))) x = x.slice(1, -1).trim();
    return x;
  };
  const out = parts.map(tidy).filter((p) => /[a-z0-9]/i.test(p) && !/^(27\.5|29|26)(\s*or)?$/i.test(p));
  return out.length ? out.join(', ') : null;
}

const addDetails = (existing: string | null | undefined, extra: string | null) =>
  [existing?.trim(), extra].filter(Boolean).filter((v, i, a) => a.indexOf(v) === i).join('; ') || null;

/** Context from the rest of the bike, for parts that don't say everything themselves. */
export type BikeContext = { speed?: number | null; wheel?: string | null; rotorMount?: string | null; frameSizes?: string[] };

/** Every frame size the bike's parts name (so "S-M" can be read as S, M or S, ML, M as the bike has them). */
export function bikeFrameSizes(parts: PartText[]): string[] {
  const all: string[] = [];
  for (const p of parts) if (isFitPart(p.name)) all.push(...Object.keys(sizeByFrame(p.name, p.size).bySize ?? {}));
  return sortFrameSizes(all);
}

/** The bike's wheel size (from a tire, else a rim, wheel or fork) and rotor mount (from a hub or rotor). */
export function bikeContext(parts: PartText[]): Omit<BikeContext, 'speed'> {
  let wheel: string | null = null, mount: string | null = null;
  for (const p of parts) {
    if (!wheel && isTire(p.name)) wheel = tireSize(p.size)?.size.match(/^(29|27\.5|26|24|20)\b/)?.[1] ?? null;
    if (!wheel && /rim|fork|wheel/i.test(p.name || '')) {
      // Only when one wheel size is named: "27.5 = 37mm offset, 29 = 44mm offset" means it varies by frame size.
      const text = `${p.size ?? ''} ${p.model ?? ''}`;
      const named = new Set([...text.matchAll(/\b(29|27\.5)(?![\d.])/g)].map((x) => x[1]));
      if (named.size === 1) wheel = text.match(/\b(29|27\.5)\s*(?:in\b|["˝”]|er\b)/i)?.[1] ?? null;
    }
    if (!mount && /hub|rotor/i.test(p.name || '')) mount = rotorMount(p.size) ?? rotorMount(p.model);
  }
  return { wheel, rotorMount: mount, frameSizes: bikeFrameSizes(parts) };
}

/**
 * Rewrites a part to the size rules: drivetrain parts get "N-speed"
 * (drivetrain.ts); tires and rotors get their one-format size with the rest of
 * the old size text moved to `details`. A size that can't be read is left as
 * it was. Other part types are returned unchanged (later stages).
 */
export function normalizePartSize<T extends PartText>(part: T, ctx: BikeContext = {}): T & { details?: string | null; sizeVariants?: Record<string, string> } {
  const p: T & { details?: string | null; sizeVariants?: Record<string, string> } = normalizeSpeedPart(part, ctx.speed);
  const raw = (p.size || '').trim();
  if (!raw) return p;
  if (isTire(p.name)) {
    const t = tireSize(raw, ctx.wheel);
    if (!t) return p;
    return { ...p, size: t.size, details: addDetails(p.details, leftovers(raw, [t.match])) };
  }
  if (isRotor(p.name)) {
    const r = rotorSize(raw, p.model, ctx.rotorMount);
    if (!r) return p;
    return { ...p, size: r.size, details: addDetails(p.details, leftovers(raw, r.matches)) };
  }
  if (isNoSizePart(p.name)) return { ...p, size: null, details: addDetails(p.details, raw) };
  const o = otherPartSize(p.name, raw, [p.series, p.model].filter(Boolean).join(" "), ctx);
  if (o) return { ...p, size: o.size, details: addDetails(p.details, o.details) };
  // No measurement at all ("Steel rails", "Lock-on"): details, not a size.
  if (isOtherSizedPart(p.name) && !/\d/.test(raw)) return { ...p, size: null, details: addDetails(p.details, raw) };
  if (isFitPart(p.name)) {
    const f = sizeByFrame(p.name, raw, ctx.frameSizes);
    if (!f.base && !f.bySize) return p;
    return { ...p, size: f.base, details: addDetails(p.details, f.details), ...(f.bySize ? { sizeVariants: f.bySize } : {}) };
  }
  return p;
}
