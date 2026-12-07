import { iap } from '@kit.IAPKit';
import { BusinessError } from '@kit.BasicServicesKit';
import { common } from '@kit.AbilityKit';

interface PurchaseCommand {
  action: string;
  product: string;
  cursor?: string;
  purchaseToken?: string;
  purchaseOrderId?: string;
}
interface CatalogProduct {
  id: string;
  name: string;
  price: string;
  sandbox: boolean;
}
interface ReceiptPage {
  receipts: string[];
  cursor: string;
}
interface StoreReceipt {
  type: number;
  jwsSubscriptionStatus?: string;
}

function receipts(values: string[]): string[] {
  const result: string[] = [];
  for (const value of values) {
    const record = JSON.parse(value) as StoreReceipt;
    if (record.type !== iap.ProductType.AUTORENEWABLE) continue;
    if (!record.jwsSubscriptionStatus || record.jwsSubscriptionStatus.length > 196608) {
      throw new Error('Invalid store receipt');
    }
    result.push(record.jwsSubscriptionStatus);
  }
  return result;
}

export async function purchaseCommand(context: common.UIAbilityContext, message: string): Promise<string> {
  if (message.length > 8192) throw new Error('Invalid store request');
  const cmd = JSON.parse(message) as PurchaseCommand;
  if (!/^[A-Za-z0-9_.-]{1,128}$/.test(cmd.product)) throw new Error('Invalid store product');
  const type = iap.ProductType.AUTORENEWABLE;
  switch (cmd.action) {
    case 'product': {
      await iap.queryEnvironmentStatus(context);
      const items = await iap.queryProducts(context, { productType: type, productIds: [cmd.product] });
      const item = items.find((r: iap.Product) => r.id === cmd.product && r.type === type);
      if (!item || !item.localPrice || !item.subscriptionInfo ||
          item.subscriptionInfo.periodUnit !== iap.PeriodUnit.MONTH || item.subscriptionInfo.periodCount !== 1) {
        throw new Error('Monthly subscription unavailable');
      }
      let sandbox: boolean = false;
      try { sandbox = await iap.isSandboxActivated(context); }
      catch (err) {
        // IAP returns these two codes for a production profile or a non-test HUAWEI ID.
        const code = (err as BusinessError).code;
        if (code !== 1001860057 && code !== 1001860058) throw new Error('Could not determine store environment');
      }
      const product: CatalogProduct = { id: item.id, name: item.name, price: item.localPrice, sandbox };
      return JSON.stringify(product);
    }
    case 'purchase': {
      const purchased = await iap.createPurchase(context,{ productType: type, productId: cmd.product });
      return JSON.stringify(receipts([purchased.purchaseData]));
    }
    case 'current':
    case 'unfinished': {
      const page = await iap.queryPurchases(context, {
        productType: type, queryType: cmd.action === 'current' ? iap.PurchaseQueryType.CURRENT_ENTITLEMENT : iap.PurchaseQueryType.UNFINISHED,
        continuationToken: cmd.cursor || undefined
      });
      const result: ReceiptPage = { receipts: receipts(page.purchaseDataList), cursor: page.continuationToken || '' };
      return JSON.stringify(result);
    }
    case 'finish':
      if (!cmd.purchaseToken || cmd.purchaseToken.length > 256 || !cmd.purchaseOrderId || cmd.purchaseOrderId.length > 256) {
        throw new Error('Invalid order');
      }
      await iap.finishPurchase(context,{productType: type,purchaseToken: cmd.purchaseToken,purchaseOrderId: cmd.purchaseOrderId});
      return 'null';
    case 'manage':
      await iap.showManagedSubscriptions(context,{windowScreenMode:iap.WindowScreenMode.FULLSCREEN});
      return 'null';
    default:
      throw new Error('Unknown store command');
  }
}
