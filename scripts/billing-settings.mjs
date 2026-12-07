// Both the binary and its public privacy statement must name the same payment service.
import {pathToFileURL} from 'node:url';

export function billingSettings(env, appGallery = false) {
  const billingKey=env.HAPPY_HARMONY_REVENUECAT_WEB_KEY || '';
  const billingLink=env.HAPPY_HARMONY_REVENUECAT_PURCHASE_LINK || '';
  const iapProduct=env.HAPPY_HARMONY_IAP_PRODUCT_ID || '';
  const iapOrigin=env.HAPPY_HARMONY_IAP_VERIFIER_ORIGIN || '';
  if(appGallery && (billingKey || billingLink))
    throw Error('AppGallery builds support free access or native Huawei IAP. Remove web payment settings before building.');
  if(iapProduct || iapOrigin) {
    if(!/^[A-Za-z0-9_.-]{1,128}$/.test(iapProduct) || !iapOrigin || billingKey || billingLink)
      throw Error('IAP requires a monthly product and verifier, independently of Web Billing');
    const verifier=new URL(iapOrigin);
    if(verifier.protocol!=='https:' || verifier.origin!==iapOrigin)
      throw Error('IAP verification requires an HTTPS origin without credentials, path or query');
  }
  if(billingKey && !/^rcb_[A-Za-z0-9]+$/.test(billingKey))
    throw Error('Expected a public RevenueCat Web SDK key');
  if(billingLink && (!billingKey || !/^https:\/\/pay\.rev\.cat\/[A-Za-z0-9_-]+$/.test(billingLink)))
    throw Error('Expected a public RevenueCat purchase link and Web SDK key');
  return {billingKey,billingLink,iapProduct,iapOrigin};
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    billingSettings(process.env, true);
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
