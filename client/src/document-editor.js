import { blockTypes } from './agent-documents.js';

function el(tag, text) {
  const node = document.createElement(tag);
  if (text != null) node.textContent = text;
  return node;
}
function input(label, tag = 'textarea') {
  const control = el(tag);
  control.setAttribute('aria-label', label);
  control.placeholder = label;
  return control;
}
function choices(label, pairs) {
  const select = input(label, 'select');
  for (const [value, caption] of pairs) {
    const option = el('option', caption);
    option.value = value;
    select.append(option);
  }
  return select;
}

const tools = { bold: '粗体', italic: '斜体', underline: '下划线', strike: '删除线', code: '行内代码' };
const markup = {
  bold: 'strong',
  italic: 'em',
  underline: 'u',
  strike: 's',
  code: 'code',
  link: 'u',
  comment: 'mark'
};
function renderText(preview, run) {
  preview.replaceChildren();
  for (const { insert, attributes } of run.node?.toDelta() || []) {
    let item = document.createTextNode(insert);
    for (const [name, value] of Object.entries(attributes || {})) {
      const tag = markup[name.replace(/--[a-zA-Z0-9+/=]{8}$/, '')];
      if (!tag) continue;
      const span = el(tag);
      if (name === 'link') span.title = value.href;
      span.append(item);
      item = span;
    }
    preview.append(item);
  }
}

