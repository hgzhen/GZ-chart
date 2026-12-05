export interface PineCompatResult {
  code: string;
  detectedVersion: number;
  upgraded: boolean;
  notes: string[];
}

interface Token {
  type: 'str' | 'comment' | 'word' | 'num' | 'punct' | 'ws';
  value: string;
  start: number;
  end: number;
}

function tokenizePine(src: string): Token[] {
  const tokens: Token[] = [];
  let i = 0;
  const n = src.length;

  while (i < n) {
    const ch = src[i];

    // Line comment
    if (ch === '/' && src[i + 1] === '/') {
      const start = i;
      i += 2;
      while (i < n && src[i] !== '\n') i++;
      tokens.push({ type: 'comment', value: src.slice(start, i), start, end: i });
      continue;
    }

    // Block comment /* ... */
    if (ch === '/' && src[i + 1] === '*') {
      const start = i;
      i += 2;
      while (i < n && !(src[i] === '*' && src[i + 1] === '/')) i++;
      if (i < n) i += 2;
      tokens.push({ type: 'comment', value: src.slice(start, i), start, end: i });
      continue;
    }

    // String literal
    if (ch === '"' || ch === "'") {
      const quote = ch;
      const start = i++;
      while (i < n) {
        if (src[i] === '\\') {
          i += 2;
          continue;
        }
        if (src[i] === quote) {
          i++;
          break;
        }
        i++;
      }
      tokens.push({ type: 'str', value: src.slice(start, i), start, end: i });
      continue;
    }

    // Whitespace
    if (/\s/.test(ch)) {
      const start = i;
      while (i < n && /\s/.test(src[i])) i++;
      tokens.push({ type: 'ws', value: src.slice(start, i), start, end: i });
      continue;
    }

    // Number or hex color (#RRGGBB)
    if (ch === '#' && /[0-9a-fA-F]/.test(src[i + 1] ?? '')) {
      const start = i++;
      while (i < n && /[0-9a-fA-F]/.test(src[i])) i++;
      tokens.push({ type: 'num', value: src.slice(start, i), start, end: i });
      continue;
    }

    if (/[0-9]/.test(ch) || (ch === '.' && /[0-9]/.test(src[i + 1] ?? ''))) {
      const start = i;
      while (i < n && /[0-9.eE]/.test(src[i])) i++;
      tokens.push({ type: 'num', value: src.slice(start, i), start, end: i });
      continue;
    }

    // Identifier
    if (/[a-zA-Z_]/.test(ch)) {
      const start = i++;
      while (i < n && /[a-zA-Z0-9_]/.test(src[i])) i++;
      tokens.push({ type: 'word', value: src.slice(start, i), start, end: i });
      continue;
    }

    // Punctuation / operator
    tokens.push({ type: 'punct', value: ch, start: i, end: i + 1 });
    i++;
  }

  return tokens;
}

function prevNonWsToken(tokens: Token[], idx: number): Token | null {
  for (let i = idx - 1; i >= 0; i--) {
    if (tokens[i].type !== 'ws' && tokens[i].type !== 'comment') return tokens[i];
  }
  return null;
}

function nextNonWsToken(tokens: Token[], idx: number): Token | null {
  for (let i = idx + 1; i < tokens.length; i++) {
    if (tokens[i].type !== 'ws' && tokens[i].type !== 'comment') return tokens[i];
  }
  return null;
}

/**
 * Find matching ')' index starting from '(' at openIdx, skipping strings/comments.
 */
function findMatchingParen(src: string, openIdx: number): number {
  let depth = 0;
  let i = openIdx;
  const n = src.length;
  while (i < n) {
    const ch = src[i];
    if (ch === '/' && src[i + 1] === '/') {
      while (i < n && src[i] !== '\n') i++;
      continue;
    }
    if (ch === '"' || ch === "'") {
      const q = ch;
      i++;
      while (i < n) {
        if (src[i] === '\\') {
          i += 2;
          continue;
        }
        if (src[i] === q) {
          i++;
          break;
        }
        i++;
      }
      continue;
    }
    if (ch === '(') depth++;
    else if (ch === ')') {
      depth--;
      if (depth === 0) return i;
    }
    i++;
  }
  return -1;
}

