type MathGlyph = {
  char: string;
  index: number;
  line: number;
  x: number;
  y: number;
  width: number;
  height: number;
  sourceIndex?: number;
};

type Bounds = { left: number; right: number; top: number; bottom: number };
type FractionBarProbe = (area: Bounds, minWidth: number) => Bounds | undefined;

export type MathSelectionUnit = Bounds & {
  kind: "inline" | "display";
  start: number;
  end: number;
  indices: number[];
  line: number;
};

function boundsOf(glyphs: readonly MathGlyph[]): Bounds {
  return {
    left: Math.min(...glyphs.map((glyph) => glyph.x)),
    right: Math.max(...glyphs.map((glyph) => glyph.x + glyph.width)),
    top: Math.min(...glyphs.map((glyph) => glyph.y)),
    bottom: Math.max(...glyphs.map((glyph) => glyph.y + glyph.height)),
  };
}

function makeUnit(kind: MathSelectionUnit["kind"], glyphs: readonly MathGlyph[], line: number): MathSelectionUnit {
  const indices = glyphs.map((glyph) => glyph.index).sort((left, right) => left - right);
  return {
    ...boundsOf(glyphs),
    kind,
    start: indices[0],
    end: Math.max(...glyphs.map((glyph) => glyph.index + glyph.char.length)),
    indices,
    line,
  };
}

const relationMark = /[=≈≃≡≠≤≥↔→∝]/u;
const largeOperator = /[∑∏∫√]/u;
const mathWord = /^(sin|cos|tan|cot|sinh|cosh|tanh|arcsin|arccos|arctan|lim|log|ln|exp|min|max|det|arg|mod)$/i;
const variable = /^[A-Za-z\p{Script=Greek}]$/u;
const scriptGlyph = /^[0-9A-Za-z\p{Script=Greek}′″*]$/u;

export function rejoinDetachedScripts(
  chars: readonly MathGlyph[],
  text: string,
  range: { start: number; end: number }
): string | undefined {
  const glyphs = chars.filter((char): char is MathGlyph & { sourceIndex: number } =>
    typeof char.sourceIndex === "number" && char.char.trim() !== "" && char.width > 0 && char.height > 0
  ).sort((left, right) => left.sourceIndex - right.sourceIndex);
  const inRange = ({ index }: MathGlyph) => index >= range.start && index < range.end;
  const edits = new Map<number, { glyph: MathGlyph; text: string }>();

  for (const [index, base] of glyphs.entries()) {
    if (!variable.test(base.char) || /[\p{L}\p{N}]/u.test(text.slice(base.index - 1, base.index))) continue;
    const upper: MathGlyph[] = [];
    const lower: MathGlyph[] = [];
    const center = base.y + base.height / 2;
    const accent = glyphs[index + 1];
    const hasHat = accent?.line === base.line && /[ˆ\u0302]/u.test(accent.char) &&
      accent.x < base.x + base.width && accent.x + accent.width > base.x;
    let previous = hasHat ? accent : base;
    for (const glyph of glyphs.slice(index + (hasHat ? 2 : 1), index + 10)) {
      const rise = center - (glyph.y + glyph.height / 2);
      const script = rise > 0 ? upper : lower;
      const last = script[script.length - 1] ?? base;
      if (
        glyph.line === base.line || glyph.sourceIndex - previous.sourceIndex > 5 ||
        (!scriptGlyph.test(glyph.char) && !/^[+−-]$/u.test(glyph.char)) ||
        glyph.x < base.x + base.width * 0.4 || glyph.x - (last.x + last.width) > base.height * 0.6 ||
        Math.abs(rise) < base.height * 0.3 || Math.abs(rise) > base.height * 1.6
      ) break;
      script.push(glyph);
      previous = glyph;
    }

    const scripts = [...upper, ...lower];
    if (!scripts.length || (!inRange(base) && !scripts.some(inRange))) continue;
    if (inRange(base)) {
      const subscript = lower.length ? "_{" + lower.map((glyph) => glyph.char).join("") + "}" : "";
      const superscript = upper.length ? "^{" + upper.map((glyph) => glyph.char).join("") + "}" : "";
      edits.set(base.index, { glyph: base, text: base.char + (hasHat ? "\u0302" : "") + subscript + superscript });
      if (hasHat && inRange(accent)) edits.set(accent.index, { glyph: accent, text: "" });
    }
    for (const glyph of scripts.filter(inRange)) edits.set(glyph.index, { glyph, text: "" });
  }

  if (!edits.size) return undefined;
  let cursor = range.start;
  let result = "";
  for (const edit of [...edits.values()].sort((left, right) => left.glyph.index - right.glyph.index)) {
    result += text.slice(cursor, edit.glyph.index) + edit.text;
    cursor = edit.glyph.index + edit.glyph.char.length;
  }
  return (result + text.slice(cursor, range.end)).replace(/(?:[ \t]*\n){2,}/gu, "\n").trim() || undefined;
}