export function renderDocumentEditor(panel, editor, act) {
  const edit = el('fieldset'),
    toolbar = el('div'),
    blocks = el('div');
  edit.style.cssText = 'min-width:0;margin:0;padding:0;border:0';
  panel.append(edit);
  edit.append(toolbar, blocks);
  let selected, composing=false;
  edit.addEventListener('compositionstart',()=>{composing=true;});
  edit.addEventListener('compositionend',()=>{composing=false;});
  const changedText=new Map();
  const recovered=el('section');edit.after(recovered);
  const identity=run=>run.node || run.element;
  const items = [];
  function drawRun(run, host = blocks, caption = blockTypes[run.type]) {
    const holder = el('div'),
      label = el('label', caption);
    const box = input(caption),
      preview = el('div');
    box.value = run.value;
    preview.style.cssText = 'white-space:pre-wrap;overflow-wrap:anywhere';
    const item = { run, box, preview, holder };
    items.push(item);
    box.onfocus = () => (selected = item);
    box.addEventListener('input', () => {
      editor.replace(run, box.value);
      changedText.set(identity(run),box.value);
      renderText(preview, run);
    });
    label.append(box);
    holder.append(label, preview);
    if (run.type === 'checkListItem') {
      const checked = input('已勾选', 'input');
      checked.type = 'checkbox';
      checked.checked = run.element.getAttribute('checked') === true;
      checked.onchange = () => run.element.setAttribute('checked', checked.checked);
      const status = el('label', '已勾选');
      status.append(checked);
      holder.append(status);
    }
    if (run.type === 'heading') {
      const level = choices(
        '标题级别',
        [1, 2, 3].map((v) => [v, v + ' 级标题'])
      );
      level.value = String(run.element.getAttribute('level') ?? 1);
      level.onchange = () => run.element.setAttribute('level', Number(level.value));
      holder.append(level);
    }
    renderText(preview, run);
    host.append(holder);
    return item;
  }
  function drawTable(table) {
    const scroll = el('div'), grid = el('table');
    scroll.className = 'document-table';
    grid.append(el('caption', '文稿表格'));
    table.rows.forEach((cells, rowIndex) => {
      const row = grid.insertRow();
      cells.forEach(({element, content}, columnIndex) => {
        const cell = el(element.nodeName === 'tableHeader' ? 'th' : 'td');
        cell.colSpan = Number(element.getAttribute('colspan')) || 1;
        cell.rowSpan = Number(element.getAttribute('rowspan')) || 1;
        row.append(cell);
        content.forEach((run, index) => {
          const coordinate = '第 ' + (rowIndex + 1) + ' 行第 ' + (columnIndex + 1) + ' 格';
          drawRun(run, cell, content.length > 1 ? coordinate + ' · ' + (index + 1) : coordinate);
        });
      });
    });
    scroll.append(grid);
    blocks.append(scroll);
  }
  function bookmark() {
    const focused=items.find(item=>item.holder.contains(document.activeElement));
    return {
      key:selected && identity(selected.run), element:selected?.run.element,
      anchors:selected && editor.selectionAnchor(selected.run,selected.box.selectionStart,selected.box.selectionEnd),
      direction:selected?.box.selectionDirection,
      focused:focused && identity(focused.run),
      control:focused && [...focused.holder.querySelectorAll('textarea,input,select')].indexOf(document.activeElement),
      scroll:panel.scrollTop
    };
  }
  function drawBlocks(saved) {
    selected=null;items.length=0;blocks.replaceChildren();
    for (const entry of editor.entries) {
      if (entry.type === 'table') drawTable(entry);
      else if (entry.type === 'divider') blocks.append(el('hr'));
      else drawRun(entry);
    }
    if (editor.skipped.length) blocks.append(el('p', '只读块：' + [...new Set(editor.skipped)].join('、')));
    if(!saved)return;
    selected=items.find(item=>identity(item.run)===saved.key) || items.find(item=>item.run.element===saved.element);
    const focused=items.find(item=>identity(item.run)===saved.focused) || (saved.focused===saved.key && selected);
    if(focused)focused.holder.querySelectorAll('textarea,input,select')[saved.control]?.focus({preventScroll:true});
    if(selected){
      const range=editor.selectionOffsets(selected.run.node,saved.anchors);
      if(range)selected.box.setSelectionRange(range[0],range[1],saved.direction);
    }
    panel.scrollTop=saved.scroll;
  }
  drawBlocks();
  function applySelection(action) {
    if (!selected) throw Error('请先选中文稿中的文字');
    const { run, box, preview } = selected;
    const { selectionStart: start, selectionEnd: end } = box;
    editor.replace(run, box.value);
    action(run, start, end);
    renderText(preview, run);
  }
  for (const [mark, label] of Object.entries(tools))
    act(toolbar, label, () => applySelection((run, start, end) => editor.format(run, start, end, mark)));
  const href = input('链接地址', 'input');
  toolbar.append(href);
  act(toolbar, '设置链接', () => {
    if (!href.value.trim()) throw Error('请输入链接地址');
    applySelection((run, start, end) => editor.format(run, start, end, 'link', href.value.trim()));
  });
  act(toolbar, '移除链接', () =>
    applySelection((run, start, end) => editor.format(run, start, end, 'link', ''))
  );
  const addition = input('追加新段落');
  const types = choices('新块类型', [
    ['paragraph', blockTypes.paragraph],
    ...[1, 2, 3].map((v) => ['heading' + v, v + ' 级标题']),
    ...Object.entries(blockTypes).filter(([k]) => k !== 'paragraph' && k !== 'heading'),
    ['table', '表格']
  ]);
  const location = choices('新块位置', [
    ['end', '文档末尾'],
    ['child', '选中块内'],
    ['before', '选中块之前'],
    ['after', '选中块之后']
  ]);
  const dimensions = el('div');
  const sizes = ['表格行数', '表格列数'].map(caption => {
    const label = el('label', caption), size = input(caption, 'input');
    size.type = 'number'; size.min = '1'; size.max = '20'; size.value = '2';
    label.append(size); dimensions.append(label);
    return size;
  });
  dimensions.hidden = true;
  types.onchange = () => {
    dimensions.hidden = types.value !== 'table';
    addition.hidden = types.value === 'table';
  };
  edit.append(types, location, addition, dimensions);
  function append() {
    const type = types.value.replace(/\d$/, '');
    const position=location.value, parent=position==='end' ? null : selected?.run;
    if(position!=='end' && !parent)throw Error('请先选择文稿中的块');
    const saved=bookmark();
    if(type==='table')editor.appendTable(sizes[0].valueAsNumber,sizes[1].valueAsNumber,parent,position);
    else {
      const run=editor.append(addition.value,type,{parent,position,level:Number(types.value.slice(-1)) || 1});
      if(run?.value)changedText.set(identity(run),run.value);
    }
    drawBlocks(saved);addition.value='';
  }
  act(edit, '插入块', append);
  const threadPanel = el('section');
  edit.append(threadPanel);
  let threadStamp;
  function drawThreads() {
    const threads = editor.comments.list(), stamp=JSON.stringify(threads);
    if(stamp===threadStamp)return;
    threadStamp=stamp;
    const cards=new Map([...threadPanel.querySelectorAll('details')].map(card=>[card.dataset.thread,card.open]));
    const drafts=new Map([...threadPanel.querySelectorAll('textarea')].map(box=>[box.dataset.thread,{
      text:box.value, focused:box===document.activeElement, start:box.selectionStart, end:box.selectionEnd
    }]));
    function restore(box,key) {
      box.dataset.thread=key;
      const draft=drafts.get(key);
      if(!draft)return;
      box.value=draft.text;
      if(draft.focused){box.focus({preventScroll:true});box.setSelectionRange(draft.start,draft.end);}
    }
    threadPanel.replaceChildren();
    if (!threads.length && !editor.comments.writable) return;
    threadPanel.append(el('h4', '评论'));
    for (const thread of threads) {
      const card = el('details');card.dataset.thread=thread.id;card.open=!!cards.get(thread.id);
      threadPanel.append(card);
      card.append(el('summary', (thread.resolved ? '已解决 · ' : '') + (thread.comments[0]?.text || '评论')));
      for (const c of thread.comments) card.append(el('p', (c.author || '作者未知') + ' · ' + c.text));
      if (editor.comments.writable) {
        const message = input('回复内容');
        card.append(message);restore(message,thread.id);
        act(card, '添加回复', () => {
          editor.comments.reply(thread.id, message.value);message.value='';
          drawThreads();
        });
        act(card, thread.resolved ? '重新打开讨论' : '标记已解决', () => {
          editor.comments.resolve(thread.id, !thread.resolved);
          drawThreads();
        });
      }
    }
    if (editor.comments.writable) {
      const comment = input('评论内容');
      threadPanel.append(comment);restore(comment,'');
      act(threadPanel, '评论所选文字', () =>
        applySelection((run, start, end) => {
          editor.comments.create(run, start, end, comment.value);comment.value='';
          drawThreads();
        })
      );
    }
  }
  drawThreads();
  function merge(state) {
    if(composing || edit.disabled)return false;
    const saved=bookmark();
    if(!editor.applyServer(state))return false;
    drawBlocks(saved);drawThreads();
    for(const [key,value] of changedText){
      const current=items.find(item=>identity(item.run)===key);
      if(current){changedText.set(key,current.box.value);continue;}
      changedText.delete(key);
      if(!value)continue;
      const card=el('section'), copy=input('本机保留的文字');
      copy.value=value;card.append(el('p','此块已在其他设备删除。你的编辑暂存在这里。'),copy);recovered.append(card);
      act(card,'追加为新段落',()=>{editor.append(copy.value);drawBlocks(bookmark());card.remove();});
      act(card,'舍弃此段本机文字',()=>card.remove());
    }
    return true;
  }
  function freeze() {
    if(composing)throw Error('请先完成当前输入');
    if(recovered.childElementCount)throw Error('请先处理远端已删除块的本机文字');
    if (!addition.hidden && addition.value) append();
    edit.disabled = true;
  }
  function confirm(state) {
    edit.disabled=false;
    merge(state);
    changedText.clear();
    return recovered.childElementCount>0;
  }
  return {freeze,merge,confirm,composing:()=>composing};
}
