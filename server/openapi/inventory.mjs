import { readFileSync } from 'node:fs';
import { dirname, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';

const root = fileURLToPath(new URL('../../', import.meta.url));
const methods = new Set(['get', 'post', 'put', 'patch', 'delete', 'head', 'options', 'trace']);

function moduleAt(file) {
  const source = ts.createSourceFile(file, readFileSync(file, 'utf8'), ts.ScriptTarget.Latest, true, ts.ScriptKind.JS);
  const imports = new Map();
  const values = new Map();
  for (const statement of source.statements) {
    if (ts.isImportDeclaration(statement)) {
      const clause = statement.importClause;
      const path = statement.moduleSpecifier.text;
      if (clause?.name) imports.set(clause.name.text, { path, name: 'default' });
      const bindings = clause?.namedBindings;
      if (bindings && ts.isNamespaceImport(bindings)) imports.set(bindings.name.text, { path });
      if (bindings && ts.isNamedImports(bindings)) {
        for (const { name, propertyName } of bindings.elements) {
          imports.set(name.text, { path, name: (propertyName ?? name).text });
        }
      }
    } else if (ts.isExportDeclaration(statement) && statement.moduleSpecifier && statement.exportClause && ts.isNamedExports(statement.exportClause)) {
      for (const { name, propertyName } of statement.exportClause.elements) {
        imports.set(name.text, { path: statement.moduleSpecifier.text, name: (propertyName ?? name).text });
      }
    } else if (ts.isVariableStatement(statement)) {
      for (const declaration of statement.declarationList.declarations) {
        if (ts.isIdentifier(declaration.name)) values.set(declaration.name.text, declaration.initializer);
      }
    }
  }
  return { file, source, imports, values };
}

function literal(module, expression) {
  if (expression && ts.isStringLiteralLike(expression)) return expression.text;
  if (expression && ts.isTemplateExpression(expression)) {
    return expression.head.text + expression.templateSpans.map(span => literal(module, span.expression) + span.literal.text).join('');
  }
  if (expression && ts.isIdentifier(expression)) {
    return namedLiteral(module, expression.text);
  }
  throw new Error(`Unresolved API path in ${relative(root, module.file)}: ${expression?.getText() ?? '(missing)'}`);
}

function namedLiteral(module, name) {
  if (module.values.has(name)) return literal(module, module.values.get(name));
  const binding = module.imports.get(name);
  if (binding?.path.startsWith('.')) return namedLiteral(moduleAt(resolve(dirname(module.file), binding.path)), binding.name);
  throw new Error(`Unresolved constant ${name} in ${relative(root, module.file)}`);
}

function calls(node, visit, visitNode = () => {}) {
  visitNode(node);
  if (ts.isCallExpression(node) && ts.isPropertyAccessExpression(node.expression)) visit(node, node.expression);
  ts.forEachChild(node, child => calls(child, visit, visitNode));
}

function schemaBinding(module, node) {
  if (!node) return null;
  const binding = module.imports.get(ts.isIdentifier(node) ? node.text : node.expression?.getText());
  const match = binding?.path.match(/shared\/dist\/schemas\/([^/]+)\.js$/);
  if (!match) return null;
  return `${match[1]}/${ts.isPropertyAccessExpression(node) ? node.name.text : binding.name}`;
}

function describeRoute(module, path, method, handlers) {
  const operation = { method, path: path.replace(/:(\w+)/g, '{$1}'), module: relative(root, module.file).replaceAll('\\', '/'),
    validations: [], auth: null, permission: null, statuses: [], sends: [], errors: {} };
  for (const handler of handlers) {
    const name = ts.isCallExpression(handler) ? handler.expression.getText() : handler.getText();
    if (['requireAuth', 'requirePasswordSession', 'optionalAuth'].includes(name)) operation.auth = name;
    if (['requireAny', 'requireAll', 'requireOperation'].includes(name)) {
      operation.permission = { mode: name === 'requireAny' ? 'any' : 'all', codes: handler.arguments.map(arg => literal(module, arg)) };
    }
    if (name === 'validateRequest') {
      operation.validations.push({ schema: schemaBinding(module, handler.arguments[0]), target: handler.arguments[1]?.text ?? 'body' });
    }
    if (ts.isArrowFunction(handler) || ts.isFunctionExpression(handler)) calls(handler, (call, expression) => {
      const receiver = expression.expression.getText();
      if (receiver !== 'res' && !receiver.startsWith('res.')) return;
      if (['status', 'sendStatus'].includes(expression.name.text) && /^\d+$/.test(call.arguments[0]?.getText())) {
        const status = Number(call.arguments[0].getText());
        if (!operation.statuses.includes(status)) operation.statuses.push(status);
      }
      if (['send', 'json', 'sendFile', 'download', 'end'].includes(expression.name.text)) {
        operation.sends.push(call.arguments[0]?.getText().replace(/\s+/g, ' ') ?? '(empty)');
      }
    }, node => {
      if (ts.isNewExpression(node) && node.expression.getText() === 'CustomError') {
        const [code, status] = node.arguments ?? [];
        if (code && ts.isStringLiteralLike(code) && status && ts.isNumericLiteral(status)) {
          (operation.errors[status.text] ??= []).push(code.text);
        }
      }
    });
  }
  return operation;
}

export function inventory() {
  const app = moduleAt(resolve(root, 'server/app.js'));
  const operations = [];
  function scan(module, instance, prefix = '') {
    calls(module.source, (call, member) => {
      if (member.expression.getText() !== instance) return;
      const method = member.name.text;
      const [path, ...handlers] = call.arguments;
      if (method === 'use') {
        for (const handler of handlers) {
          const entry = module.imports.get(handler.getText());
          if (entry?.path.startsWith('./routes/')) {
            const mount = literal(module, path);
            scan(moduleAt(resolve(dirname(module.file), entry.path)), 'router', mount === '/' ? '' : mount);
          }
        }
      } else if (methods.has(method) && handlers.length) {
        const route = literal(module, path);
        operations.push(describeRoute(module, route === '/' && prefix ? prefix : prefix + route, method, handlers));
      } else if (method === 'all' || method === 'route') {
        throw new Error(`Add inventory support for ${instance}.${method} in ${module.file}`);
      }
    });
  }
  scan(app, 'app');
  const keys = new Set();
  for (const { method, path } of operations) {
    const key = `${method} ${path}`;
    if (keys.has(key)) throw new Error(`Duplicate route: ${key}`);
    keys.add(key);
  }
  return operations;
}
