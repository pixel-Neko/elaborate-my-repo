import ts from 'typescript';

const KIND = { '.tsx': ts.ScriptKind.TSX, '.jsx': ts.ScriptKind.JSX, '.ts': ts.ScriptKind.TS, '.mts': ts.ScriptKind.TS, '.cts': ts.ScriptKind.TS };
const BRANCHES = new Set([ts.SyntaxKind.IfStatement, ts.SyntaxKind.ConditionalExpression, ts.SyntaxKind.CaseClause, ts.SyntaxKind.CatchClause,
  ts.SyntaxKind.ForStatement, ts.SyntaxKind.ForInStatement, ts.SyntaxKind.ForOfStatement, ts.SyntaxKind.WhileStatement, ts.SyntaxKind.DoStatement]);
const LOGIC = new Set([ts.SyntaxKind.AmpersandAmpersandToken, ts.SyntaxKind.BarBarToken, ts.SyntaxKind.QuestionQuestionToken]);
const NOT_PROSE = /copyright|licen[cs]e|eslint|prettier|@ts-|@jsx|@flow|@jest|@vitest|istanbul|c8 ignore|<reference|sourceMappingURL|generated|^\s*#|use strict|https?:\/\/\S+$/i;

function describe(text, source) {
  // Only a comment that opens the file and stands apart from the first statement describes the file.
  const first = source.statements[0];
  const ranges = ts.getLeadingCommentRanges(text, text.startsWith('#!') ? text.indexOf('\n') + 1 : 0) || [];
  for (let i = 0; i < ranges.length; i++) {
    const raw = text.slice(ranges[i].pos, ranges[i].end);
    const between = text.slice(ranges[i].end, ranges[i + 1]?.pos ?? first?.getStart(source) ?? text.length);
    const apart = /\n\s*\n/.test(between) || (first && ts.isImportDeclaration(first)) || /@(?:file|fileoverview|module|packageDocumentation)\b/.test(raw);
    if (!apart) continue;
    const body = raw.replace(/^\/\*+|\*+\/$/g, '').split('\n').map(l => l.replace(/^\s*(?:\*|\/\/+)\s?/, '')).join('\n').replace(/@(?:file|fileoverview|module|packageDocumentation)\b[ \t]*/g, '').trim();
    if (NOT_PROSE.test(body)) continue;
    const para = body.split(/\n\s*\n|\n\s*@/)[0].replace(/\s+/g, ' ').trim();
    if (para.startsWith('@') || para.split(' ').length < 3 || /[;{}]|=>/.test(para)) continue;
    const sentence = para.match(/^.*?[.!?](?=\s|$)/)?.[0] ?? para;
    return sentence.length > 160 ? sentence.slice(0, 157).replace(/\s+\S*$/, '') + '…' : sentence;
  }
  return '';
}

/** Reads one file: what it imports, what it exports, and how many decisions it makes. Nothing is executed. */
export function parse(id, text) {
  const ext = id.slice(id.lastIndexOf('.')).toLowerCase();
  // Plain .js files may contain JSX.
  const source = ts.createSourceFile(id, text, ts.ScriptTarget.Latest, false, KIND[ext] ?? ts.ScriptKind.JSX);
  const imports = new Map(), exports = new Set();
  let unknown = 0, complexity = 1, passesOn = false;
  const add = (spec, kind) => { const had = imports.get(spec); if (had === undefined || had === 'type') imports.set(spec, kind); };
  const literal = n => (n && ts.isStringLiteralLike(n) ? n.text : null);
  const exported = n => n.modifiers?.some(m => m.kind === ts.SyntaxKind.ExportKeyword);

  for (const s of source.statements) {
    if (exported(s)) {
      if (s.modifiers.some(m => m.kind === ts.SyntaxKind.DefaultKeyword)) exports.add(s.name?.text ?? 'default');
      else if (s.name?.text) exports.add(s.name.text);
      else if (ts.isVariableStatement(s)) for (const d of s.declarationList.declarations) if (ts.isIdentifier(d.name)) exports.add(d.name.text);
    } else if (ts.isExportDeclaration(s) && s.exportClause && ts.isNamedExports(s.exportClause)) for (const e of s.exportClause.elements) exports.add(e.name.text);
    else if (ts.isExportDeclaration(s)) { if (s.exportClause) exports.add(s.exportClause.name.text); else passesOn = true; }
    else if (ts.isExportAssignment(s)) exports.add(ts.isIdentifier(s.expression) ? s.expression.text : 'default');
  }
  const visit = n => {
    if (ts.isImportDeclaration(n)) {
      const c = n.importClause, named = c?.namedBindings;
      const typeOnly = c && (c.isTypeOnly || (!c.name && named && ts.isNamedImports(named) && named.elements.length > 0 && named.elements.every(e => e.isTypeOnly)));
      add(literal(n.moduleSpecifier), typeOnly ? 'type' : 'use');
    } else if (ts.isExportDeclaration(n) && n.moduleSpecifier) add(literal(n.moduleSpecifier), n.isTypeOnly ? 'type' : 'use');
    else if (ts.isImportEqualsDeclaration(n) && ts.isExternalModuleReference(n.moduleReference)) { const s = literal(n.moduleReference.expression); if (s) add(s, 'use'); }
    else if (ts.isImportTypeNode(n) && ts.isLiteralTypeNode(n.argument)) { const s = literal(n.argument.literal); if (s) add(s, 'type'); }
    else if (ts.isCallExpression(n)) {
      const e = n.expression;
      const dynamic = e.kind === ts.SyntaxKind.ImportKeyword;
      const required = (ts.isIdentifier(e) && e.text === 'require') || (ts.isPropertyAccessExpression(e) && ts.isIdentifier(e.expression) && e.expression.text === 'require' && e.name.text === 'resolve');
      if ((dynamic || required) && n.arguments.length) { const s = literal(n.arguments[0]); if (s) add(s, dynamic ? 'lazy' : 'use'); else unknown++; }
    }
    if (BRANCHES.has(n.kind) || (ts.isBinaryExpression(n) && LOGIC.has(n.operatorToken.kind))) complexity++;
    ts.forEachChild(n, visit);
  };
  visit(source);
  const lines = text === '' ? 0 : text.split('\n').length - (text.endsWith('\n') ? 1 : 0);
  return { imports: [...imports].map(([spec, kind]) => ({ spec, kind })), exports: [...exports], passesOn, unknown, complexity, lines, about: describe(text, source) };
}
