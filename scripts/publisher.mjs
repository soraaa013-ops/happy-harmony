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
  const region=(env.HAPPY_HARMONY_RELEASE_REGION || '').trim();
  if(region && !/^[A-Z]{2}$/.test(region)) throw Error('HAPPY_HARMONY_RELEASE_REGION must be a two-letter uppercase region code');
  const filing=(env.HAPPY_HARMONY_APP_FILING_NUMBER || '').trim();
  if (filing && !/^[\p{Script=Han}A-Za-z0-9-]{3,60}-[0-9]+A$/u.test(filing)) throw Error('Invalid HAPPY_HARMONY_APP_FILING_NUMBER: enter the issued app filing number ending in A');
  if(required){
    const missing=Object.keys(settings).filter(key=>!settings[key]);
    if(region==='CN' && !filing)missing.push('HAPPY_HARMONY_APP_FILING_NUMBER');
    if(missing.length)throw Error('Missing publisher settings: '+missing.join(', '));
  }
  if(filing)settings.HAPPY_HARMONY_APP_FILING_NUMBER=filing;
  return settings;
}

// Probe only operator-supplied public pages. Mailbox delivery and policy contents need a human check.
export async function checkPublicPages(env,request=fetch) {
  const settings=publisherSettings(env,true);
  const results=[];
  for(const key of ['HAPPY_HARMONY_PRIVACY_URL','HAPPY_HARMONY_SUPPORT_URL']){
    let url=settings[key];
    if(url.startsWith('mailto:')){results.push(key+' is an email address. Verify receipt privately.');continue;}
    const signal=AbortSignal.timeout(15000);
    for(let redirects=0;;redirects++){
      const response=await request(url,{redirect:'manual',credentials:'omit',signal,headers:{Accept:'text/html,application/xhtml+xml,application/pdf,*/*;q=0.1'}});
      await response.body?.cancel();
      if([301,302,303,307,308].includes(response.status)){
        const location=response.headers.get('location');
        if(!location || redirects===5)throw Error(key+' has a missing or excessive redirect');
        url=endpoint(new URL(location,url).href,key,false);
        continue;
      }
      if(response.status!==200)throw Error(key+' returned HTTP '+response.status);
      results.push(key+' returned HTTP 200 at '+new URL(url).origin+'. Confirm the displayed page on the phone.');
      break;
    }
  }
  return results;
}

if (process.argv[1] && import.meta.url===pathToFileURL(process.argv[1]).href) {
  try {
    if(process.argv.length!==3 || !['--check','--probe'].includes(process.argv[2]))throw Error('Usage: node scripts/publisher.mjs --check|--probe');
    if(process.argv[2]==='--probe'){
      for(const result of await checkPublicPages(process.env))console.log(result);
    }else{
      publisherSettings(process.env,true);
      console.log('Publisher fields are present and their formats are valid.');
    }
  } catch (error) {
    console.error(error.message);
    process.exitCode=1;
  }
}
