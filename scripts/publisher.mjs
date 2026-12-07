import { pathToFileURL } from 'node:url';
import { isIP } from 'node:net';

function publicHost(host) {
  // Local/test addresses cannot be used by a customer installing from the store.
  const name=host.toLowerCase().replace(/\.$/,'');
  const version=isIP(name.replace(/^\[|\]$/g,''));
  if(version===4) {
    const [a,b,c]=name.split('.').map(Number);
    return !(a===0 || a===10 || a===127 || a>=224 || (a===169 && b===254) ||
      (a===172 && b>=16 && b<=31) || (a===192 && b===168) || (a===100 && b>=64 && b<=127) ||
      (a===192 && b===0 && (c===0 || c===2)) || (a===198 && (b===18 || b===19 || (b===51 && c===100))) ||
      (a===203 && b===0 && c===113));
  }
  if(version===6) return /^\[?[23][0-9a-f]{3}:/.test(name) && !name.includes('2001:db8:');
  if (!name.includes('.') || !name.split('.').every(label=>/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(label))) return false;
  return !/(^|\.)(localhost|example|invalid|test|local|internal|lan|home\.arpa|example\.(com|net|org))$/.test(name);
}

function endpoint(value, field, allowEmail) {
  if (!value) return '';
  if (allowEmail && value.startsWith('mailto:')) {
    const match=/^mailto:([A-Z0-9.!#$&'*+/=_^-]+)@([A-Z0-9.-]+)$/i.exec(value);
    if (match && !/^\.|\.$|\.\./.test(match[1]) && publicHost(match[2])) return value;
  } else {
    try {
      const url=new URL(value);
      if (url.protocol==='https:' && !url.username && !url.password && publicHost(url.hostname)) return url.href;
    } catch {}
  }
  throw Error(field+' must identify a public HTTPS page'+(allowEmail?' or a single mailto address':''));
}

export function publisherSettings(env,required=false) {
  const name=(env.HAPPY_HARMONY_PUBLISHER_NAME || '').trim();
  if (name.length>160 || /[\u0000-\u001f\u007f]/.test(name)) throw Error('Invalid HAPPY_HARMONY_PUBLISHER_NAME');
  const settings={
    HAPPY_HARMONY_PUBLISHER_NAME:name,
    HAPPY_HARMONY_PRIVACY_URL:endpoint(env.HAPPY_HARMONY_PRIVACY_URL,'HAPPY_HARMONY_PRIVACY_URL',false),
    HAPPY_HARMONY_SUPPORT_URL:endpoint(env.HAPPY_HARMONY_SUPPORT_URL,'HAPPY_HARMONY_SUPPORT_URL',true)
  };
  if (required) {
    const missing=Object.keys(settings).filter(key=>!settings[key]);
    if(missing.length) throw Error('Missing publisher settings: '+missing.join(', '));
  }
  return settings;
}

if (process.argv[1] && import.meta.url===pathToFileURL(process.argv[1]).href) {
  try {
    if (process.argv.length!==3 || process.argv[2]!=='--check') throw Error('Usage: node scripts/publisher.mjs --check');
    publisherSettings(process.env,true);
    console.log('Publisher fields are present and their formats are valid.');
  } catch (error) {
    console.error(error.message);
    process.exitCode=1;
  }
}
