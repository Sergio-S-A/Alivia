import { geography, geographicGraph } from './geography.mjs';
import { communityScenarios, assessRisk } from './assessments.mjs';
// Operaciones ficticias; referencias geográficas verificadas e independientes.
export const products = [
  { id: 'kit-alimentario', name: 'Kit alimentario', unit: 'kit', category: 'Alimentación', expires: true },
  { id: 'agua', name: 'Agua potable', unit: 'bidón de 20 L', category: 'Agua y saneamiento', expires: true },
  { id: 'carpa', name: 'Carpa familiar', unit: 'unidad', category: 'Refugio', expires: false },
  { id: 'frazada', name: 'Frazada', unit: 'unidad', category: 'Abrigo', expires: false },
  { id: 'higiene', name: 'Kit de higiene', unit: 'kit', category: 'Higiene', expires: true },
  { id: 'linterna', name: 'Linterna con pilas', unit: 'unidad', category: 'Iluminación', expires: false },
  { id: 'repelente', name: 'Repelente contra mosquitos', unit: 'frasco', category: 'Salud y dengue', expires: true },
  { id: 'plastico', name: 'Plástico o calamina para techo', unit: 'pliego', category: 'Refugio', expires: false },
  { id: 'botiquin', name: 'Botiquín básico', unit: 'kit', category: 'Salud y dengue', expires: true }
];
export const communes = [
  { id: 'catacaos', name: 'Comuna de Catacaos', zone: 'Catacaos', population: 320 },
  { id: 'la-arena', name: 'Comuna de La Arena', zone: 'La Arena', population: 180 },
  { id: 'cura-mori', name: 'Comuna de Cura Mori', zone: 'Cura Mori', population: 240 },
  { id: 'la-union', name: 'Comuna de La Unión', zone: 'La Unión', population: 280 },
  { id: 'bernal', name: 'Comuna de Bernal', zone: 'Bernal', population: 120 },
  { id: 'monte-castillo', name: 'Comuna de Monte Castillo', zone: 'Monte Castillo', population: 96 },
  { id: 'piura', name: 'Comuna de Piura', zone: 'Piura', population: 200 }
].map(c => ({ ...c, risk: assessRisk(communityScenarios[c.id]).level, priority: 'Baja', position: geography.places[c.id].position, geography: geography.places[c.id] }));
export const ngos = [
  { id: 'ong-amanecer', name: 'Amanecer Solidario', short: 'Amanecer', warehouseId: 'acopio-amanecer' },
  { id: 'ong-puente', name: 'Puente Humanitario', short: 'Puente', warehouseId: 'acopio-puente' },
  { id: 'ong-manos', name: 'Manos del Norte', short: 'Manos', warehouseId: 'acopio-manos' }
];
export const warehouses = [
  { id: 'acopio-amanecer', ngoId: 'ong-amanecer', name: 'Acopio Los Tallanes' },
  { id: 'acopio-puente', ngoId: 'ong-puente', name: 'Acopio Castilla' },
  { id: 'acopio-manos', ngoId: 'ong-manos', name: 'Acopio San Martín' }
].map(w => ({ ...w, name: geography.places[w.id].reference, position: geography.places[w.id].position, geography: geography.places[w.id], simulated: true }));
export const brigade = { id: 'brigada-norte', name: 'Brigada Norte' };
export const roadGraph = geographicGraph();
export const demoPassword = 'Demo2026!';
export const accountDefinitions = [
  ...communes.map((c, i) => ({ id: `jefe-${c.id}`, role: 'COM', entityId: c.id, name: ['María Torres', 'Luis Castillo', 'Rosa Viera', 'Carmen Ríos', 'Pedro Flores', 'Ana Ruiz', 'Julio Vargas'][i], email: `${c.id}@demo.local`, active: true })),
  ...ngos.map((n, i) => ({ id: `jefe-${n.id}`, role: 'ONG', entityId: n.id, name: ['Lucía Mendoza', 'Diego Ramos', 'Elena Silva'][i], email: `${n.short.toLowerCase()}@demo.local`, active: true })),
  { id: 'jefe-brigada', role: 'BRI', entityId: brigade.id, name: 'Carlos Vega', email: 'brigada@demo.local', active: true },
  { id: 'jefe-defensa', role: 'DC', entityId: null, name: 'Patricia León', email: 'defensa@demo.local', active: true }
];
