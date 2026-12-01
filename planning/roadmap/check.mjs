// @ts-check
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const roadmap = dirname(fileURLToPath(import.meta.url));
const planning = dirname(roadmap);
const columns = ['Done', 'Priority', 'Task', 'Size', 'Branch', 'Depends On', 'Context'];
const colors = new Map([
  ['pending', 'fill:#E5E7EB,stroke:#6B7280,color:#111827'],
  ['done', 'fill:#DCFCE7,stroke:#16A34A,color:#14532D'],
]);

/** @type {string[]} */
const errors = [];

/** @typedef {{id: string, title: string, status: 'done' | 'pending', deps: string[], context: string}} Task */

/** @param {string} line */
function cells(line) {
  return line.trim().slice(1, -1).split('|').map(cell => cell.trim());
}

/** @param {string} markdown */
function withoutFences(markdown) {
  /** @type {string | undefined} */
  let fence;
  return markdown.split(/\r?\n/).map(line => {
    const content = line.replace(/^(?: {0,3}>[ \t]?)+/, '');
    const marker = /^ {0,3}(`{3,}|~{3,})(.*)$/.exec(content);
    if (fence) {
      if (marker && marker[1][0] === fence[0] && marker[1].length >= fence.length && !marker[2].trim()) {
        fence = undefined;
      }
      return '';
    }
    if (marker && (marker[1][0] === '~' || !marker[2].includes('`'))) {
      fence = marker[1];
      return '';
    }
    return line;
  }).join('\n');
}

