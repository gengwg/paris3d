// interface text is keyed by its English form; place cards carry both languages (see places.js)
const CODE = 'fr', NAME = 'Français', KEY = 'paris-lang';
const LOC = {
  'Paris in 3D': 'Paris en 3D', 'Central Paris, from the Eiffel Tower to the Bastille, rebuilt from real map data. How do you want to see it?': 'Le cœur de Paris, de la tour Eiffel à la Bastille, reconstitué à partir de données cartographiques réelles. Comment voulez-vous le découvrir ?',
  'Ride': 'Vélo', 'Cycle through the streets': 'Parcourez les rues à vélo', 'Fly': 'Vol', 'See the city from the air': 'Survolez les toits de la ville', 'Metro': 'Métro', 'Over the Seine on line 6': 'Traversez la Seine sur la ligne 6', 'Tour': 'Visite', 'Sit back and be shown around': 'Laissez-vous guider',
  'Day': 'Jour', 'Dusk': 'Crépuscule', 'Night': 'Nuit', 'Clear': 'Beau temps', 'Rain': 'Pluie', 'Snow': 'Neige', 'Fireworks': 'Feu d’artifice', 'Sound': 'Son', 'Places': 'Lieux', 'About': 'À propos', 'City centre': 'Centre', 'Whole map': 'Toute la carte',
  'Left': 'Gauche', 'Right': 'Droite', 'Brake': 'Freiner', 'Pedal': 'Pédaler', 'Go': 'Avancer', 'Back': 'Reculer', 'Up': 'Monter', 'Down': 'Descendre', 'steer': 'tourner', 'faster': 'plus vite', 'bell': 'sonnette', 'forward': 'avancer', 'up, down': 'monter, descendre', 'look around': 'regarder autour de soi', 'next place': 'lieu suivant', 'Drag': 'Glisser', 'Space': 'Espace', 'pedal': 'pédaler', 'brake': 'freiner',
  'Map data ©': 'Données cartographiques ©', 'OpenStreetMap contributors': 'les contributeurs d’OpenStreetMap', 'km/h': 'km/h', 'Where to? You can click the map too': 'Où aller ? Vous pouvez aussi cliquer sur la carte', 'About and sources': 'À propos et sources', 'Sources': 'Sources', 'Note: ': 'Remarque : ', 'Close': 'Fermer', 'Open the map': 'Ouvrir la carte', 'Controls': 'Commandes', '3D scene of Paris': 'Vue de Paris en 3D',
  'Loading the map': 'Chargement de la carte', 'Laying out the ground': 'Modelage du terrain', 'Paving streets, painting zebra crossings': 'Pavage des rues, tracé des passages piétons', 'Laying tram tracks': 'Pose des voies du métro', 'Plastering the walls': 'Ravalement des façades', 'Building the houses': 'Construction des immeubles', 'Building the landmarks': 'Construction des monuments', 'Planting trees, lighting lamps, starting the trams': 'Plantation des arbres, allumage des réverbères, départ des métros', 'Almost there': 'Presque terminé', 'Ready': 'Prêt',
  'Something went wrong while loading. Refresh the page to try again.': 'Une erreur est survenue pendant le chargement. Actualisez la page pour réessayer.', 'This browser cannot show 3D (WebGL is unavailable). Try another browser or turn on hardware acceleration.': 'Ce navigateur ne peut pas afficher la 3D (WebGL est indisponible). Essayez-en un autre ou activez l’accélération matérielle.',
};
const EN = { 'Laying tram tracks': 'Laying the metro', 'Planting trees, lighting lamps, starting the trams': 'Planting trees, lighting lamps, starting the metro' };
let saved = null; try { saved = localStorage.getItem(KEY); } catch { }
export const i18n = { lang: saved === 'en' || saved === CODE ? saved : (navigator.languages || [navigator.language || 'en']).some(l => l.toLowerCase().startsWith(CODE)) ? CODE : 'en' };
const local = () => i18n.lang === CODE;
export const t = s => (local() ? LOC : EN)[s] ?? s;
export const mapName = s => t(s);
export const placeText = p => local() ? { n: p.loc[0], t: p.loc[1], approx: p.approx && p.loc[2] } : p;
export const loadingKB = n => local() ? `Chargement de la carte, ${n} Ko reçus` : `Loading the map, ${n} KB received`;
export function applyStatic() {
  document.documentElement.lang = i18n.lang; document.title = t('Paris in 3D');
  for (const e of document.querySelectorAll('[data-t]')) e.textContent = t(e.dataset.t);
  for (const e of document.querySelectorAll('[data-a]')) e.setAttribute('aria-label', t(e.dataset.a));
  for (const e of document.querySelectorAll('[data-only]')) e.hidden = e.dataset.only !== i18n.lang;
  for (const e of document.querySelectorAll('.lang')) { e.textContent = local() ? 'English' : NAME; e.lang = local() ? 'en' : CODE; }
}
export function toggleLang() { i18n.lang = local() ? 'en' : CODE; try { localStorage.setItem(KEY, i18n.lang); } catch { } applyStatic(); }
