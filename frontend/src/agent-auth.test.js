import test from 'node:test';
import assert from 'node:assert/strict';
import {agentError,loginRequired} from './agent-auth.js';

test('Петя распознаёт код входа независимо от текста и не показывает код пользователю',()=>{
 for(const error of ['AGENT_LOGIN_REQUIRED: Sign in',new Error('AGENT_LOGIN_REQUIRED:Sign in')]){
  assert.equal(loginRequired(error),true);
  assert.equal(agentError(error),'Sign in');
 }
 assert.equal(loginRequired('Sign in'),false);
 assert.equal(loginRequired('От агента: AGENT_LOGIN_REQUIRED: Sign in'),false);
});

test('Петя распознаёт прежний ответ Wails до перевода',()=>{
 assert.equal(loginRequired(new Error('Требуется авторизация. Откройте настройки.')),true);
 assert.equal(loginRequired('Требуется авторизация'),true);
 assert.equal(loginRequired('Для действия требуется авторизация.'),false);
 assert.equal(loginRequired('Требуется авторизация во внешнем сервисе.'),false);
});
