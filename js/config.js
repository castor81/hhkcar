// HHKcar – konfiguráció
export const VERSION = '1.1.3';
export const VERSION_DATE = '2026-12-07';
export const API_BASE = 'https://xaklmjaexyhcbztklyqf.supabase.co/functions/v1/hhkcar-api';
export const TASK_TYPES = ['személyszállítás', 'teherszállítás', 'veszélyes anyag szállítás', 'FE anyagszállítás', 'egyéb'];
export const VEHICLES = [
  { id: 'személygépjármű', em: '🚗' }, { id: 'midibusz', em: '🚐' }, { id: 'transporter', em: '🚐' },
  { id: 'mikrobusz', em: '🚌' }, { id: 'busz', em: '🚍' }, { id: 'teherautó', em: '🚚' },
];
export const EQUIPMENT = ['Raklap', 'Konténer', 'Láda / doboz', 'Poggyász', 'Technikai eszköz', 'Egyéb'];
export const RANKS = ['honvéd', 'tizedes', 'őrmester', 'főtörzsőrmester', 'zászlós', 'törzszászlós', 'főzászlós', 'hadnagy', 'főhadnagy', 'százados', 'őrnagy', 'alezredes', 'ezredes', 'dandártábornok', 'vezérőrnagy', 'altábornagy', 'vezérezredes', 'közalkalmazott', 'kormánytisztviselő', 'mt.'];
export const STATUS = {
  submitted: 'Beküldött', confirm_pending: 'Megerősítésre vár', confirmed: 'Megerősített', delete_requested: 'Törlést kért', deleted: 'Törölt',
};
export const ROLE = { master: 'Master', dispatcher: 'Diszpécser', user: 'Felhasználó', requester: 'Igénylő' };
