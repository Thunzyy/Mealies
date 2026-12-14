const en = {
  webhook: 'Webhook', notification: 'Notification', webhooks: 'Webhooks', notifications: 'Notifications',
  addWebhook: 'Create a webhook', addNotifier: 'Create a notification', editWebhook: 'Edit webhook', editNotifier: 'Edit notification',
  webhookHint: 'Send the meal plan to a URL at a scheduled time.',
  notifierHint: 'Choose which household events to send to an Apprise destination.',
  name: 'Name', url: 'Webhook URL', apprise: 'Apprise URL', secretHint: 'Leave blank to keep the saved destination.',
  clock: 'Local time (HH:MM)', invalidTime: 'Enter a time from 00:00 to 23:59.',
  enabled: 'Enabled', disabled: 'Disabled', test: 'Test saved configuration', tested: 'Mealie accepted the test request.',
  edit: 'Edit', save: 'Save', create: 'Create', remove: 'Delete', cancel: 'Cancel',
  noNotifications: 'No notifications configured.',
  events: 'Events to send', recipes: 'Recipes', users: 'Users', planning: 'Meal planner', shopping: 'Shopping lists',
  cookbooks: 'Cookbooks', tags: 'Tags', categories: 'Categories', labels: 'Labels', created: 'Created', updated: 'Updated',
  deleted: 'Deleted', signup: 'New group member', reveal: 'Show address', hide: 'Hide address',
  help: 'Apprise address formats', helpNote: 'Choose the format for your service and replace the placeholders with your own values.',
  removeMessage: 'Delete this configuration from the household?', access: 'Advanced settings are required.',
  loadFailed: 'Could not load these settings.', failed: 'Mealie did not confirm this action. Check the current settings before trying again.',
  createdNotifier: 'Notification created. Choose which events to send.', saved: 'Settings saved.',
};
const fr: typeof en = {
  webhook: 'Webhook', notification: 'Notification', webhooks: 'Webhooks', notifications: 'Notifications',
  addWebhook: 'Créer un webhook', addNotifier: 'Créer une notification', editWebhook: 'Modifier le webhook', editNotifier: 'Modifier la notification',
  webhookHint: 'Envoyez le menu du jour à une adresse à l’heure choisie.',
  notifierHint: 'Choisissez les événements du foyer à envoyer à une destination Apprise.',
  name: 'Nom', url: 'URL du webhook', apprise: 'URL Apprise', secretHint: 'Laissez ce champ vide pour conserver la destination enregistrée.',
  clock: 'Heure locale (HH:MM)', invalidTime: 'Saisissez une heure entre 00:00 et 23:59.',
  enabled: 'Activé', disabled: 'Désactivé', test: 'Tester la configuration enregistrée', tested: 'Mealie a accepté la demande de test.',
  edit: 'Modifier', save: 'Enregistrer', create: 'Créer', remove: 'Supprimer', cancel: 'Annuler',
  noNotifications: 'Aucune notification configurée.',
  events: 'Événements à envoyer', recipes: 'Recettes', users: 'Utilisateurs', planning: 'Planning', shopping: 'Listes de courses',
  cookbooks: 'Livres de recettes', tags: 'Mots-clés', categories: 'Catégories', labels: 'Étiquettes', created: 'Création', updated: 'Modification',
  deleted: 'Suppression', signup: 'Nouveau membre du groupe', reveal: 'Afficher l’adresse', hide: 'Masquer l’adresse',
  help: 'Formats d’adresse Apprise', helpNote: 'Choisissez le format de votre service et remplacez les paramètres par vos valeurs.',
  removeMessage: 'Supprimer cette configuration du foyer ?', access: 'Ces réglages nécessitent le mode avancé.',
  loadFailed: 'Ces réglages sont indisponibles.', failed: 'Mealie n’a pas confirmé cette action. Vérifiez les réglages avant de réessayer.',
  createdNotifier: 'Notification créée. Choisissez les événements à envoyer.', saved: 'Réglages enregistrés.',
};
export const deliveryCopy = (language: string) => language.startsWith('fr') ? fr : en;

// Address templates from the service guides linked by the Mealie notifier page.
export const appriseExamples = [
  ['Gotify', 'gotifys://{host}/{token}'],
  ['Discord', 'discord://{webhookID}/{webhookToken}/'],
  ['Home Assistant', 'hassios://{host}/{accessToken}'],
  ['Matrix', 'matrixs://{user}:{password}@{host}/!{roomID}'],
  ['Pushover', 'pover://{userKey}@{token}'],
];
