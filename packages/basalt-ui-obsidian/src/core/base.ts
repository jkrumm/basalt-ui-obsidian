/**
 * Obsidian Bases, read-only: `parseBase` reads a `.base` file, `runBaseView` picks the notes one of
 * its views shows. A filter statement is evaluated by a small interpreter of the Bases expression
 * syntax; anything outside what it reads (a formula, an unknown function) is an error that names it,
 * never a silently empty result. The rows are notes: an attachment has no properties to show.
 * Framework-free: text and a `VaultIndex` in, plain data out.
 */
import { parse as parseYaml } from 'yaml'

import { resolveLinkPath } from './links.js'
import type { VaultIndex, VaultNote } from './types.js'

export type BaseFilter =
  | string
  | { readonly and: readonly BaseFilter[] }
  | { readonly or: readonly BaseFilter[] }
  | { readonly not: readonly BaseFilter[] }

export type BaseDirection = 'ASC' | 'DESC'

export type BaseSort = { readonly property: string; readonly direction: BaseDirection }

export type BaseView = {
  readonly name: string
  /** `table` and `cards` are drawn; any other type is kept so a renderer can say so. */
  readonly type: string
  readonly filters?: BaseFilter
  /** Property ids in column order, each with its `file.`, `note.` or `formula.` prefix. */
  readonly order: readonly string[]
  readonly sort: readonly BaseSort[]
  readonly groupBy?: BaseSort
  readonly limit?: number
}

export type Base = {
  readonly filters?: BaseFilter
  /** Property id (prefixed) -> the column heading `properties.<id>.displayName` gives it. */
  readonly displayNames: ReadonlyMap<string, string>
  readonly views: readonly BaseView[]
}

export type BaseRow = {
  readonly note: VaultNote
  /**
   * One value per column, in column order: the raw frontmatter or file value, with a file (`file.links`)
   * as the `[[wikilink]]` that names it and `file.mtime` as a `Date`.
   */
  readonly cells: readonly unknown[]
}

export type BaseColumn = { readonly id: string; readonly label: string }

export type BaseGroup = {
  /** The group's value; absent without `groupBy`, and empty for the rows that have no value. */
  readonly label?: string
  readonly rows: readonly BaseRow[]
}

export type BaseResult = {
  readonly columns: readonly BaseColumn[]
  readonly groups: readonly BaseGroup[]
  readonly count: number
  /** Files the filters pick that are not notes (a PDF, an image): counted, never a row. */
  readonly omitted: number
}

/** A part of a base this reader cannot read; the message says which. */
export class BaseError extends Error {
  override readonly name = 'BaseError'
}

/* ------------------------------------------------------------------ parse */

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

/** `date` and `note.date` are one property; `file.` and `formula.` ids stay as written. */
function propertyId(id: string): string {
  return /^(note|file|formula)\./.test(id) ? id : `note.${id}`
}

function parseFilter(value: unknown): BaseFilter {
  if (typeof value === 'string') return value
  if (isRecord(value)) {
    const [key, ...others] = Object.keys(value)
    const list = key === undefined ? undefined : value[key]
    if (others.length === 0 && (key === 'and' || key === 'or' || key === 'not')) {
      const filters = (Array.isArray(list) ? list : [list]).map(parseFilter)
      if (key === 'and') return { and: filters }
      return key === 'or' ? { or: filters } : { not: filters }
    }
  }
  throw new BaseError(`a filter that is neither a statement nor and, or, not`)
}

function parseSort(value: unknown): BaseSort | undefined {
  if (!isRecord(value) || typeof value['property'] !== 'string') return undefined
  const direction = String(value['direction']).toUpperCase() === 'DESC' ? 'DESC' : 'ASC'
  return { property: propertyId(value['property']), direction }
}

function parseView(value: unknown, position: number): BaseView {
  const view = isRecord(value) ? value : {}
  const order = Array.isArray(view['order'])
    ? view['order'].filter((id): id is string => typeof id === 'string').map(propertyId)
    : []
  const sort = (Array.isArray(view['sort']) ? view['sort'] : [])
    .map(parseSort)
    .filter((entry): entry is BaseSort => entry !== undefined)
  const groupBy = parseSort(view['groupBy'])
  return {
    name: typeof view['name'] === 'string' ? view['name'] : `View ${position + 1}`,
    type: typeof view['type'] === 'string' ? view['type'] : 'table',
    ...(view['filters'] !== undefined && { filters: parseFilter(view['filters']) }),
    order: order.length === 0 ? ['file.name'] : order,
    sort,
    ...(groupBy !== undefined && { groupBy }),
    ...(typeof view['limit'] === 'number' && { limit: view['limit'] }),
  }
}

