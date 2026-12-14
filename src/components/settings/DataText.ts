import { useTranslation } from 'react-i18next';

const en = {
  data: 'Manage data', foods: 'Foods', units: 'Units', labels: 'Shopping labels', actions: 'Recipe actions', categories: 'Categories', tools: 'Tools', tags: 'Tags', recipes: 'Recipes',
  search: 'Search', new: 'Create', edit: 'Edit', remove: 'Delete', save: 'Save', cancel: 'Cancel', back: 'Back', retry: 'Retry',
  loading: 'Loading…', loadError: 'Could not load the data.', error: 'Mealie did not confirm the operation. Check the current data before trying again.',
  partial: 'Confirmed items have been removed from your selection.', empty: 'No results', none: 'None', yes: 'Yes', no: 'No',
  selected: 'Selected', select: 'Select', selectFiltered: 'Select all results', selectHint: 'Tap the items to select.', clearSelection: 'Clear selection', prev: 'Previous', next: 'Next',
  more: 'Actions',
  deletePrompt: 'Delete the following items?', merge: 'Merge', mergeFrom: 'Item to remove', mergeInto: 'Item to keep',
  mergePrompt: 'References will be reassigned to the item you keep.', seed: 'Load starter data', seedLocale: 'Dataset language',
  seedHint: 'Mealie adds its starter set to this group. Existing entries can be duplicated.', bulkLabel: 'Assign a label', assign: 'Assign',
  name: 'Name', pluralName: 'Plural name', description: 'Description', label: 'Shopping label', id: 'ID', createdAt: 'Created on',
  abbreviation: 'Abbreviation', pluralAbbreviation: 'Plural abbreviation', useAbbreviation: 'Display abbreviation', fraction: 'Display fractions',
  standardQuantity: 'Standard quantity', standardUnit: 'Standard unit', aliases: 'Aliases (one per line)', onHand: 'On hand in this household',
  standardHint: 'For conversion, enter a positive quantity and its standard unit. Leave both empty to skip it.',
  color: 'Color (hex)', url: 'URL', actionType: 'Action type', link: 'Open link', post: 'HTTP POST', title: 'Title', viewRecipes: 'View recipes',
  fluid_ounce: 'Fluid ounce', cup: 'Cup', ounce: 'Ounce', pound: 'Pound', milliliter: 'Millilitre', liter: 'Litre', gram: 'Gram', kilogram: 'Kilogram',
  choose: 'Choose', unavailable: 'Permission required.', total: 'Results', noChoice: 'No selection',
};
const fr: typeof en = {
  data: 'Gérer les données', foods: 'Aliments', units: 'Unités', labels: 'Étiquettes de courses', actions: 'Actions de recette', categories: 'Catégories', tools: 'Ustensiles', tags: 'Mots-clés', recipes: 'Recettes',
  search: 'Rechercher', new: 'Créer', edit: 'Modifier', remove: 'Supprimer', save: 'Enregistrer', cancel: 'Annuler', back: 'Retour', retry: 'Réessayer',
  loading: 'Chargement…', loadError: 'Impossible de charger les données.', error: 'Mealie n’a pas confirmé l’opération. Vérifie les données avant de réessayer.',
  partial: 'Les éléments confirmés ont été retirés de ta sélection.', empty: 'Aucun résultat', none: 'Aucun', yes: 'Oui', no: 'Non',
  selected: 'Sélection', select: 'Sélectionner', selectFiltered: 'Tout sélectionner', selectHint: 'Touchez les éléments à sélectionner.', clearSelection: 'Effacer la sélection', prev: 'Précédent', next: 'Suivant',
  more: 'Actions',
  deletePrompt: 'Supprimer les éléments suivants ?', merge: 'Fusionner', mergeFrom: 'Élément à supprimer', mergeInto: 'Élément à conserver',
  mergePrompt: 'Les recettes et listes utiliseront l’élément conservé.', seed: 'Charger les données initiales', seedLocale: 'Langue des données',
  seedHint: 'Mealie ajoute son jeu de données à ce groupe. Des doublons sont possibles si des entrées existent déjà.', bulkLabel: 'Attribuer une étiquette', assign: 'Attribuer',
  name: 'Nom', pluralName: 'Nom au pluriel', description: 'Description', label: 'Étiquette de courses', id: 'Identifiant', createdAt: 'Date de création',
  abbreviation: 'Abréviation', pluralAbbreviation: 'Abréviation au pluriel', useAbbreviation: 'Afficher l’abréviation', fraction: 'Afficher les fractions',
  standardQuantity: 'Quantité standard', standardUnit: 'Unité standard', aliases: 'Alias (un par ligne)', onHand: 'Disponible dans ce foyer',
  standardHint: 'Pour la conversion, indique une quantité positive et son unité standard. Tu peux aussi laisser les deux champs vides.',
  color: 'Couleur (hexadécimale)', url: 'URL', actionType: 'Type d’action', link: 'Ouvrir le lien', post: 'Requête HTTP POST', title: 'Titre', viewRecipes: 'Voir les recettes',
  fluid_ounce: 'Once liquide', cup: 'Tasse', ounce: 'Once', pound: 'Livre', milliliter: 'Millilitre', liter: 'Litre', gram: 'Gramme', kilogram: 'Kilogramme',
  choose: 'Choisir', unavailable: 'Autorisation requise.', total: 'Résultats', noChoice: 'Aucune sélection',
};
export type DataStrings = typeof en;
export function useDataText() {
  const { i18n } = useTranslation();
  return i18n.language.startsWith('fr') ? fr : en;
}