/**
 * Split top-level comma-separated arguments inside (...) respecting nested (), [], "", ''.
 */
function splitTopLevelArgs(inner: string): string[] {
  const args: string[] = [];
  let depthParen = 0;
  let depthBracket = 0;
  let cur = '';
  let i = 0;

  while (i < inner.length) {
    const ch = inner[i];
    if (ch === '/' && inner[i + 1] === '/') {
      const start = i;
      while (i < inner.length && inner[i] !== '\n') i++;
      cur += inner.slice(start, i);
      continue;
    }
    if (ch === '"' || ch === "'") {
      const q = ch;
      const start = i++;
      while (i < inner.length) {
        if (inner[i] === '\\') {
          i += 2;
          continue;
        }
        if (inner[i] === q) {
          i++;
          break;
        }
        i++;
      }
      cur += inner.slice(start, i);
      continue;
    }
    if (ch === '(') depthParen++;
    else if (ch === ')') depthParen--;
    else if (ch === '[') depthBracket++;
    else if (ch === ']') depthBracket--;
    else if (ch === ',' && depthParen === 0 && depthBracket === 0) {
      args.push(cur);
      cur = '';
      i++;
      continue;
    }
    cur += ch;
    i++;
  }
  if (cur.trim().length > 0 || args.length > 0) {
    args.push(cur);
  }
  return args;
}

/**
 * Replace `iff(cond, a, b)` -> `((cond) ? (a) : (b))` safely across nested & multiline calls.
 */
function rewriteIffCalls(src: string): { code: string; count: number } {
  let out = src;
  let count = 0;
  // Loop from innermost/leftmost until no standalone iff( remains
  for (let pass = 0; pass < 40; pass++) {
    const tokens = tokenizePine(out);
    let hit: { wordStart: number; openIdx: number; closeIdx: number } | null = null;

    for (let i = 0; i < tokens.length; i++) {
      const t = tokens[i];
      if (t.type !== 'word' || t.value !== 'iff') continue;
      const prev = prevNonWsToken(tokens, i);
      if (prev?.value === '.') continue;
      const next = nextNonWsToken(tokens, i);
      if (!next || next.value !== '(') continue;
      const closeIdx = findMatchingParen(out, next.start);
      if (closeIdx === -1) continue;
      hit = { wordStart: t.start, openIdx: next.start, closeIdx };
      break;
    }

    if (!hit) break;
    const inner = out.slice(hit.openIdx + 1, hit.closeIdx);
    const args = splitTopLevelArgs(inner);
    if (args.length === 3) {
      const cond = args[0].trim();
      const thenBranch = args[1].trim();
      const elseBranch = args[2].trim();
      const replacement = `(${cond} ? ${thenBranch} : ${elseBranch})`;
      out = out.slice(0, hit.wordStart) + replacement + out.slice(hit.closeIdx + 1);
      count++;
    } else {
      break;
    }
  }
  return { code: out, count };
}

/**
 * Rewrite v4 `input(defval, title=..., type=...)` to `input.int/float/bool/string(...)`
 */
