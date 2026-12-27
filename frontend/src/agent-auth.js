import {tError} from './i18n.js';

const loginPrefix='AGENT_LOGIN_REQUIRED:';
const message=error=>String(error?.message??error);

// В новой версии признак входа выставляет Go до перевода текста.
// Узкое исключение оставляем для старого ответа Wails без кода.
export function loginRequired(error){
 const value=message(error);
 return value.startsWith(loginPrefix)||/^Требуется авторизация(?:\.|$)/.test(value);
}

export function agentError(error){
 const value=message(error);
 return tError(value.startsWith(loginPrefix)?value.slice(loginPrefix.length).trimStart():error);
}
