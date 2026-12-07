import {workspaceFiles} from './workspace-files.js';
const builtIn=['compact','clear','goal','mcp','skills'];
export function mountSuggestions(draft, host, current) {
  let timer, generation=0;
  function reset(){generation++;clearTimeout(timer);host.replaceChildren();host.hidden=true;}
  function suggest(){
    reset();
    const start=draft.selectionStart, before=draft.value.slice(0,start);
    const match=/(?:^|\s)([@/])([^\s]*)$/.exec(before), {client,session}=current();
    if(!match || !session?.active || !client || match[1]==='@' && !match[2])return;
    const version=generation;
    timer=setTimeout(async()=>{
      try {
        const prefix=match[1], query=match[2].toLowerCase();
        const items=prefix==='/' ? [...new Set([...builtIn,...session.metadata?.slashCommands || [],...session.metadata?.skills || []])].filter(x=>typeof x==='string' && x.toLowerCase().includes(query)) :
          (await workspaceFiles(client,session.id).search(query,false)).map(f=>f.path);
        if(generation!==version || session.id!==current().session?.id || before!==draft.value.slice(0,draft.selectionStart))return;
        for(const value of items.slice(0,8)){
          const pick=document.createElement('button');pick.type='button';pick.textContent=prefix+value;
          pick.onclick=()=>{draft.setRangeText(prefix+value+' ',start-match[2].length-1,start,'end');draft.focus();draft.dispatchEvent(new Event('input'));reset();};host.append(pick);
        }
        host.hidden=!host.childElementCount;
      } catch {reset();}
    },prefixDelay(match[1]));
  }
  function prefixDelay(prefix){return prefix==='/'?0:300;}
  draft.addEventListener('input',suggest);
  draft.addEventListener('keydown',e=>{if(e.key==='Escape')reset();});
  return {reset};
}
