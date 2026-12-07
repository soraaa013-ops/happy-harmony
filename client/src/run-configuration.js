// A service record contains the settings either side of one run transition.
export function configurationChanges(block, modes = []) {
  const {before, after} = block;
  const valid = value => value && ['providerId','modelId','effort','permissionMode'].every(key => typeof value[key] === 'string');
  if (!valid(before) || !valid(after)) return [];
  const lines = [];
  const model = side => modes.find(m => m.modelId === side.modelId && m.providerId === side.providerId)
    || modes.find(m => m.modelId === side.modelId);
  const tier = side => model(side)?.tiers?.find(t => t.id === (side.serviceTier ?? null))?.label || side.serviceTier || '默认';
  const permission = side => side.permissionMode === 'full_access' ? '完全访问' : '自动';
  const line = (title, a, b) => lines.push(title + ' ' + a + ' → ' + b);
  const modelChanged = before.modelId !== after.modelId;
  if (modelChanged) line('模型', model(before)?.modelName || before.modelId, model(after)?.modelName || after.modelId);
  const knownFamilies = !!before.providerType && !!after.providerType;
  if (knownFamilies && before.providerType === after.providerType && before.account?.id && after.account?.id && before.account.id !== after.account.id) {
    if (before.account.label && after.account.label) line('账户', before.account.label, after.account.label);
    else lines.push('账户已更改');
  } else if (before.providerId !== after.providerId && !(modelChanged && knownFamilies && before.providerType !== after.providerType)) {
    const name = side => modes.find(m => m.providerId === side.providerId)?.providerName || side.providerId;
    line('服务商', name(before), name(after));
  }
  if (before.effort !== after.effort) line('推理强度', before.effort, after.effort);
  if (permission(before) !== permission(after)) line('权限', permission(before), permission(after));
  if ((before.serviceTier ?? null) !== (after.serviceTier ?? null)) line('速度', tier(before), tier(after));
  return lines;
}