function rewriteLegacyInputs(src: string): { code: string; count: number } {
  let out = src;
  let count = 0;
  let cursor = 0;

  while (cursor < out.length) {
    const tokens = tokenizePine(out);
    let hit: { wordStart: number; openIdx: number; closeIdx: number } | null = null;

    for (let i = 0; i < tokens.length; i++) {
      const t = tokens[i];
      if (t.start < cursor) continue;
      if (t.type !== 'word' || t.value !== 'input') continue;
      const prev = prevNonWsToken(tokens, i);
      if (prev?.value === '.') continue;
      const next = nextNonWsToken(tokens, i);
      if (!next || next.value !== '(') continue;
      const closeIdx = findMatchingParen(out, next.start);
      if (closeIdx === -1) continue;
      hit = { wordStart: t.start, openIdx: next.start, closeIdx };
      break;
    }

    if (!hit) break;
    const inner = out.slice(hit.openIdx + 1, hit.closeIdx);
    const args = splitTopLevelArgs(inner);

    let explicitType: string | null = null;
    const keptArgs: string[] = [];
    for (const a of args) {
      const m = /^\s*type\s*=\s*(?:input\.)?(bool|integer|int|float|string|source|symbol|resolution|timeframe|session|color)\s*$/i.exec(a);
      if (m) {
        explicitType = m[1].toLowerCase();
      } else {
        // Check defval=... or positional first arg
        keptArgs.push(a);
      }
    }

    // Infer type from explicitType or first arg / defval
    let targetFn = 'input.float';
    const firstArg = keptArgs[0]?.trim().replace(/^defval\s*=\s*/, '') ?? '';
    if (explicitType === 'bool' || firstArg === 'true' || firstArg === 'false') {
      targetFn = 'input.bool';
    } else if (explicitType === 'integer' || explicitType === 'int') {
      targetFn = 'input.int';
    } else if (explicitType === 'float') {
      targetFn = 'input.float';
    } else if (explicitType === 'string' || /^["']/.test(firstArg)) {
      targetFn = 'input.string';
    } else if (explicitType === 'source' || ['close', 'open', 'high', 'low', 'hl2', 'hlc3', 'ohlc4'].includes(firstArg)) {
      targetFn = 'input.source';
    } else if (explicitType === 'color' || /^#|^color\./.test(firstArg)) {
      targetFn = 'input.color';
    } else if (/^-?\d+$/.test(firstArg)) {
      targetFn = 'input.int';
    } else if (/^-?\d+\.\d+$/.test(firstArg)) {
      targetFn = 'input.float';
    }

    const replacement = `${targetFn}(${keptArgs.join(',')})`;
    out = out.slice(0, hit.wordStart) + replacement + out.slice(hit.closeIdx + 1);
    cursor = hit.wordStart + replacement.length;
    count++;
  }

  return { code: out, count };
}

/**
 * Strip `transp = N` named arg from v4 calls (plotshape, plot, bgcolor, fill, etc.)
 */
function stripTranspArgs(src: string): string {
  return src.replace(/,\s*transp\s*=\s*[^,)\n]+/g, '').replace(/\(\s*transp\s*=\s*[^,)\n]+\s*,/g, '(');
}

const TA_FUNCTIONS = new Set([
  'atr', 'ema', 'sma', 'wma', 'rma', 'vwma', 'swma', 'hma', 'alma',
  'rsi', 'macd', 'stdev', 'variance', 'linreg', 'highest', 'lowest',
  'highestbars', 'lowestbars', 'crossover', 'crossunder', 'cross',
  'pivothigh', 'pivotlow', 'change', 'roc', 'mom', 'cci', 'mfi',
  'sar', 'supertrend', 'stoch', 'dmi', 'cog', 'cmo', 'tsi', 'kc', 'bb',
  'valuewhen', 'barssince', 'cum', 'falling', 'rising', 'percentrank',
]);

const MATH_FUNCTIONS = new Set([
  'max', 'min', 'abs', 'avg', 'round', 'floor', 'ceil', 'sqrt',
  'pow', 'log', 'log10', 'exp', 'sign', 'sum', 'sin', 'cos', 'tan',
]);

const TICKER_FUNCTIONS = new Set([
  'heikinashi', 'renko', 'linebreak', 'kagi', 'pointfigure',
]);

const LEGACY_COLORS = new Set([
  'lime', 'green', 'red', 'maroon', 'blue', 'black', 'gray', 'grey',
  'white', 'orange', 'yellow', 'aqua', 'purple', 'silver', 'fuchsia',
  'olive', 'teal', 'navy',
]);

const LEGACY_PLOT_STYLES = new Set([
  'histogram', 'cross', 'line', 'area', 'circles', 'columns',
  'stepline', 'linebr', 'areabr',
]);

/**
 * Upgrade Pine Script v2/v3/v4 to v5-compatible source for PineTS,
 * while also normalizing multi-assignment lines or minor quirks if needed.
 */