function mathFragments(rows: readonly MathGlyph[][], text: string) {
  return rows.flatMap((row) => {
    const heights = row.map((glyph) => glyph.height).sort((left, right) => left - right);
    const gutter = heights[Math.floor(heights.length / 2)] * 1.8;
    const fragments: MathGlyph[][] = [];
    let fragment: MathGlyph[] = [];
    let right = -Infinity;
    for (const glyph of row) {
      if (glyph.x - right > gutter && fragment.length) {
        fragments.push(fragment);
        fragment = [];
      }
      fragment.push(glyph);
      right = Math.max(right, glyph.x + glyph.width);
    }
    fragments.push(fragment);
    return fragments.flatMap((glyphs) => {
      const unit = makeUnit("display", glyphs, row[0].line);
      const printed = text.slice(unit.start, unit.end).trim();
      const compact = glyphs.map((glyph) => glyph.char).join("");
      const words = printed.match(/[\p{L}]{3,}/gu) ?? [];
      if (/^[([{]\d+[)\]}][.,]?$/u.test(compact) || words.some((word) => !mathWord.test(word))) return [];
      return [{ ...unit, glyphs, relation: relationMark.test(compact), operator: largeOperator.test(compact) }];
    });
  });
}

function inlineScripts(rows: readonly MathGlyph[][], displayIndices: ReadonlySet<number>) {
  const units: MathSelectionUnit[] = [];
  const claimedScripts = new Set<number>();
  const shortRows = rows.filter((row) => row.length <= 8).map((row) => ({ row, ...boundsOf(row) }));
  for (const row of rows) {
    const bounds = boundsOf(row);
    const height = bounds.bottom - bounds.top;
    const nearby = shortRows.filter((candidate) => candidate.row !== row
      && candidate.bottom >= bounds.top - height && candidate.top <= bounds.bottom + height
      && candidate.right >= bounds.left && candidate.left <= bounds.right + height);
    for (let index = 0; index < row.length; index += 1) {
      const base = row[index];
      if (!variable.test(base.char) || displayIndices.has(base.index) || claimedScripts.has(base.index)) continue;
      const previous = row[index - 1];
      const center = base.y + base.height / 2;
      if (previous && variable.test(previous.char) && base.x - previous.x - previous.width < base.height * 0.45
        && Math.abs(previous.y + previous.height / 2 - center) < base.height * 0.25) continue;

      const glyphs = [base];
      let right = base.x + base.width;
      for (const script of row.slice(index + 1, index + 5)) {
        const deviation = Math.abs(script.y + script.height / 2 - center);
        if (!scriptGlyph.test(script.char) || displayIndices.has(script.index) || claimedScripts.has(script.index) || script.x - right > base.height * 0.48
          || deviation < base.height * 0.30 || deviation > base.height * 1.08 || script.height > base.height * 1.04) break;
        glyphs.push(script);
        right = Math.max(right, script.x + script.width);
      }
      const onAnotherLine = nearby.flatMap((candidate) => candidate.row).filter((script) => {
        const deviation = Math.abs(script.y + script.height / 2 - center);
        const sourceGap = base.sourceIndex == null || script.sourceIndex == null ? Infinity : script.sourceIndex - base.sourceIndex;
        const followsBase = sourceGap > 0 && sourceGap <= 8;
        return !displayIndices.has(script.index) && !claimedScripts.has(script.index)
          && scriptGlyph.test(script.char) && script.height <= base.height * (followsBase ? 0.96 : 0.84)
          && script.x >= base.x + base.width * 0.65 && script.x - right <= base.height * 0.4
          && deviation >= base.height * 0.42 && deviation <= base.height * 1.15;
      });
      const oppositeSides = [(glyph: MathGlyph) => glyph.y + glyph.height / 2 < center, (glyph: MathGlyph) => glyph.y + glyph.height / 2 > center];
      for (const sameSide of oppositeSides) {
        if (glyphs.slice(1).some(sameSide)) continue;
        const script = onAnotherLine.find(sameSide);
        if (script) glyphs.push(script);
      }
      if (glyphs.length > 1) {
        units.push(makeUnit("inline", glyphs, base.line));
        glyphs.slice(1).forEach((script) => claimedScripts.add(script.index));
      }
    }
  }
  return units;
}

