import { pushService } from '@kit.PushKit';
import { rcp } from '@kit.RemoteCommunicationKit';
import { notificationManager } from '@kit.NotificationKit';
import { common } from '@kit.AbilityKit';
import { url } from '@kit.ArkTS';

interface PushCommand { op: string; origin: string; id: string; key: string; nonce?: string; }
interface PushPayload { id: string; token?: string; key?: string; }

export async function pushCommand(data: string, context: common.UIAbilityContext): Promise<string> {
  const cmd = JSON.parse(data) as PushCommand;
  const base = new url.URL(cmd.origin);
  if (base.protocol !== 'https:' || base.origin !== cmd.origin || base.username || base.password ||
      cmd.origin.length > 250 || !/^[A-Za-z0-9_-]{16}$/.test(cmd.id) || !/^[A-Za-z0-9_-]{43}$/.test(cmd.key) ||
      !['bind','refresh','delete'].includes(cmd.op)) throw new Error('推送服务器地址或绑定凭据无效');
  const body: PushPayload = {id:cmd.id};
  if (cmd.op === 'bind') {
    if (!cmd.nonce || !/^[A-Za-z0-9_-]{43}$/.test(cmd.nonce)) throw new Error('绑定码无效');
    if (!await notificationManager.isNotificationEnabled()) await notificationManager.requestEnableNotification(context);
    if (!await notificationManager.isNotificationEnabled()) throw new Error('未获得系统通知许可');
    body.key = cmd.key;
  }
  if (cmd.op !== 'delete') {
    body.token = await pushService.getToken();
    if (!body.token || body.token.length > 8192) throw new Error('未取得 Push Kit 设备令牌');
  }
  const request = new rcp.Request(cmd.origin + '/happy-harmony/push/v1/' + cmd.op);
  request.method = 'POST';
  request.headers = {'Content-Type':'application/json','Authorization':'Bearer ' + (cmd.op === 'bind' ? cmd.nonce : cmd.key)};
  request.content = JSON.stringify(body);
  request.configuration = {transfer:{autoRedirect:false,timeout:{connectMs:10000,transferMs:20000}}};
  const session = rcp.createSession();
  try {
    const result = await session.fetch(request);
    return JSON.stringify({status:result.statusCode});
  } finally { session.close(); }
}