/** Reads a `.base` file's YAML. Throws `BaseError` when it is not a base. */
export function parseBase(source: string): Base {
  let parsed: unknown
  try {
    parsed = parseYaml(source)
  } catch (error) {
    throw new BaseError('a file that is not valid YAML', { cause: error })
  }
  const root = parsed ?? {}
  if (!isRecord(root)) throw new BaseError('a file that is not a base')

  const displayNames = new Map<string, string>()
  if (isRecord(root['properties'])) {
    for (const [id, config] of Object.entries(root['properties'])) {
      if (isRecord(config) && typeof config['displayName'] === 'string') {
        displayNames.set(propertyId(id), config['displayName'])
      }
    }
  }
  const views = Array.isArray(root['views']) ? root['views'].map(parseView) : []
  return {
    ...(root['filters'] !== undefined && { filters: parseFilter(root['filters']) }),
    displayNames,
    views: views.length === 0 ? [parseView({ name: 'Table' }, 0)] : views,
  }
}

/* ------------------------------------------------------------------ expressions */

type Token = { readonly kind: 'number' | 'string' | 'name' | 'symbol'; readonly text: string }

const TOKEN_RE =
  /\s*(?:(\d+(?:\.\d+)?)|"((?:\\.|[^"\\])*)"|'((?:\\.|[^'\\])*)'|([\p{L}_$][\p{L}\p{N}_$]*)|(&&|\|\||==|!=|>=|<=|[!<>().,+\-*/[\]]))/uy

function tokenize(source: string): Token[] {
  const tokens: Token[] = []
  const re = new RegExp(TOKEN_RE.source, TOKEN_RE.flags)
  const end = source.trimEnd().length
  while (re.lastIndex < end) {
    const at = re.lastIndex
    const match = re.exec(source)
    if (match === null) throw new BaseError(`the expression ${source.slice(at).trim()}`)
    const [, number, double, single, name, symbol] = match
    if (number !== undefined) tokens.push({ kind: 'number', text: number })
    else if (name !== undefined) tokens.push({ kind: 'name', text: name })
    else if (symbol !== undefined) tokens.push({ kind: 'symbol', text: symbol })
    else tokens.push({ kind: 'string', text: (double ?? single ?? '').replace(/\\(.)/g, '$1') })
  }
  return tokens
}

type Expression =
  | { readonly op: 'literal'; readonly value: unknown }
  | { readonly op: 'name'; readonly name: string }
  | { readonly op: 'member'; readonly of: Expression; readonly name: string }
  | { readonly op: 'call'; readonly of: Expression; readonly args: readonly Expression[] }
  | { readonly op: 'unary'; readonly sign: string; readonly arg: Expression }
  | {
      readonly op: 'binary'
      readonly sign: string
      readonly left: Expression
      readonly right: Expression
    }

/** Binary operators, loosest first. */
const PRECEDENCE = [['||'], ['&&'], ['==', '!='], ['<', '>', '<=', '>='], ['+', '-'], ['*', '/']]

function parseExpression(source: string): Expression {
  const tokens = tokenize(source)
  let at = 0
  const fail = (): never => {
    throw new BaseError(`the expression ${source}`)
  }
  const is = (symbol: string): boolean =>
    tokens[at]?.kind === 'symbol' && tokens[at]?.text === symbol
  const eat = (symbol: string): boolean => {
    if (!is(symbol)) return false
    at += 1
    return true
  }

  function primary(): Expression {
    const token = tokens[at++]
    if (token === undefined) return fail()
    if (token.kind === 'number') return { op: 'literal', value: Number(token.text) }
    if (token.kind === 'string') return { op: 'literal', value: token.text }
    if (token.kind === 'name') {
      if (token.text === 'true' || token.text === 'false') {
        return { op: 'literal', value: token.text === 'true' }
      }
      return token.text === 'null'
        ? { op: 'literal', value: null }
        : { op: 'name', name: token.text }
    }
    if (token.text !== '(') return fail()
    const inner = binary(0)
    if (!eat(')')) fail()
    return inner
  }

  function postfix(): Expression {
    let expression = primary()
    for (;;) {
      if (eat('.')) {
        const token = tokens[at++]
        if (token?.kind !== 'name') return fail()
        expression = { op: 'member', of: expression, name: token.text }
      } else if (eat('[')) {
        const key = tokens[at++]
        if (key?.kind !== 'string' || !eat(']')) return fail()
        expression = { op: 'member', of: expression, name: key.text }
      } else if (eat('(')) {
        const args: Expression[] = []
        while (!eat(')')) {
          args.push(binary(0))
          if (!eat(',') && !is(')')) fail()
        }
        expression = { op: 'call', of: expression, args }
      } else return expression
    }
  }

  function unary(): Expression {
    for (const sign of ['!', '-']) {
      if (eat(sign)) return { op: 'unary', sign, arg: unary() }
    }
    return postfix()
  }

  function binary(level: number): Expression {
    const signs = PRECEDENCE[level]
    if (signs === undefined) return unary()
    let left = binary(level + 1)
    for (;;) {
      const sign = signs.find(eat)
      if (sign === undefined) return left
      left = { op: 'binary', sign, left, right: binary(level + 1) }
    }
  }

  const expression = binary(0)
  if (at !== tokens.length) fail()
  return expression
}

