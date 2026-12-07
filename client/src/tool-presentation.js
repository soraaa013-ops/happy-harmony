const element = (tag,text) => {
  const view=document.createElement(tag);
  if (text != null) view.textContent=text;
  return view;
};
const titles={exec_command:'终端命令',background_terminal_interaction:'终端输入',file_diff:'文件变更',search:'搜索',exploration:'工作区检查',user_input:'提问记录',agent_spawn:'启动子 Agent'};

export function toolPresentation(block) {
  const p=block.presentation;
  if (!Object.hasOwn(titles,p.type)) return;
  const view=element('details');
  view.className='tool-presentation';
  const title=element('summary',[titles[p.type],block.name,block.status].filter(Boolean).join(' · '));
  view.append(title);
  if (p.type==='file_diff') {
    for (const file of p.files || []) {
      view.append(element('strong',file.path+'  +'+(file.added ?? '?')+' / −'+(file.deleted ?? '?')));
      for (const hunk of file.hunks || []) {
        const lines=element('pre');
        let old=hunk.oldStart,next=hunk.newStart;
        for (const line of hunk.lines || []) {
          const add=line.kind==='add', remove=line.kind==='delete';
          const number=(add?'':old++)+'\t'+(remove?'':next++);
          const row=element('span',number+'\t'+(add?'+':remove?'−':' ')+line.text+'\n');
          row.className=add?'diff-add':remove?'diff-delete':'diff-context'; lines.append(row);
        }
        view.append(lines);
      }
      if (file.omittedLines) view.append(element('small','其余 '+file.omittedLines+' 行未包含在结果中'));
    }
    if (p.omittedFiles) view.append(element('small','另有 '+p.omittedFiles+' 个文件'));
  } else if (p.type==='search') {
    view.append(element('p',p.query));
    for (const source of p.sources || []) {
      let url;
      try {url=new URL(source.url);} catch {continue;}
      if (url.protocol!=='https:' || url.username || url.password) continue;
      const link=element('a',source.title || url.hostname);
      link.href=url.href; link.target='_blank'; link.rel='noreferrer noopener';
      if (window.HarmonyRandom?.openExternal) link.onclick=event=>{event.preventDefault();window.HarmonyRandom.openExternal(url.href);};
      view.append(link,element('br'));
    }
  } else if (p.type==='exploration') {
    const list=element('ul');
    for (const op of p.operations || []) list.append(element('li',[op.kind,op.name,op.query,op.target,op.path,op.command].filter(Boolean).join(' · ')));
    view.append(list);
  } else if (p.type==='user_input') {
    for (const prompt of p.questions || []) {
      const values=p.answers?.[prompt.id];
      view.append(element('strong',prompt.question),element('p',Array.isArray(values)?values.join('、'):'尚无答复'));
    }
  } else if (p.type==='agent_spawn') view.append(element('p',p.model?.name || '子 Agent'));
  else view.append(element('pre',[p.command,p.input,p.output].filter(Boolean).join('\n')));
  if (block.review) view.append(element('p',[block.review.outcome,block.review.risk,block.review.reason].filter(Boolean).join(' · ')));
  return view;
}