function readTasks() {
  const markdown = withoutFences(readFileSync(join(roadmap, 'tasks.md'), 'utf8'));
  const sections = markdown.split(/^## Task Graph[ \t]*$/m);
  const table = (sections[1] ?? '').split(/^#{1,6} /m)[0].split('\n')
    .filter(line => /^\s*\|.*\|\s*$/.test(line)).map(cells);
  /** @type {Map<string, Task>} */
  const tasks = new Map();
  if (sections.length !== 2 || table[0]?.join('|') !== columns.join('|') ||
      table[1]?.length !== columns.length || !table[1].every(cell => /^:?-{3,}:?$/.test(cell))) {
    errors.push('tasks.md: expected one Task Graph table with the bootstrap columns');
    return tasks;
  }

  for (const [index, row] of table.slice(2).entries()) {
    const task = /^`(T\d{3})`\s+-\s+(.+)$/.exec(row[2] ?? '');
    if (row.length !== columns.length || !task || !/^\[[ xX]\]$/.test(row[0])) {
      errors.push(`tasks.md: invalid Task Graph row ${index + 1}`);
      continue;
    }
    const [, id, title] = task;
    const [, , , size, , dependsOn, context] = row;
    if (size !== 'L') errors.push(`tasks.md: ${id} has size ${size || '(empty)'}; expected L`);
    if (tasks.has(id)) errors.push(`tasks.md: duplicate task ID ${id}`);
    const deps = dependsOn === '—' ? [] : dependsOn.split(',').map(dep => dep.trim().replace(/^`|`$/g, ''));
    tasks.set(id, { id, title, status: row[0] === '[ ]' ? 'pending' : 'done', deps, context });
  }
  if (!tasks.size) errors.push('tasks.md: Task Graph has no task rows');
  for (const { id, deps } of tasks.values()) {
    for (const dep of deps) {
      if (!tasks.has(dep)) errors.push(`tasks.md: ${id} names missing dependency ${dep || '(empty)'}`);
    }
  }
  return tasks;
}

/** @param {Map<string, Task>} tasks */
function checkBriefs(tasks) {
  const briefs = readdirSync(join(roadmap, 'tasks'), { withFileTypes: true })
    .filter(entry => entry.isFile() && /^T\d{3}-.+\.md$/.test(entry.name));
  const filenames = new Set(briefs.map(brief => brief.name));
  for (const { id, context } of tasks.values()) {
    const paths = context.split(',').map(path => path.trim().replace(/^`|`$/g, ''));
    const expected = paths.filter(path => path.startsWith(`roadmap/tasks/${id}-`) && path.endsWith('.md'));
    if (expected.length !== 1) {
      errors.push(`tasks.md: ${id} must reference one matching brief in Context`);
    } else if (!filenames.has(expected[0].slice('roadmap/tasks/'.length))) {
      errors.push(`tasks.md: ${id} references missing brief ${expected[0]}`);
    }
  }
  for (const { name } of briefs) {
    const task = tasks.get(name.slice(0, 4));
    if (!task) {
      errors.push(`tasks/${name}: brief has no roadmap row`);
    } else if (!task.context.split(',').some(path => path.trim().replace(/^`|`$/g, '') === `roadmap/tasks/${name}`)) {
      errors.push(`tasks/${name}: brief is unreferenced by ${task.id}`);
    }
  }
}

/** @param {Map<string, Task>} tasks */
function checkGraph(tasks) {
  const file = 'dependencies.mmd';
  const nodes = new Map();
  const classes = new Map();
  const definitions = new Map();
  const edges = new Set();
  const lines = readFileSync(join(roadmap, file), 'utf8').split(/\r?\n/)
    .map(line => line.trim()).filter(line => line && !line.startsWith('%%'));
  if (!/^flowchart (?:TD|TB|LR|RL|BT)$/.test(lines.shift() ?? '')) errors.push(`${file}: expected a flowchart`);

  for (const line of lines) {
    const node = /^(T\d{3})\["([^"]+)"\]$/.exec(line);
    const edge = /^(T\d{3})\s*-->\s*(T\d{3})$/.exec(line);
    const assignment = /^class\s+(T\d{3}(?:\s*,\s*T\d{3})*)\s+(pending|done)$/.exec(line);
    const definition = /^classDef\s+(pending|done)\s+(.+)$/.exec(line);
    if (node) {
      if (nodes.has(node[1])) errors.push(`${file}: duplicate node ${node[1]}`);
      nodes.set(node[1], node[2]);
    } else if (edge) {
      const key = `${edge[1]} --> ${edge[2]}`;
      if (edges.has(key)) errors.push(`${file}: duplicate edge ${key}`);
      edges.add(key);
    } else if (assignment) {
      for (const id of assignment[1].split(/\s*,\s*/)) {
        if (classes.has(id)) errors.push(`${file}: duplicate class for ${id}`);
        classes.set(id, assignment[2]);
      }
    } else if (definition) {
      if (definitions.has(definition[1])) errors.push(`${file}: duplicate classDef ${definition[1]}`);
      definitions.set(definition[1], definition[2].replace(/\s/g, '').replace(/;$/, ''));
    } else {
      errors.push(`${file}: unsupported line: ${line}`);
    }
  }

  const expectedEdges = new Set();
  for (const { id, title, status, deps } of tasks.values()) {
    if (!nodes.has(id)) errors.push(`${file}: missing node ${id}`);
    else if (nodes.get(id) !== `${id} ${title}`) errors.push(`${file}: ${id} node label differs from tasks.md`);
    if (classes.get(id) !== status) errors.push(`${file}: ${id} class is ${classes.get(id) ?? 'missing'}; expected ${status}`);
    for (const dep of deps) expectedEdges.add(`${dep} --> ${id}`);
  }
  for (const id of nodes.keys()) if (!tasks.has(id)) errors.push(`${file}: unexpected node ${id}`);
  for (const id of classes.keys()) if (!tasks.has(id)) errors.push(`${file}: unexpected class for ${id}`);
  for (const edge of expectedEdges) if (!edges.has(edge)) errors.push(`${file}: missing edge ${edge}`);
  for (const edge of edges) if (!expectedEdges.has(edge)) errors.push(`${file}: unexpected edge ${edge}`);
  for (const [name, style] of colors) {
    if (definitions.get(name) !== style) errors.push(`${file}: classDef ${name} differs from bootstrap`);
  }
}

/** @param {string} markdown @param {number} start */
function linkDestination(markdown, start) {
  if (markdown[start] === '<') return /^<((?:\\.|[^<>\\\r\n])*)>/.exec(markdown.slice(start))?.[1];
  let depth = 0;
  let end = start;
  for (; end < markdown.length; end++) {
    const character = markdown[end];
    if (/\s/.test(character)) break;
    if (character === '\\' && /[!-/:-@[-`{-~]/.test(markdown[end + 1] ?? '')) end++;
    else if (character === '(') depth++;
    else if (character === ')') {
      if (depth === 0) return markdown.slice(start, end);
      depth--;
    }
  }
  return depth === 0 ? markdown.slice(start, end) : undefined;
}

/** @param {string} directory */
function checkLinks(directory) {
  for (const entry of readdirSync(directory, { withFileTypes: true })) {
    const file = join(directory, entry.name);
    if (entry.isDirectory()) checkLinks(file);
    if (!entry.isFile() || !/\.(?:md|markdown)$/i.test(entry.name)) continue;
    const markdown = withoutFences(readFileSync(file, 'utf8'))
      .replace(/<!--[\s\S]*?(?:-->|$)|(?<![\\`])(`+)(?!`)[\s\S]*?(?<!`)\1(?!`)/g,
        literal => literal.replace(/[^\n]/g, ' '));
    const links = /(?<!\\)\[(?:\\.|[^\\[\]]|\[[^\[\]]*\])*\]\([ \t]*(?:\n[ \t]*)?|^ {0,3}\[(?:\\.|[^\\[\]\n])+\]:[ \t]*(?:\n[ \t]*)?/gm;
    for (const match of markdown.matchAll(links)) {
      const target = linkDestination(markdown, match.index + match[0].length);
      if (!target || /^(?:[a-z][a-z\d+.-]*:|\/|#|\?)/i.test(target)) continue;
      const path = target.replace(/\\([!-/:-@[-`{-~])/g, '$1').split(/[?#]/, 1)[0];
      const location = `${relative(planning, file)}:${markdown.slice(0, match.index).split('\n').length}`;
      try {
        if (path && !existsSync(resolve(dirname(file), decodeURIComponent(path)))) {
          errors.push(`${location}: missing link target ${target}`);
        }
      } catch {
        errors.push(`${location}: invalid link target ${target}`);
      }
    }
  }
}

try {
  const tasks = readTasks();
  checkBriefs(tasks);
  checkGraph(tasks);
  checkLinks(planning);
  if (!errors.length && process.argv.includes('--dry-run')) {
    const runnable = [...tasks.values()]
      .filter(task => task.status === 'pending' && task.deps.every(dep => tasks.get(dep)?.status === 'done'))
      .map(task => task.id);
    console.log(`Runnable: ${runnable.join(', ') || 'none'}`);
  } else if (!errors.length) {
    console.log(`Roadmap check passed (${tasks.size} tasks).`);
  }
} catch (error) {
  errors.push(error instanceof Error ? error.message : String(error));
}
if (errors.length) {
  for (const error of errors) console.error(error);
  process.exitCode = 1;
}