export function preparePineSource(rawSource: string): PineCompatResult {
  let src = rawSource.replace(/\r\n/g, '\n');
  const notes: string[] = [];

  const versionMatch = /\/\/\s*@version\s*=\s*(\d+)/.exec(src);
  const detectedVersion = versionMatch ? parseInt(versionMatch[1], 10) : 2;
  let upgraded = false;

  if (detectedVersion < 5) {
    upgraded = true;
    if (versionMatch) {
      src = src.replace(/\/\/\s*@version\s*=\s*\d+/, '//@version=5');
    } else {
      src = `//@version=5\n${src}`;
    }
    notes.push(`检测到 Pine v${detectedVersion} 语法，已自动兼容转换至 Pine v5`);

    // Rewrite iff(...) first
    const iffRes = rewriteIffCalls(src);
    src = iffRes.code;

    // Rewrite legacy input(...)
    const inputRes = rewriteLegacyInputs(src);
    src = inputRes.code;

    // Strip transp=...
    src = stripTranspArgs(src);

    // Find any v2/v3/v4 local variable names that became reserved keywords in v5
    const RESERVED_V5_VAR_NAMES = new Set(['range', 'method', 'enum', 'switch', 'while', 'export', 'import']);
    const preTokens = tokenizePine(src);
    const renamedVars = new Set<string>();
    for (let i = 0; i < preTokens.length; i++) {
      const t = preTokens[i];
      if (t.type !== 'word' || !RESERVED_V5_VAR_NAMES.has(t.value)) continue;
      const prev = prevNonWsToken(preTokens, i);
      const next = nextNonWsToken(preTokens, i);
      if (prev?.value !== '.' && (next?.value === '=' || next?.value === ':=')) {
        renamedVars.add(t.value);
      }
    }

    if (renamedVars.size > 0) {
      notes.push(`已重命名与 Pine v5 保留字冲突的变量: ${[...renamedVars].join(', ')}`);
    }

    // Token-aware identifier upgrades
    const tokens = preTokens;
    const outParts: string[] = [];

    for (let i = 0; i < tokens.length; i++) {
      const t = tokens[i];
      if (t.type !== 'word') {
        outParts.push(t.value);
        continue;
      }

      const prev = prevNonWsToken(tokens, i);
      const next = nextNonWsToken(tokens, i);
      const isMember = prev?.value === '.';
      const isCall = next?.value === '(';
      const isParamName = next?.value === '=' && (prev?.value === ',' || prev?.value === '(');
      const isAssignmentTarget = next?.value === '=' || next?.value === ':=';

      if (renamedVars.has(t.value) && !isMember && !isParamName && !isCall) {
        outParts.push(`_v_${t.value}`);
        continue;
      }

      if (isMember || isParamName || isAssignmentTarget) {
        outParts.push(t.value);
        continue;
      }

      if (t.value === 'study' && isCall) {
        outParts.push('indicator');
        continue;
      }
      if (t.value === 'security' && isCall) {
        outParts.push('request.security');
        continue;
      }
      if (TA_FUNCTIONS.has(t.value) && isCall) {
        outParts.push(`ta.${t.value}`);
        continue;
      }
      if (t.value === 'tr' && !isCall) {
        outParts.push('ta.tr');
        continue;
      }
      if (MATH_FUNCTIONS.has(t.value) && isCall) {
        outParts.push(`math.${t.value}`);
        continue;
      }
      if (TICKER_FUNCTIONS.has(t.value) && isCall) {
        outParts.push(`ticker.${t.value}`);
        continue;
      }
      if (LEGACY_COLORS.has(t.value) && !isCall) {
        outParts.push(`color.${t.value === 'grey' ? 'gray' : t.value}`);
        continue;
      }
      if (LEGACY_PLOT_STYLES.has(t.value) && prev?.value === '=' && !isCall) {
        outParts.push(`plot.style_${t.value}`);
        continue;
      }
      if (t.value === 'bool' && prev?.value === '=') {
        outParts.push('input.bool');
        continue;
      }

      outParts.push(t.value);
    }

    src = outParts.join('');

    // Convert lookahead=false / lookahead=true in request.security
    src = src.replace(/lookahead\s*=\s*false\b/g, 'lookahead = barmerge.lookahead_off');
    src = src.replace(/lookahead\s*=\s*true\b/g, 'lookahead = barmerge.lookahead_on');
  }

  return {
    code: src,
    detectedVersion,
    upgraded,
    notes,
  };
}
