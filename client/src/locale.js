import labels from './locales.json' with {type:'json'};

const languages = ['en','zh-Hant','ca','es','it','ja','pl','pt','ru'];
const names = ['English','繁體中文','Català','Español','Italiano','日本語','Polski','Português','Русский'];
const key = 'hh.interface.language';
let stored;
try { stored=localStorage.getItem(key); } catch {}
const requested=stored==='auto'?navigator.language:stored || 'zh-Hans';
const language=/^zh(-Hant|-TW|-HK|-MO)/i.test(requested)?'zh-Hant':requested.split('-')[0];
const index=languages.indexOf(language);
if (typeof document !== 'undefined') document.documentElement.lang=index<0?'zh-Hans':language;
export function t(text, values) {
  const format=index<0 || !Object.hasOwn(labels,text) ? text : labels[text][index] || text;
  return values ? format.replace(/\{(\w+)\}/g,(token,key)=>Object.hasOwn(values,key) ? String(values[key]) : token) : format;
}

// Only call on app-owned static markup before user or server data is inserted.
export function localizeTemplate(root) {
  if (index<0) return;
  const attributes=['aria-label','title','placeholder','alt'];
  const selector=attributes.map(name=>'['+name+']').join(',');
  const elements=[...root.querySelectorAll(selector)];
  if (root.matches?.(selector)) elements.unshift(root);
  for (const element of elements) {
    for (const name of attributes) {
      const value=element.getAttribute(name);
      if (value && Object.hasOwn(labels,value)) element.setAttribute(name,t(value));
    }
  }
  const walker=document.createTreeWalker(root,NodeFilter.SHOW_TEXT);
  let current;
  while ((current=walker.nextNode())) {
    const value=current.data.trim();
    if (value && Object.hasOwn(labels,value)) current.data=current.data.replace(value,t(value));
  }
}
export function mountLanguage(host) {
  const label=document.createElement('label'), select=document.createElement('select');
  label.textContent=t('应用语言')+(language==='en'?'':' / Language');
  const options=[['zh-Hans','简体中文'],['auto',t('语言跟随系统')],...languages.map((code,i)=>[code,names[i]])];
  for (const [code,name] of options) select.add(new Option(name,code));
  select.value=stored || 'zh-Hans';
  select.onchange=()=>{
    if (!window.confirm(t('重新打开应用以切换语言？'))) { select.value=stored || 'zh-Hans'; return; }
    try { localStorage.setItem(key,select.value); } catch { select.value=stored || 'zh-Hans';return; }
    location.reload();
  };
  label.append(select);host.append(label);
}
