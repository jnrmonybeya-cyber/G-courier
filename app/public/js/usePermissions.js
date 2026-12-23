/**
 * Miroir côté client de la matrice RBAC du serveur (server/rbac.js).
 * Le client ne fait qu'avec le masquage d'interface ; la décision de
 * sécurité reste au serveur sur chaque endpoint.
 */
const CLIENT_PERMISSIONS = {
  users: { manage: ['CHEF_SERVICE'], list: ['CHEF_SERVICE'] },
  mails: {
    create: ['CHEF_SERVICE', 'OPERATEUR_SAISIE'],
    viewAll: ['CHEF_SERVICE'],
    viewOwn: ['CHEF_SERVICE', 'OPERATEUR_SAISIE'],
    editOwnDraft: ['CHEF_SERVICE', 'OPERATEUR_SAISIE'],
    validate: ['CHEF_SERVICE'],
    assign: ['CHEF_SERVICE'],
    drive: ['CHEF_SERVICE']
  },
  stats: { view: ['CHEF_SERVICE'] }
};

export function canWithRole(role, permissionKey) {
  const [group, action] = permissionKey.split('.');
  const roles = (CLIENT_PERMISSIONS[group] || {})[action];
  return Array.isArray(roles) && roles.includes(role);
}

/**
 * usePermissions(user) : « hook » de permissions consommé par la sidebar,
 * les gardes de routes et les vues. Un opérateur de saisie obtient
 * automatiquement can('users.manage') === false, donc aucun onglet chef.
 */
export function usePermissions(user) {
  const role = user ? user.role : null;
  const can = (permissionKey) => canWithRole(role, permissionKey);
  return {
    user,
    role,
    roleLabel: role === 'CHEF_SERVICE' ? 'Chef de Service Courrier'
             : role === 'OPERATEUR_SAISIE' ? 'Opérateur de Saisie' : '—',
    isChef: role === 'CHEF_SERVICE',
    can
  };
}
