import { loadLanguage } from './i18n';

// La langue est chargée avant le reste de l'app : les textes traduits au chargement des modules sont justes
void loadLanguage().finally(() => import('./boot'));