export function collectMathSelectionUnits(
  chars: readonly MathGlyph[],
  text: string,
  probeFractionBar?: FractionBarProbe
): MathSelectionUnit[] {
  const byLine = new Map<number, MathGlyph[]>();
  for (const glyph of chars) {
    if (!glyph.char.trim() || glyph.width <= 0 || glyph.height <= 0) continue;
    const row = byLine.get(glyph.line);
    if (row) row.push(glyph);
    else byLine.set(glyph.line, [glyph]);
  }
  const rows = [...byLine.values()].map((row) => row.sort((left, right) => left.x - right.x || left.index - right.index));
  const fragments = mathFragments(rows, text);
  const display: MathSelectionUnit[] = [];
  const displayIndices = new Set<number>();
  // Prefer an expression with a relation as the central row of a stacked equation.
  const anchors = fragments.filter((row) => row.glyphs.length >= 3 && (row.relation || row.operator))
    .sort((left, right) => Number(right.relation) - Number(left.relation));
  for (const anchor of anchors) {
    if (anchor.indices.some((index) => displayIndices.has(index))) continue;
    const center = (anchor.top + anchor.bottom) / 2;
    const height = anchor.bottom - anchor.top;
    const verticalNeighbors = fragments.filter((row) => {
      if (row.line === anchor.line || row.relation || row.indices.some((index) => displayIndices.has(index))) return false;
      const overlap = Math.min(anchor.right, row.right) - Math.max(anchor.left, row.left);
      const gap = Math.max(anchor.top - row.bottom, row.top - anchor.bottom);
      const beside = Math.max(0, anchor.left - row.right, row.left - anchor.right);
      return (overlap >= (row.right - row.left) * 0.8 || beside <= height * 1.1)
        && row.right - row.left <= anchor.right - anchor.left
        && gap <= height * 0.85
        && Math.abs((row.top + row.bottom) / 2 - center) >= height * 0.33;
    });
    let above: (typeof fragments)[number] | undefined = verticalNeighbors.filter((row) => (row.top + row.bottom) / 2 < center)
      .sort((left, right) => right.bottom - left.bottom)[0];
    let below: (typeof fragments)[number] | undefined = verticalNeighbors.filter((row) => (row.top + row.bottom) / 2 > center)
      .sort((left, right) => left.top - right.top)[0];
    const alignedPair = above && below && Math.min(above.right, below.right) > Math.max(above.left, below.left);
    if (!alignedPair) {
      if (above && (above.left >= anchor.right || above.right <= anchor.left)) above = undefined;
      if (below && (below.left >= anchor.right || below.right <= anchor.left)) below = undefined;
    }
    // Treat one-line math as a display when it carries an equation relation.
    if (!anchor.relation && !above && !below) continue;
    const unit = makeUnit("display", [...anchor.glyphs, ...(above?.glyphs ?? []), ...(below?.glyphs ?? [])], anchor.line);
    display.push(unit);
    unit.indices.forEach((index) => displayIndices.add(index));
  }

  if (probeFractionBar) {
    const components = fragments.filter((row) => !row.relation && row.indices.every((index) => !displayIndices.has(index)))
      .sort((left, right) => left.top - right.top);
    for (let index = 0; index < components.length; index += 1) {
      const upper = components[index];
      if (upper.indices.some((glyphIndex) => displayIndices.has(glyphIndex))) continue;
      const height = upper.bottom - upper.top;
      for (let next = index + 1; next < components.length; next += 1) {
        const lower = components[next];
        const gap = lower.top - upper.bottom;
        if (gap > height * 1.1) break;
        if (gap <= 0 || lower.indices.some((glyphIndex) => displayIndices.has(glyphIndex))) continue;
        const overlap = Math.min(upper.right, lower.right) - Math.max(upper.left, lower.left);
        if (overlap < Math.min(upper.right - upper.left, lower.right - lower.left) * 0.65) continue;

        const left = Math.min(upper.left, lower.left);
        const right = Math.max(upper.right, lower.right);
        const stroke = probeFractionBar({
          left: left - height * 0.7, right: right + height * 0.7,
          top: upper.bottom, bottom: lower.top,
        }, (right - left) * 0.8);
        if (!stroke) continue;

        const unit = makeUnit("display", [...upper.glyphs, ...lower.glyphs], upper.line);
        unit.left = Math.min(unit.left, stroke.left);
        unit.right = Math.max(unit.right, stroke.right);
        display.push(unit);
        unit.indices.forEach((glyphIndex) => displayIndices.add(glyphIndex));
        break;
      }
    }
  }
  return [...display, ...inlineScripts(rows, displayIndices)];
}

