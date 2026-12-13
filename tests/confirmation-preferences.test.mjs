import test from 'node:test';
import assert from 'node:assert/strict';
import { CONFIRMATIONS, setConfirmation, shouldConfirm } from '../src/lib/confirmation-preferences.js';

test('routine confirmation choices default to ask and do not leak across actions', () => {
  const values=new Map(),store={getItem:key=>values.get(key),setItem:(key,value)=>values.set(key,value),removeItem:key=>values.delete(key)};
  assert.ok(CONFIRMATIONS.every(([type])=>shouldConfirm(type,store)));
  assert.equal(setConfirmation('close-terminal',false,store),true);
  assert.equal(shouldConfirm('close-terminal',store),false);
  assert.equal(shouldConfirm('close-browser',store),true);
  assert.equal(shouldConfirm('delete-todo',store),true);
  assert.equal(setConfirmation('close-terminal',true,store),true);
  assert.equal(shouldConfirm('close-terminal',store),true);
});

test('unknown, sensitive, and unavailable preferences always keep their confirmation', () => {
  assert.equal(setConfirmation('grant-file-access',false,{}),false);
  assert.equal(shouldConfirm('grant-file-access',{getItem:()=> 'skip'}),true);
  assert.equal(shouldConfirm('delete-todo',{}),true);
});
