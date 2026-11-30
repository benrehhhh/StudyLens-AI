/**
 * Local auth preferences that mirror the web client's remember-me behavior.
 * AsyncStorage has no localStorage/sessionStorage split, so this only controls
 * whether the email is prefilled on the next launch; the session itself is
 * always persisted for a logged-in user.
 */
import { getItem, setItem, removeItem } from './storage';

const REMEMBER_KEY = 'studylens_remember_me';
const REMEMBERED_EMAIL_KEY = 'studylens_remembered_email';

export const getRememberPreference = async (): Promise<boolean> => {
  const stored = await getItem(REMEMBER_KEY);
  if (stored === '1') return true;
  if (stored === '0') return false;
  return false;
};

export const setRememberPreference = async (remember: boolean): Promise<void> => {
  await setItem(REMEMBER_KEY, remember ? '1' : '0');
};

export const readRememberedEmail = async (): Promise<string> => {
  return (await getItem(REMEMBERED_EMAIL_KEY)) || '';
};

export const writeRememberedEmail = async (email: string | null): Promise<void> => {
  if (email) {
    await setItem(REMEMBERED_EMAIL_KEY, email);
  } else {
    await removeItem(REMEMBERED_EMAIL_KEY);
  }
};
