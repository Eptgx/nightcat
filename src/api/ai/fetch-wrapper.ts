import { fetch as tauriFetch } from "@tauri-apps/plugin-http";

let _isTauri: boolean | null = null;

function checkTauri(): boolean {
  if (_isTauri !== null) return _isTauri;
  try {
    _isTauri = !!(window as any).__TAURI_INTERNALS__;
  } catch {
    _isTauri = false;
  }
  return _isTauri;
}

export const apiFetch = async (
  input: RequestInfo | URL,
  init?: RequestInit
): Promise<Response> => {
  if (checkTauri()) {
    return tauriFetch(input as string, init) as unknown as Promise<Response>;
  }
  return fetch(input, init);
};
