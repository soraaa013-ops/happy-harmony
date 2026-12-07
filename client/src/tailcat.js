let loading;
function ready() {
  if (typeof window.happyTailcatRequest === 'function') return Promise.resolve();
  if (!loading) {
    loading = new Promise((resolve, reject) => {
      const script = document.createElement('script');
      script.src = 'tailcat-runtime.js';
      script.onload = () => window.startHappyTailcat().then(resolve, reject);
      script.onerror = () => reject(Error('无法加载设备上的 Tailcat 运行组件'));
      document.head.append(script);
    }).catch(error => { loading = null; throw error; });
  }
  return loading;
}
export async function tailcatTransport({address,port,path,bearer,method = 'GET',headers = {},body,responseType}) {
  await ready();
  const binary = body instanceof Uint8Array;
  const fields = new Headers(headers);
  if (body != null && !fields.has('content-type')) fields.set('content-type',binary ? 'application/octet-stream' : 'application/json');
  const payload = binary ? body : new TextEncoder().encode(body == null ? '' : JSON.stringify(body));
  const res = await window.happyTailcatRequest({address,port,path,bearer,method,body:payload,headers:Object.fromEntries(fields)});
  if (res.status < 200 || res.status >= 300) {
    const err = Error('Agent 返回 HTTP ' + res.status); err.status = res.status;
    try { err.code = JSON.parse(new TextDecoder().decode(res.bytes)).code; } catch {}
    throw err;
  }
  if (responseType === 'bytes') return res.bytes;
  return res.bytes.length ? JSON.parse(new TextDecoder().decode(res.bytes)) : null;
}

export async function tailcatLiveResource(credentials,artifact,site,resource) {
  await ready();
  return window.happyTailcatRequest({address:credentials.address,port:credentials.port,
    path:'/v0/artifacts/'+encodeURIComponent(artifact)+'/proxy',bearer:credentials.deviceToken,
    method:'GET',headers:{},body:new Uint8Array(),preview:true,artifact,site,resource});
}
