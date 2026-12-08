// ====== Noyau d'exécution de démonstration (frontend) ======
// Exécute réellement le JavaScript, et interprète un sous-ensemble de Python
// (print, variables, arithmétique, listes, boucles for/range, f-strings).
// Sera remplacé par le vrai noyau IPython lors du branchement du backend.

type PyValue = number | string | boolean | PyValue[] | null;

function pyStr(v: PyValue): string {
  if (v === true) return 'True';
  if (v === false) return 'False';
  if (v === null) return 'None';
  if (Array.isArray(v)) return `[${v.map(pyStr).join(', ')}]`;
  return String(v);
}

function evalExpr(expr: string, env: Record<string, PyValue>): PyValue {
  const e = expr.trim();
  // f-strings
  const fmatch = e.match(/^f["'](.*)["']$/s);
  if (fmatch) {
    return fmatch[1].replace(/\{([^}]+)\}/g, (_, inner) => pyStr(evalExpr(inner, env)));
  }
  // strings plain (avec échappements)
  if (/^["'].*["']$/s.test(e)) {
    return e.slice(1, -1)
      .replace(/\\n/g, '\n').replace(/\\t/g, '\t')
      .replace(/\\'/g, "'").replace(/\\"/g, '"').replace(/\\\\/g, '\\');
  }
  // list literal
  if (e.startsWith('[') && e.endsWith(']')) {
    const inner = e.slice(1, -1).trim();
    if (!inner) return [];
    return splitArgs(inner).map(x => evalExpr(x, env));
  }
  // range(n) / range(a,b)
  const rm = e.match(/^range\((.+)\)$/);
  if (rm) {
    const args = splitArgs(rm[1]).map(a => Number(evalExpr(a, env)));
    const [start, end, step] = args.length === 1 ? [0, args[0], 1] : [args[0], args[1], args[2] || 1];
    const out: number[] = [];
    for (let i = start; step > 0 ? i < end : i > end; i += step) {
      out.push(i);
      if (out.length > 10000) break;
    }
    return out;
  }
  // builtins
  const bm = e.match(/^(len|sum|max|min|abs|round|str|int|float|sorted)\((.*)\)$/s);
  if (bm) {
    const args = splitArgs(bm[2]).map(a => evalExpr(a, env));
    switch (bm[1]) {
      case 'len': return (args[0] as PyValue[] | string).length;
      case 'sum': return (args[0] as number[]).reduce((a, b) => a + b, 0);
      case 'max': return Math.max(...(args[0] as number[]));
      case 'min': return Math.min(...(args[0] as number[]));
      case 'abs': return Math.abs(args[0] as number);
      case 'round': { const f = Math.pow(10, (args[1] as number) || 0); return Math.round((args[0] as number) * f) / f; }
      case 'str': return pyStr(args[0]);
      case 'int': return parseInt(String(args[0]), 10);
      case 'float': return parseFloat(String(args[0]));
      case 'sorted': return [...(args[0] as number[])].sort((a, b) => a - b);
    }
  }
  // method .append handled elsewhere; .upper/.lower/.title
  const mm = e.match(/^(.+)\.(upper|lower|title|capitalize)\(\)$/);
  if (mm) {
    const s = String(evalExpr(mm[1], env));
    const m = mm[2];
    if (m === 'upper') return s.toUpperCase();
    if (m === 'lower') return s.toLowerCase();
    return s.charAt(0).toUpperCase() + s.slice(1).toLowerCase();
  }
  // index access x[i]
  const im = e.match(/^([A-Za-z_]\w*)\[(.+)\]$/);
  if (im && env[im[1]] !== undefined) {
    const arr = env[im[1]];
    const idx = Number(evalExpr(im[2], env));
    return (arr as PyValue[])[idx];
  }
  // variable
  if (/^[A-Za-z_]\w*$/.test(e) && e in env) return env[e];
  if (e === 'True') return true;
  if (e === 'False') return false;
  if (e === 'None') return null;
  // arithmetic / comparison — sanitized JS eval
  const js = e
    .replace(/\bTrue\b/g, 'true').replace(/\bFalse\b/g, 'false')
    .replace(/\bNone\b/g, 'null')
    .replace(/\band\b/g, '&&').replace(/\bor\b/g, '||').replace(/\bnot\b/g, '!')
    .replace(/\/\//g, '/')
    .replace(/(?<![<>=!])=(?![=])/g, '===');
  // builtins Python disponibles dans les expressions composées
  const builtins: Record<string, unknown> = {
    len: (x: unknown) => (x as unknown[] | string).length,
    sum: (arr: number[]) => arr.reduce((a, b) => a + b, 0),
    max: (...a: unknown[]) => (Array.isArray(a[0]) ? Math.max(...(a[0] as number[])) : Math.max(...(a as number[]))),
    min: (...a: unknown[]) => (Array.isArray(a[0]) ? Math.min(...(a[0] as number[])) : Math.min(...(a as number[]))),
    abs: Math.abs,
    round: (x: number, n = 0) => { const f = Math.pow(10, n); return Math.round(x * f) / f; },
    str: (v: PyValue) => pyStr(v),
    int: (v: unknown) => parseInt(String(v), 10),
    float: (v: unknown) => parseFloat(String(v)),
    sorted: (arr: number[]) => [...arr].sort((a, b) => a - b),
    pow: Math.pow,
  };
  // expose builtins + env vars (env prioritaire)
  const names = [...Object.keys(builtins).filter(b => !(b in env)), ...Object.keys(env)];
  const values = names.map(n => (n in env ? env[n] : builtins[n]));
  const fn = new Function(...names, `"use strict"; return (${js});`);
  return fn(...values) as PyValue;
}

function splitArgs(s: string): string[] {
  const out: string[] = [];
  let depth = 0, cur = '', inStr: string | null = null;
  for (const ch of s) {
    if (inStr) { cur += ch; if (ch === inStr) inStr = null; continue; }
    if (ch === '"' || ch === "'") { inStr = ch; cur += ch; continue; }
    if (ch === '(' || ch === '[') depth++;
    if (ch === ')' || ch === ']') depth--;
    if (ch === ',' && depth === 0) { out.push(cur); cur = ''; continue; }
    cur += ch;
  }
  if (cur.trim()) out.push(cur);
  return out;
}

export function runPython(code: string): { output: string; error: boolean } {
  const env: Record<string, PyValue> = {};
  const lines = code.split('\n');
  const out: string[] = [];
  let error = false;

  function execBlock(block: string[], indent: number) {
    let i = 0;
    while (i < block.length) {
      const raw = block[i];
      const line = raw.trim();
      i++;
      if (!line || line.startsWith('#')) continue;
      try {
        // for loop
        const fm = line.match(/^for\s+([A-Za-z_]\w*)\s+in\s+(.+):$/);
        if (fm) {
          const sub: string[] = [];
          while (i < block.length && /^\s+/.test(block[i]) && block[i].trim()) {
            sub.push(block[i].replace(/^\s{1,4}/, ''));
            i++;
          }
          const iterable = evalExpr(fm[2], env) as PyValue[];
          let count = 0;
          for (const v of iterable) {
            env[fm[1]] = v;
            execBlock(sub, indent + 1);
            if (++count > 5000) { out.push('… (boucle interrompue : limite de sécurité)'); break; }
          }
          continue;
        }
        // print(...)
        const pm = line.match(/^print\((.*)\)$/s);
        if (pm) {
          const args = splitArgs(pm[1]).map(a => evalExpr(a, env));
          out.push(args.map(pyStr).join(' '));
          continue;
        }
        // append
        const am = line.match(/^([A-Za-z_]\w*)\.append\((.+)\)$/);
        if (am) {
          (env[am[1]] as PyValue[]).push(evalExpr(am[2], env));
          continue;
        }
        // assignment
        const asg = line.match(/^([A-Za-z_]\w*)\s*(=[^=]|\+=|-=|\*=)\s*(.+)$/);
        if (asg) {
          const val = evalExpr(asg[3], env);
          if (asg[2] === '+=') env[asg[1]] = (env[asg[1]] as number) + (val as number);
          else if (asg[2] === '-=') env[asg[1]] = (env[asg[1]] as number) - (val as number);
          else if (asg[2] === '*=') env[asg[1]] = (env[asg[1]] as number) * (val as number);
          else env[asg[1]] = val;
          continue;
        }
        // bare expression
        const v = evalExpr(line, env);
        if (v !== undefined && v !== null) out.push(pyStr(v));
      } catch (err) {
        out.push(`Traceback (most recent call last):`);
        out.push(`  File "<ipython-input>", line in <module>`);
        out.push(`${(err as Error).name || 'Error'}: ${(err as Error).message}`);
        error = true;
        return;
      }
    }
  }

  execBlock(lines, 0);
  return { output: out.join('\n') || '(aucune sortie)', error };
}

export function runJavaScript(code: string): { output: string; error: boolean } {
  const logs: string[] = [];
  const fakeConsole = {
    log: (...a: unknown[]) => logs.push(a.map(x => (typeof x === 'object' ? JSON.stringify(x) : String(x))).join(' ')),
    error: (...a: unknown[]) => logs.push('Error: ' + a.map(String).join(' ')),
    warn: (...a: unknown[]) => logs.push('Warn: ' + a.map(String).join(' ')),
  };
  try {
    const fn = new Function('console', `"use strict";\n${code}`);
    const ret = fn(fakeConsole);
    if (ret !== undefined) logs.push(String(ret));
    return { output: logs.join('\n') || '(aucune sortie)', error: false };
  } catch (err) {
    logs.push(`${(err as Error).name}: ${(err as Error).message}`);
    return { output: logs.join('\n'), error: true };
  }
}
