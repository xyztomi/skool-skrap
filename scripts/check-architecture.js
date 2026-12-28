const { lstatSync, readFileSync, realpathSync } = require('node:fs')
const { dirname, join, normalize } = require('node:path').posix
const { SyntaxKind } = require('typescript/ast')
const { API } = require('typescript/sync')

const INFRASTRUCTURE = ['browser', 'library', 'media']
const PRESENTATION = ['terminal', 'cli']

function forbidden(file, specifier) {
  const layer = file.split('/')[1]
  if (!/^\.\.?\//.test(specifier)) return layer === 'domain'
  const [root, target] = join(dirname(file), specifier).split('/')
  if (layer === 'domain') return root !== 'src' || target !== 'domain'
  if (root === 'tests' || root === 'scripts') return true
  return root === 'src' && INFRASTRUCTURE.includes(layer) && PRESENTATION.includes(target)
}

function moduleSpecifier(node) {
  switch (node.kind) {
    case SyntaxKind.ImportDeclaration:
    case SyntaxKind.ExportDeclaration:
      return node.moduleSpecifier
    case SyntaxKind.ExternalModuleReference:
      return node.expression
    case SyntaxKind.ImportType:
      return node.argument.literal
    case SyntaxKind.CallExpression:
      if (
        node.expression.kind === SyntaxKind.ImportKeyword ||
        (node.expression.kind === SyntaxKind.Identifier && node.expression.text === 'require')
      )
        return node.arguments[0]
  }
}

function checkArchitecture(files, cwd = process.cwd()) {
  const root = realpathSync(cwd)
  const errors = []
  const api = new API()
  try {
    for (const file of files.map(normalize).sort()) {
      if (!/^src\/.*\.[cm]?[jt]sx?$/.test(file)) continue
      const path = join(root, file)
      if (!lstatSync(path, { throwIfNoEntry: false })?.isFile() || realpathSync(path) !== path) continue
      const lease = api.createSourceFile(file, readFileSync(path, 'utf8'))
      const source = lease.sourceFile
      const visit = node => {
        const spec = moduleSpecifier(node)
        if (
          (spec?.kind === SyntaxKind.StringLiteral || spec?.kind === SyntaxKind.NoSubstitutionTemplateLiteral) &&
          forbidden(file, spec.text)
        ) {
          const { line } = source.getLineAndCharacterOfPosition(spec.getStart())
          errors.push(`${file}:${line + 1}: forbidden dependency on ${spec.text}`)
        }
        node.forEachChild(visit)
      }
      visit(source)
      lease.dispose()
    }
  } finally {
    api.close()
  }
  return errors
}

module.exports = { checkArchitecture }
