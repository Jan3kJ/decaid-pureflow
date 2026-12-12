import { describe, expect, it } from 'vitest';
import { bagFields, titleCase } from './fields';
import type { BagLine, Turn } from './reading';

// The lines PP-OCRv6 tiny reads on four bags' photos (each scaled to the stored 1024 x 768 px), as
// src/beans/read.ts gives them in Chromium: text, score (two places) and box (whole pixels), in the
// detector's order. The last bag was photographed turned on its side and is read as taken.
const line = (text: string, score: number, x: number, y: number, width: number, height: number, turn: Turn = 0): BagLine => ({
  text,
  score,
  box: { x, y, width, height },
  turn,
});

const ELISABETH = [
  line('maldaner', 1, 517, 46, 168, 42),
  line('KAFFEEHAUS ESPRESSO', 0.97, 509, 82, 184, 26),
  line('ELISABETH', 1, 479, 178, 241, 67),
  line('HASELNUSS. KAKAO. NOUGAT', 0.93, 518, 239, 149, 25),
  line('Brasilien', 1, 521, 320, 136, 49),
];
const ABDUL = [
  line('maldaner', 1, 451, 40, 170, 39),
  line('OMNIROAST', 1, 489, 78, 89, 18),
  line('ABDUL', 1, 441, 181, 187, 66),
  line('Indonesien', 1, 446, 328, 173, 52),
];
const FEEL_THE_SUN = [
  line('FEEL THE SUN', 0.96, 482, 144, 141, 33),
  line('naturalG', 0.98, 485, 180, 66, 23),
  line('fully washed', 0.97, 485, 196, 89, 23),
  line('chocolate . vanilla ·bluebery', 0.93, 459, 264, 171, 30),
  line('aniko', 1, 364, 277, 69, 34),
  line('COrFEE ROASTEAS', 0.81, 371, 296, 60, 23),
];
const HONEY_DREAM = [
  line('Honey Dream', 1, 548, 157, 41, 164, 270),
  line('COFFEE ROASTERS', 0.97, 620, 154, 24, 135, 270),
  line('aniko', 1, 640, 148, 52, 143, 270),
  line('pfirsich', 0.99, 339, 166, 32, 63, 270),
  line('honigmelone', 1, 360, 165, 30, 97, 270),
  line('mandel', 1, 381, 166, 26, 59, 270),
];
// The bag with its name printed bottom to top, as the three passes of src/beans/read.ts give it:
// 'CANDYMAN' reads 'CDYMAN' and 'ETHIOPIEN - NATURAL' reads 'GIOPIEN-NATURAL'; 'mal' is a jar behind the bag.
const CANDYMAN = [
  line('backyard coffee', 1, 295, 192, 205, 28),
  line('CDYMAN', 0.91, 519, 594, 156, 376, 90),
  line('mal', 0.99, 723, 805, 45, 28),
  line('GIOPIEN-NATURAL', 0.94, 529, 829, 22, 111, 90),
];
// The Günter Coffee bag with a yellow label (e2e/fixtures/rwanda.jpg), stored at 768 x 1024 px: 'RWANDA'
// in light capitals on the label, 'Günter' in large letters at the foot ('Coffee' under it is not read).
const RWANDA = [
  line('RWANDA', 1, 176, 189, 232, 67),
  line('SHYIRA', 1, 256, 276, 81, 25),
  line('narural', 0.81, 255, 296, 83, 26),
  line('yabihu,Wentorn', 0.93, 264, 349, 87, 14),
  line('raho Trading Co', 0.92, 274, 381, 86, 19),
  line('1850-2300', 0.92, 258, 428, 67, 14),
  line('SINGLE', 0.95, 299, 507, 56, 20),
  line('PIHTER', 0.78, 200, 520, 43, 14),
  line('E', 0.95, 161, 556, 352, 226),
  line('Günter', 1, 203, 773, 279, 74),
  line('0', 0.57, 393, 586, 309, 305, 90),
];
// The same photo read at its full 1500 x 2000 px: 'RWANDA' again at the label's foot, cut off.
const RWANDA_FULL = [
  line('RWANDA', 1, 316, 352, 499, 162),
  line('SHYIRA', 1, 503, 536, 158, 52),
  line('ratrural', 0.91, 506, 583, 156, 42),
  line('Nyabihu, Westert', 0.95, 499, 683, 178, 26),
  line('arovince. Ruanda', 0.93, 507, 708, 176, 26),
  line('Muraho Trading Co', 0.96, 511, 751, 191, 29),
  line('Red Bourbon', 0.99, 509, 796, 133, 26),
  line('1860-2300m', 0.93, 502, 832, 152, 36),
  line('SINGLE ORIGIN', 0.97, 588, 992, 205, 39),
  line('PILTER', 0.81, 383, 1013, 95, 37),
  line('RWANDA', 1, 395, 1053, 358, 91),
  line('GERMAN', 1, 1034, 1396, 140, 40),
  line('ROASTING', 0.99, 1017, 1416, 170, 52),
  line('CHAMPION', 0.85, 1018, 1443, 164, 40),
  line('günter', 0.79, 330, 1455, 664, 339),
  line('2024/2025', 0.99, 1032, 1470, 132, 38),
  line('lill', 0.73, 342, 709, 150, 242, 270),
];

