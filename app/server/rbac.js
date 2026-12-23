'use strict';

/**
 * Source unique de vérité des permissions (côté serveur).
 * Toute la matrice RBAC est déclarée ici ; l'API et la SPA
 * (public/js/usePermissions.js) s'appuient sur la même liste de clés.
 */
const PERMISSIONS = {
  users: {
    manage: ['CHEF_SERVICE'],          // créer / activer / désactiver / changer le rôle
    list: ['CHEF_SERVICE']              // liste de l'équipe (aussi utilisée pour l'assignation)
  },
  mails: {
    create: ['CHEF_SERVICE', 'OPERATEUR_SAISIE'],
    viewAll: ['CHEF_SERVICE'],          // vue globale + filtres
    viewOwn: ['CHEF_SERVICE', 'OPERATEUR_SAISIE'],
    editOwnDraft: ['CHEF_SERVICE', 'OPERATEUR_SAISIE'],
    validate: ['CHEF_SERVICE'],         // valider / rejeter
    assign: ['CHEF_SERVICE'],           // dispatch vers un agent / service
    drive: ['CHEF_SERVICE']             // passer EN_COURS puis clôturer
  },
  stats: {
    view: ['CHEF_SERVICE']             // tableau de bord global / statistiques
  }
};

function rolesFor(permissionKey) {
  const [group, action] = permissionKey.split('.');
  const groupDef = PERMISSIONS[group];
  if (!groupDef) return null;
  return groupDef[action] || null;
}

/** can(user, 'users.manage') -> boolean */
function can(user, permissionKey) {
  if (!user || !user.is_active) return false;
  const roles = rolesFor(permissionKey);
  if (!roles) return false;
  return roles.includes(user.role);
}

/** Middleware API : refuse avec 403 si le rôle ne détient pas la permission. */
function requirePerm(permissionKey) {
  return (req, res, user, next) => {
    if (!can(user, permissionKey)) {
      res.writeHead(403, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify({ error: 'Accès refusé : permission « ' + permissionKey + ' » requise.' }));
      return;
    }
    next(user);
  };
}

module.exports = { PERMISSIONS, can, requirePerm };
