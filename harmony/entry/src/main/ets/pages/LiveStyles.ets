// Runs only inside the isolated live page. The three URLs carry no Agent credentials.
export function updateStyleScript(source: string, previous: string, replacement: string): string {
  return `(() => {
    const source = ${JSON.stringify(source)}, previous = ${JSON.stringify(previous)}, next = ${JSON.stringify(replacement)};
    if (location.origin !== new URL(source).origin) return false;
    const links = Array.from(document.querySelectorAll('link[rel~="stylesheet" i][href]')).filter(link => {
      const url = new URL(link.href);
      url.hash = '';
      return url.href === source || url.href === previous;
    });
    if (!links.length || links.some(link => link.integrity || link.disabled || link.relList.contains('alternate'))) return false;
    if (Array.from(document.querySelectorAll('style')).some(node => /@import\\b/i.test(node.textContent))) return false;
    for (const link of links) {
      function failed() {
        link.removeEventListener('load', loaded);
        if (link.isConnected && link.href === next) location.reload();
      }
      function loaded() { link.removeEventListener('error', failed); }
      link.addEventListener('load', loaded, {once:true});
      link.addEventListener('error', failed, {once:true});
      link.href = next;
    }
    return true;
  })()`;
}