describe('bagFields on the four bags', () => {
  it.each([
    ['Elisabeth', ELISABETH, 'Elisabeth', 'Maldaner'],
    ['Abdul', ABDUL, 'Abdul', 'Maldaner'],
    ['Feel The Sun', FEEL_THE_SUN, 'Feel The Sun', 'Aniko'],
    ['Honey Dream, turned', HONEY_DREAM, 'Honey Dream', 'Aniko'],
  ])('%s: name and roaster with an empty catalogue', (_, lines, name, roaster) => {
    const fields = bagFields(lines);
    expect(fields).toMatchObject({ name, roaster });
    expect(fields.chips.slice(0, 2)).toEqual([name, roaster]);
  });

  it.each([
    ['Elisabeth', ELISABETH, 'Elisabeth', 'maldaner'],
    ['Abdul', ABDUL, 'Abdul', 'maldaner'],
    ['Feel The Sun', FEEL_THE_SUN, 'Feel The Sun', 'aniko'],
    ['Honey Dream, turned', HONEY_DREAM, 'Honey Dream', 'aniko'],
  ])("%s: the catalogue's roaster in its own spelling", (_, lines, name, roaster) => {
    const fields = bagFields(lines, ['aniko', 'maldaner']);
    expect(fields).toMatchObject({ name, roaster });
    expect(fields.chips.slice(0, 2)).toEqual([name, roaster]);
  });

  it('guesses the name from a turned line and the roaster from the upright line beside it', () => {
    expect(bagFields(CANDYMAN)).toEqual({
      name: 'Cdyman',
      roaster: 'Backyard Coffee',
      chips: ['Cdyman', 'Backyard Coffee', 'Mal', 'Giopien-Natural'],
    });
  });

  it('a line printed bottom to top has the next line on its right', () => {
    // The letters' top points left: the line on the left is above the name, the one on the right below.
    const lines = [
      line('Above', 1, 0, 0, 40, 200, 90),
      line('Sitio Canaa', 1, 50, 0, 60, 300, 90),
      line('Below', 1, 120, 0, 40, 200, 90),
    ];
    expect(bagFields(lines)).toMatchObject({ name: 'Sitio Canaa', roaster: 'Above' });
  });

  it('offers no tasting line or Coffee Roasters line as a chip; a country is one', () => {
    expect(bagFields(ELISABETH).chips).toEqual(['Elisabeth', 'Maldaner', 'Kaffeehaus Espresso', 'Brasilien']);
    expect(bagFields(ABDUL).chips).toEqual(['Abdul', 'Maldaner', 'Omniroast', 'Indonesien']);
    expect(bagFields(FEEL_THE_SUN).chips).toEqual(['Feel The Sun', 'Aniko', 'naturalG', 'Fully Washed']);
    expect(bagFields(HONEY_DREAM).chips).toEqual(['Honey Dream', 'Aniko', 'Pfirsich', 'Honigmelone', 'Mandel']);
  });

  it('leaves out a small line right under the roaster as the name', () => {
    // OMNIROAST is right under maldaner and half its height: not the name, even when ABDUL and the origin are not read.
    const fields = bagFields(ABDUL.filter((read) => read.text !== 'ABDUL' && read.text !== 'Indonesien'));
    expect(fields.name).toBe('Maldaner');
  });

  it("takes the line right below the name when none is above, never one of the catalogue's countries", () => {
    const lines = [
      line('Sitio Canaa', 1, 100, 100, 300, 60),
      line('Fazenda Roasting', 1, 110, 180, 260, 40),
      line('Minas', 1, 110, 240, 100, 40),
    ];
    expect(bagFields(lines, [], ['Minas'])).toEqual({
      name: 'Sitio Canaa',
      roaster: 'Fazenda Roasting',
      chips: ['Sitio Canaa', 'Fazenda Roasting', 'Minas'],
    });
    // Minas, right under the name, is not the roaster when the other line is not read.
    expect(bagFields(lines.slice(0, 1).concat(lines[2]), [], ['Minas'])).toEqual({
      name: 'Sitio Canaa',
      roaster: '',
      chips: ['Sitio Canaa', 'Minas'],
    });
  });

  it('leaves out lines read less surely than 0.5 and lines without two letters', () => {
    const lines = [line('BLURRED', 0.3, 0, 0, 400, 90), line('250 g', 1, 0, 100, 100, 50), line('Kenia', 1, 0, 200, 100, 30)];
    expect(bagFields(lines)).toEqual({ name: 'Kenia', roaster: '', chips: ['Kenia'] });
  });

  it('a bag with no line gives nothing', () => {
    expect(bagFields([])).toEqual({ name: '', roaster: '', chips: [] });
  });
});

