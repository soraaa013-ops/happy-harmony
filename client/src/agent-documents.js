import * as Y from 'yjs';
import { documentComments } from './document-comments.js';
import { b64, unb64, random } from './crypto.js';

export function operationId() {
  const bytes = random(12);
  return (
    'h' +
    Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0'))
      .join('')
      .slice(1)
  );
}

export const blockTypes = {
  paragraph: '段落',
  heading: '标题',
  bulletListItem: '项目列表',
  numberedListItem: '编号列表',
  checkListItem: '核对项',
  toggleListItem: '折叠项',
  quote: '引用',
  codeBlock: '代码块',
  divider: '分隔线'
};
const marks = new Set(['bold', 'italic', 'strike', 'underline', 'code', 'link']);

export function openDocument(state, userId = null) {
  const doc = new Y.Doc();
  Y.applyUpdate(doc, unb64(state.update));
  const root = doc.getXmlFragment('document');
  const remote=Symbol('server');
  const localUpdates=[];
  let changed=false;
  doc.on('update',(update,origin)=>{
    if(origin===remote){changed=true;return;}
    localUpdates.push(update);
    if(localUpdates.length>=64)localUpdates.splice(0,localUpdates.length,Y.mergeUpdates(localUpdates));
  });
  const runs = [];
  const skipped = [];
  const entries = [];
  function inlineRuns(element, container) {
    const children = element.toArray();
    const known = children.every(node => node.nodeName === 'hardBreak' ||
      (node instanceof Y.XmlText && node.toDelta().every(op => typeof op.insert === 'string')));
    if (!known) return null;
    const texts = children.filter(node => node instanceof Y.XmlText);
    return (texts.length ? texts : [null]).map(node => ({
      type: element.nodeName, container, element, node,
      value: node ? node.toDelta().map(op => op.insert).join('') : ''
    }));
  }
  function readTable(element, container) {
    const rows = [];
    for (const row of element.toArray()) {
      if (row.nodeName !== 'tableRow') return null;
      const cells = [];
      for (const cell of row.toArray()) {
        if (!['tableHeader', 'tableCell'].includes(cell.nodeName)) return null;
        const content = [];
        for (const paragraph of cell.toArray()) {
          if (paragraph.nodeName !== 'tableParagraph') return null;
          const inlines = inlineRuns(paragraph, container);
          if (!inlines) return null;
          content.push(...inlines);
        }
        cells.push({element: cell, content});
      }
      rows.push(cells);
    }
    return {type: 'table', rows, element};
  }
  function scan(group) {
    for (const container of group.toArray()) {
      if (container.nodeName !== 'blockContainer') continue;
      const [element, ...other] = container.toArray();
      const type = element?.nodeName;
      if (type === 'table') {
        const table = readTable(element, container);
        if (table) entries.push(table);
        else skipped.push(type);
      } else if (element && Object.hasOwn(blockTypes, type) && type !== 'divider') {
        const inlines = inlineRuns(element, container);
        if (inlines) {
          runs.push(...inlines);
          entries.push(...inlines);
        } else skipped.push(type);
      } else if (type === 'divider') entries.push({type});
      else if (type) skipped.push(type);
      for (const child of other) if (child.nodeName === 'blockGroup') scan(child);
    }
  }
  function indexContent() {
    entries.length=0;runs.length=0;skipped.length=0;
    for (const group of root.toArray()) if (group.nodeName === 'blockGroup') scan(group);
  }
  indexContent();
  function applyServer(state) {
    changed=false;
    Y.applyUpdate(doc,unb64(state.update),remote);
    if(changed)indexContent();
    return changed;
  }
  function selectionAnchor(run,from,to) {
    if(!run.node)return null;
    const start=Y.createRelativePositionFromTypeIndex(run.node,from);
    const end=from===to ? start : Y.createRelativePositionFromTypeIndex(run.node,to,-1);
    return [start,end];
  }
  function selectionOffsets(node,anchors) {
    if(!node || !anchors)return null;
    const points=anchors.map(anchor=>Y.createAbsolutePositionFromRelativePosition(anchor,doc));
    if(!points.every(p=>p?.type===node))return null;
    return points.map(p=>p.index);
  }
  function format(run, start, end, mark, href) {
    if (!run?.node || start < 0 || end > run.node.length || start >= end)
      throw Error('请先选中要设置格式的文字');
    if (!marks.has(mark) || run.type === 'codeBlock') throw Error('此处不支持该格式');
    let offset = 0,
      active = true;
    for (const { insert, attributes } of run.node.toDelta()) {
      const finish = offset + insert.length;
      if (offset < end && start < finish && !attributes?.[mark]) active = false;
      offset = finish;
    }
    let attrs = active ? null : {};
    if (mark === 'link') {
      if (href && !/^https?:\/\/|^mailto:/i.test(href)) throw Error('请输入 HTTP、HTTPS 或邮件链接');
      attrs = href ? { href } : null;
    }
    run.node.format(start, end - start, { [mark]: attrs });
  }
  function replace(run, value) {
    const old = run.value;
    if (old === value) return;
    let start = 0,
      end = 0;
    while (start < old.length && start < value.length && old[start] === value[start]) start++;
    while (
      end < old.length - start &&
      end < value.length - start &&
      old[old.length - 1 - end] === value[value.length - 1 - end]
    )
      end++;
    // Keep UTF-16 surrogate pairs together when comparing adjacent emoji.
    if (start && /[\uD800-\uDBFF]/.test(old[start - 1])) start--;
    if (end && /[\uDC00-\uDFFF]/.test(old[old.length - end])) end--;
    if (!run.node) {
      run.node = new Y.XmlText();
      run.element.push([run.node]);
    }
    run.node.delete(start, old.length - start - end);
    const inserted = value.slice(start, value.length - end);
    if (inserted) run.node.insert(start, inserted);
    run.value = value;
  }
  function insertBlock(type, parent, position) {
    const sibling=position==='before' || position==='after';
    const owner = parent?.container || root;
    let group = sibling ? owner.parent : owner.toArray().find((el) => el.nodeName === 'blockGroup');
    if(sibling && group?.nodeName!=='blockGroup')throw Error('所选块已移动或删除');
    if (!group) {
      group = new Y.XmlElement('blockGroup');
      owner.push([group]);
    }
    const container = new Y.XmlElement('blockContainer'),
      element = new Y.XmlElement(type);
    container.setAttribute('id', operationId());
    if(sibling)group.insert(group.toArray().indexOf(owner)+(position==='after'?1:0),[container]);
    else group.push([container]);
    container.push([element]);
    return {container, element};
  }
  function appendTable(rowCount, columnCount, parent, position) {
    if (![rowCount, columnCount].every(size => Number.isSafeInteger(size) && size >= 1 && size <= 20))
      throw Error('请输入 1 到 20 之间的行数和列数');
    const {element} = insertBlock('table', parent, position);
    for (let r = 0; r < rowCount; r++) {
      const row = new Y.XmlElement('tableRow');
      element.push([row]);
      for (let c = 0; c < columnCount; c++) {
        const cell = new Y.XmlElement(r === 0 ? 'tableHeader' : 'tableCell');
        row.push([cell]);
        cell.push([new Y.XmlElement('tableParagraph')]);
      }
    }
    indexContent();
    return entries.find(entry=>entry.element===element);
  }
  function append(value, type = 'paragraph', { level = 1, parent, position } = {}) {
    if (!Object.hasOwn(blockTypes, type)) throw Error('未知块类型');
    const {container, element} = insertBlock(type, parent, position);
    if (type === 'divider') {
      indexContent();
      return null;
    }
    if (type === 'heading') element.setAttribute('level', level);
    if (type === 'checkListItem') element.setAttribute('checked', false);
    if (type === 'codeBlock') element.setAttribute('language', 'text');
    const run = { type, container, element, node: null, value: '' };
    replace(run, value);
    indexContent();
    return runs.find(item=>item.element===element);
  }
  return {
    runs,
    entries,
    appendTable,
    skipped,
    format,
    replace,
    append,
    comments: documentComments(doc, userId, operationId),
    applyServer,
    selectionAnchor,
    selectionOffsets,
    stateVector: () => b64(Y.encodeStateVector(doc)),
    dirty: () => localUpdates.length>0,
    acknowledged: () => {localUpdates.length=0;},
    update: () => b64(Y.mergeUpdates(localUpdates)),
    close: () => doc.destroy()
  };
}
