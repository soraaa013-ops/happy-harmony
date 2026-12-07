export function isArchived(resource) {
  return resource?.archivedAt != null || resource?.archivingAt != null ||
    resource?.status === 'archived' || resource?.status === 'archiving';
}

export function archivedAgents(catalog) {
  const ids = new Set();
  function visit(agent, ownerArchived) {
    if (!agent?.id) return;
    const archived = ownerArchived || isArchived(agent);
    if (archived) ids.add(agent.id);
    for (const child of agent.subtasks || []) visit(child, archived);
  }
  for (const kind of ['tasks', 'bots', 'projects', 'workspaces']) {
    for (const owner of catalog[kind] || []) {
      const archived = isArchived(owner);
      if (archived && owner.agentId) ids.add(owner.agentId);
      visit(owner.agent, archived);
      for (const agent of owner.agents || []) visit(agent, archived);
    }
  }
  return ids;
}
