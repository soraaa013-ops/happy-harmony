// Give screen readers a destination after the visible screen changes.
export function focusHeading(heading) {
  if (!heading?.getClientRects().length) return;
  heading.tabIndex=-1;
  heading.focus({preventScroll:true});
}

export function restoreLostFocus(control) {
  if (document.activeElement===document.body && control?.isConnected && control.getClientRects().length && !control.disabled) {
    control.focus({preventScroll:true});
  }
}

// Keep keyboard traversal in the active native dialog, including its live content.
export function dialogKeyboard(event) {
  if(event.defaultPrevented || event.isComposing || event.keyCode===229) return;
  const dialog=document.activeElement?.closest('dialog[open]');
  if(!dialog) return;
  // A search field consumes Escape to clear its value before the native dialog can close.
  if(event.key==='Escape' && document.activeElement.matches('input[type="search"]')) {
    event.preventDefault();
    dialog.close();
    return;
  }
  if (event.key!=='Tab' || event.ctrlKey || event.metaKey || event.altKey) return;
  const controls=[...dialog.querySelectorAll('button,input,select,textarea,a[href],summary,[tabindex]')]
    .filter(el=>el.tabIndex>=0 && !el.matches(':disabled') && !el.closest('[inert]') && el.getClientRects().length && getComputedStyle(el).visibility==='visible');
  const first=controls[0], last=controls.at(-1);
  if (first && (event.shiftKey ? document.activeElement===first : document.activeElement===last)) {
    event.preventDefault();
    (event.shiftKey ? last : first).focus();
  }
}

export function replyStatus() {
  const status=document.createElement('div');
  status.className='sr-only';
  status.setAttribute('role','status');
  status.setAttribute('aria-live','polite');
  status.setAttribute('aria-atomic','true');
  return status;
}

export function announceReplies(status,texts) {
  if (!texts.length || document.hidden || !status.getClientRects().length || document.querySelector('dialog[open]')) return;
  const preview=texts.join(' · ').replace(/\s+/g,' ').trim();
  if (preview) status.replaceChildren(document.createTextNode(preview.length>180 ? preview.slice(0,179)+'…' : preview));
}

export function classicReply(row) {
  const rec=row.record?.role==='session' ? row.record.content : row.record;
  if (!['agent','assistant'].includes(rec?.role ?? rec?.data?.role)) return '';
  if (rec.ev?.t==='text') return rec.ev.text;
  if (rec.ev) return '';
  const data=rec.content?.data;
  if (Array.isArray(data?.message?.content)) return data.message.content.filter(block=>block.type==='text').map(block=>block.text).join(' ');
  if (typeof data?.message==='string') return data.message;
  return rec.content?.text || data?.text || '';
}
