// Choices kept in the browser's storage, which is optional: without it they
// last for the visit
let found;
try { found = globalThis.localStorage; } catch { /* Blocked. */ }
export const storage = found;
export const readSetting = key => { try { return storage?.getItem(key) ?? null; } catch { return null; } };
export const saveSetting = (key, value) => { try { storage?.setItem(key, value); } catch { /* Kept for this visit. */ } };
// A switch that is on until it is turned off
export const readSwitch = key => readSetting(key) !== 'off';
export const saveSwitch = (key, on) => saveSetting(key, on ? 'on' : 'off');