/* ------------------------------------------------------------------ values */

/** A vault file as an expression sees it: `file`, `this.file`, the target of a link. */
class VaultFile {
  constructor(
    readonly path: string,
    readonly note: VaultNote | undefined,
  ) {}

  get name(): string {
    return this.path.slice(this.path.lastIndexOf('/') + 1)
  }

  get basename(): string {
    return this.name.replace(/\.[^.]*$/, '')
  }

  get ext(): string {
    return this.name.slice(this.basename.length + 1)
  }

  get folder(): string {
    return this.path.slice(0, Math.max(this.path.lastIndexOf('/'), 0))
  }
}

type Scope = {
  readonly index: VaultIndex
  readonly file: VaultFile
  readonly self: VaultFile
}

const WIKILINK_VALUE_RE = /^\[\[([^\]|#]*)(?:#[^\]|]*)?(?:\|[^\]]*)?\]\]$/

/** The file a value names: a file itself, or a `[[wikilink]]` property resolved from its note. */
function fileOf(value: unknown, scope: Scope): string | undefined {
  if (value instanceof VaultFile) return value.path
  if (typeof value !== 'string') return undefined
  const target = WIKILINK_VALUE_RE.exec(value)?.[1]?.trim()
  if (target === undefined) return undefined
  return (
    scope.index.resolve(target, scope.file.path)?.path ??
    resolveLinkPath(target, scope.file.path, scope.index.attachments)
  )
}

function equals(left: unknown, right: unknown, scope: Scope): boolean {
  if (left instanceof VaultFile || right instanceof VaultFile) {
    const path = fileOf(left, scope)
    return path !== undefined && path === fileOf(right, scope)
  }
  if (Array.isArray(left) && Array.isArray(right)) {
    return left.length === right.length && left.every((item, i) => equals(item, right[i], scope))
  }
  if (left instanceof Date || right instanceof Date) return sortText(left) === sortText(right)
  return (left ?? null) === (right ?? null)
}

function isEmpty(value: unknown): boolean {
  if (value === undefined || value === null || value === '') return true
  if (Array.isArray(value)) return value.length === 0
  return isRecord(value) && !(value instanceof VaultFile) && Object.keys(value).length === 0
}

function hasTag(tags: readonly string[], wanted: string): boolean {
  const name = wanted.replace(/^#/, '').toLowerCase()
  return tags.some((tag) => {
    const own = tag.toLowerCase()
    return own === name || own.startsWith(`${name}/`)
  })
}

const FILE_METHODS: Record<string, (file: VaultFile, args: unknown[], scope: Scope) => boolean> = {
  inFolder: (file, [folder]) => {
    const wanted = String(folder).replace(/^\/|\/$/g, '')
    return wanted === '' || file.folder === wanted || file.folder.startsWith(`${wanted}/`)
  },
  hasLink: (file, [other], scope) => {
    const path =
      fileOf(other, scope) ??
      (typeof other === 'string' ? fileOf(`[[${other}]]`, scope) : undefined)
    return path !== undefined && (file.note?.links.some((l) => l.resolvedPath === path) ?? false)
  },
  hasTag: (file, args) => args.some((tag) => hasTag(file.note?.tags ?? [], String(tag))),
  hasProperty: (file, [name]) => Object.hasOwn(file.note?.frontmatter ?? {}, String(name)),
}

function fileProperty(file: VaultFile, name: string): unknown {
  switch (name) {
    case 'name':
    case 'basename':
    case 'path':
    case 'ext':
    case 'folder':
      return file[name]
    case 'file':
      return file
    case 'tags':
      return file.note?.tags ?? []
    case 'links':
      return (file.note?.links ?? []).flatMap((l) =>
        l.resolvedPath === undefined ? [] : [new VaultFile(l.resolvedPath, undefined)],
      )
    case 'mtime': {
      const mtime = file.note?.mtime
      return mtime === undefined || !Number.isFinite(mtime) ? undefined : new Date(mtime)
    }
    case 'properties':
      return file.note?.frontmatter ?? {}
    default:
      throw new BaseError(`the property file.${name}`)
  }
}

function includes(value: unknown, wanted: unknown, scope: Scope): boolean {
  if (Array.isArray(value)) return value.some((item) => equals(item, wanted, scope))
  return typeof value === 'string' && value.includes(String(wanted))
}

function method(target: unknown, name: string, args: unknown[], scope: Scope): unknown {
  if (target instanceof VaultFile) {
    const run = Object.hasOwn(FILE_METHODS, name) ? FILE_METHODS[name] : undefined
    if (run !== undefined) return run(target, args, scope)
  }
  switch (name) {
    case 'isEmpty':
      return isEmpty(target)
    case 'contains':
      return includes(target, args[0], scope)
    case 'containsAny':
      return args.some((wanted) => includes(target, wanted, scope))
    case 'containsAll':
      return args.every((wanted) => includes(target, wanted, scope))
    case 'startsWith':
      return typeof target === 'string' && target.startsWith(String(args[0]))
    case 'endsWith':
      return typeof target === 'string' && target.endsWith(String(args[0]))
    case 'lower':
      return typeof target === 'string' ? target.toLowerCase() : target
    default:
      throw new BaseError(`the function ${name}()`)
  }
}

function globalFunction(name: string, args: unknown[]): unknown {
  const [first] = args
  if (name === 'list') {
    if (Array.isArray(first)) return first
    return first === undefined || first === null ? [] : [first]
  }
  if (name === 'number') return Number(first)
  throw new BaseError(`the function ${name}()`)
}

function compare(sign: string, left: unknown, right: unknown): boolean {
  // A missing property is neither above nor below anything.
  if (left === undefined || left === null || right === undefined || right === null) return false
  const order =
    typeof left === 'number' && typeof right === 'number'
      ? left - right
      : sortText(left).localeCompare(sortText(right))
  if (sign === '<') return order < 0
  if (sign === '>') return order > 0
  return sign === '<=' ? order <= 0 : order >= 0
}

function evaluate(expression: Expression, scope: Scope): unknown {
  switch (expression.op) {
    case 'literal':
      return expression.value
    case 'name':
      if (expression.name === 'file') return scope.file
      if (expression.name === 'this') return { file: scope.self }
      if (expression.name === 'note') return scope.file.note?.frontmatter ?? {}
      if (expression.name === 'formula') throw new BaseError('formulas')
      return scope.file.note?.frontmatter[expression.name]
    case 'member': {
      const target = evaluate(expression.of, scope)
      if (target instanceof VaultFile) return fileProperty(target, expression.name)
      if (expression.name === 'length' && (Array.isArray(target) || typeof target === 'string')) {
        return target.length
      }
      return isRecord(target) && Object.hasOwn(target, expression.name)
        ? target[expression.name]
        : undefined
    }
    case 'call': {
      const args = expression.args.map((arg) => evaluate(arg, scope))
      const { of } = expression
      if (of.op === 'name') return globalFunction(of.name, args)
      if (of.op !== 'member') throw new BaseError('a call of something that is not a function')
      return method(evaluate(of.of, scope), of.name, args, scope)
    }
    case 'unary': {
      const value = evaluate(expression.arg, scope)
      return expression.sign === '!' ? !value : -Number(value)
    }
    case 'binary': {
      const { sign } = expression
      const left = evaluate(expression.left, scope)
      if (sign === '&&') return Boolean(left) && Boolean(evaluate(expression.right, scope))
      if (sign === '||') return Boolean(left) || Boolean(evaluate(expression.right, scope))
      const right = evaluate(expression.right, scope)
      if (sign === '==') return equals(left, right, scope)
      if (sign === '!=') return !equals(left, right, scope)
      if (sign === '+') {
        return typeof left === 'number' && typeof right === 'number'
          ? left + right
          : `${String(left)}${String(right)}`
      }
      if (sign === '-') return Number(left) - Number(right)
      if (sign === '*') return Number(left) * Number(right)
      if (sign === '/') return Number(left) / Number(right)
      return compare(sign, left, right)
    }
  }
}

function compileFilter(filter: BaseFilter): (scope: Scope) => boolean {
  if (typeof filter === 'string') {
    const expression = parseExpression(filter)
    return (scope) => Boolean(evaluate(expression, scope))
  }
  if ('and' in filter) {
    const all = filter.and.map(compileFilter)
    return (scope) => all.every((test) => test(scope))
  }
  if ('or' in filter) {
    const any = filter.or.map(compileFilter)
    return (scope) => any.some((test) => test(scope))
  }
  const none = filter.not.map(compileFilter)
  return (scope) => !none.some((test) => test(scope))
}

/* ------------------------------------------------------------------ views */

function propertyOf(file: VaultFile, id: string): unknown {
  const dot = id.indexOf('.')
  const prefix = id.slice(0, dot)
  const name = id.slice(dot + 1)
  if (prefix === 'formula') throw new BaseError('formulas')
  if (prefix === 'file') return fileProperty(file, name)
  return file.note?.frontmatter[name]
}

/** A cell as the public rows carry it: a file becomes the `[[wikilink]]` that names it. */
function cellValue(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(cellValue)
  if (!(value instanceof VaultFile)) return value
  return `[[${value.path.replace(/\.md$/, '')}|${value.basename}]]`
}

const COLLATOR = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' })

/** A value as the text it sorts and groups by; empty for a missing one. */
function sortText(value: unknown): string {
  if (value === undefined || value === null) return ''
  if (Array.isArray(value)) return value.map(sortText).filter(Boolean).join(', ')
  if (value instanceof VaultFile) return value.basename
  if (value instanceof Date) return value.toISOString()
  return String(value).replace(WIKILINK_VALUE_RE, '$1')
}

/** Rows without a value come last in either direction. */
function compareValues(a: unknown, b: unknown, direction: BaseDirection): number {
  const left = sortText(a)
  const right = sortText(b)
  if (left === '' || right === '') return Number(left === '') - Number(right === '')
  const order =
    typeof a === 'number' && typeof b === 'number' ? a - b : COLLATOR.compare(left, right)
  return direction === 'DESC' ? -order : order
}

/**
 * The notes one view of `base` shows. `thisPath` is what `this.file` names: the note that embeds
 * the base, or the base file itself when it is opened. Throws `BaseError` on what it cannot read.
 */
export function runBaseView(
  base: Base,
  view: BaseView,
  index: VaultIndex,
  thisPath: string,
): BaseResult {
  if (view.type !== 'table' && view.type !== 'cards') {
    throw new BaseError(`the view type ${view.type}`)
  }
  const tests = [base.filters, view.filters]
    .filter((filter): filter is BaseFilter => filter !== undefined)
    .map(compileFilter)
  const self = new VaultFile(thisPath, index.byPath.get(thisPath))

  const picked = (file: VaultFile): boolean => tests.every((test) => test({ index, file, self }))
  // A base file is the query, not one of the files it lists.
  const omitted = index.attachments.filter(
    (path) => !index.bases.has(path) && picked(new VaultFile(path, undefined)),
  ).length

  const files = index.notes
    .map((note) => new VaultFile(note.path, note))
    .filter(picked)
    .toSorted((a, b) => {
      for (const { property, direction } of view.sort) {
        const order = compareValues(propertyOf(a, property), propertyOf(b, property), direction)
        if (order !== 0) return order
      }
      return COLLATOR.compare(a.name, b.name)
    })
    .slice(0, view.limit)

  const columns = view.order.map((id) => ({
    id,
    label:
      base.displayNames.get(id) ?? (id === 'file.name' ? 'Name' : id.slice(id.indexOf('.') + 1)),
  }))
  const toRow = (file: VaultFile): BaseRow => ({
    // Every listed file is built from a note above.
    note: file.note as VaultNote,
    cells: view.order.map((id) => cellValue(propertyOf(file, id))),
  })

  const { groupBy } = view
  if (groupBy === undefined) {
    return { columns, groups: [{ rows: files.map(toRow) }], count: files.length, omitted }
  }
  const grouped = new Map<string, VaultFile[]>()
  for (const file of files) {
    const label = sortText(propertyOf(file, groupBy.property))
    const members = grouped.get(label)
    if (members === undefined) grouped.set(label, [file])
    else members.push(file)
  }
  const groups = [...grouped]
    .toSorted(([a], [b]) => compareValues(a, b, groupBy.direction))
    .map(([label, members]) => ({ label, rows: members.map(toRow) }))
  return { columns, groups, count: files.length, omitted }
}