export function findFractionBar(canvas: HTMLCanvasElement, area: Bounds, minWidth: number): Bounds | undefined {
  const scaleX = canvas.width / Number.parseFloat(canvas.style.width);
  const scaleY = canvas.height / Number.parseFloat(canvas.style.height);
  if (!Number.isFinite(scaleX) || !Number.isFinite(scaleY) || scaleX <= 0 || scaleY <= 0) return undefined;
  const left = Math.max(0, Math.floor(area.left * scaleX));
  const right = Math.min(canvas.width, Math.ceil(area.right * scaleX));
  const top = Math.max(0, Math.ceil(area.top * scaleY));
  const bottom = Math.min(canvas.height, Math.floor(area.bottom * scaleY));
  const width = right - left;
  if (width < 4 || bottom <= top) return undefined;
  let data: Uint8ClampedArray<ArrayBufferLike> | undefined;
  try {
    data = canvas.getContext("2d")?.getImageData(left, top, width, bottom - top).data;
  } catch {
    return undefined;
  }
  if (!data) return undefined;

  for (let row = 0; row < bottom - top; row += 1) {
    let start = -1;
    for (let x = 0; x < width; x += 1) {
      const pixel = (row * width + x) * 4;
      const dark = data[pixel + 3] > 127 && data[pixel] + data[pixel + 1] + data[pixel + 2] < 590;
      if (dark) {
        if (start === -1) start = x;
      } else {
        // A table rule continuing outside the candidate area is not a fraction bar.
        if (start > 0 && x - start >= Math.max(3, minWidth * scaleX)) {
          return { left: (left + start) / scaleX, right: (left + x) / scaleX, top: (top + row) / scaleY, bottom: (top + row + 1) / scaleY };
        }
        start = -1;
      }
    }
  }
  return undefined;
}

export function displayMathAtPoint(units: readonly MathSelectionUnit[], point: { x: number; y: number }) {
  return units.find((unit) => unit.kind === "display"
    && point.x >= unit.left && point.x <= unit.right && point.y >= unit.top && point.y <= unit.bottom);
}

export function mathDragRange(
  units: readonly MathSelectionUnit[],
  start: number,
  end: number,
  startPoint: { x: number; y: number } | null,
  endPoint: { x: number; y: number }
) {
  const first = startPoint ? displayMathAtPoint(units, startPoint) : undefined;
  const last = displayMathAtPoint(units, endPoint);
  return {
    start: Math.min(start, end, first?.start ?? start, last?.start ?? end),
    end: Math.max(start, end, first?.end ?? start, last?.end ?? end),
  };
}