describe('bagFields with a country on the bag', () => {
  it("the bag's name printed as its country is the name, the catalogue's roaster read without its trade word", () => {
    expect(bagFields(RWANDA, ['Square Mile', 'Günter Coffee'])).toEqual({
      name: 'Rwanda',
      roaster: 'Günter Coffee',
      chips: ['Rwanda', 'Günter Coffee', 'Shyira', 'Narural', 'yabihu,Wentorn', 'raho Trading Co', 'Single', 'Pihter'],
    });
  });

  it('a country read twice is one chip', () => {
    const fields = bagFields(RWANDA_FULL, ['Günter Coffee']);
    expect(fields).toMatchObject({ name: 'Rwanda', roaster: 'Günter Coffee' });
    expect(fields.chips.filter((chip) => chip === 'Rwanda')).toHaveLength(1);
  });

  it('with an empty catalogue the taller roaster is the guess, the country a chip and never the roaster', () => {
    // 'Günter' is taller than 'RWANDA'; the founder taps the chip 'Rwanda' for the name.
    expect(bagFields(RWANDA)).toMatchObject({ name: 'Günter', roaster: '' });
    expect(bagFields(RWANDA).chips.slice(0, 2)).toEqual(['Günter', 'Rwanda']);
    // At full size the label's lower 'RWANDA' is right above 'günter' and still not its roaster: the line above it is.
    expect(bagFields(RWANDA_FULL)).toMatchObject({ name: 'Günter', roaster: 'Pilter' });
  });

  it('a small country line under a large name is not the name', () => {
    const lines = [
      line('maldaner', 1, 100, 20, 160, 40),
      line('SIDAMO', 1, 90, 100, 220, 70),
      line('Äthiopien', 1, 110, 175, 120, 30),
    ];
    expect(bagFields(lines)).toEqual({ name: 'Sidamo', roaster: 'Maldaner', chips: ['Sidamo', 'Maldaner', 'Äthiopien'] });
  });

  it("a trade word alone is not a catalogue roaster's name", () => {
    const lines = [line('Coffee', 1, 100, 20, 160, 40), line('SIDAMO', 1, 90, 100, 220, 70)];
    expect(bagFields(lines, ['Günter Coffee']).roaster).not.toBe('Günter Coffee');
  });
});

describe('titleCase', () => {
  it('turns capitals and small letters into title case and keeps a mixed line', () => {
    expect(titleCase('FEEL THE SUN')).toBe('Feel The Sun');
    expect(titleCase('maldaner')).toBe('Maldaner');
    expect(titleCase('ÄTHIOPIEN GUJI-HAMBELA')).toBe('Äthiopien Guji-Hambela');
    expect(titleCase('Honey Dream')).toBe('Honey Dream');
    expect(titleCase('naturalG')).toBe('naturalG');
  });
});
