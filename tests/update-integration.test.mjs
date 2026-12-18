import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtemp, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import artifacts from '../desktop/update-artifact.cjs';
import service from '../desktop/update-service.cjs';
import mac from '../desktop/mac-update-release.cjs';
import { EventEmitter } from 'node:events';
import { handoff } from '../desktop/mac-update-handoff.cjs';

for (const mode of ['ready', 'error', 'late', 'blocked', 'timeout', 'unavailable']) {
  test('Mac native handoff: ' + mode, async () => {
    let quits = 0;
    const native = Object.assign(new EventEmitter(), {
      quitAndInstall() { quits++; },
      checkForUpdates() {
        if (mode === 'error') this.emit('error', Error('Rejected'));
        else if (mode === 'unavailable') this.emit('update-not-available');
        else if (mode !== 'timeout') this.emit('update-downloaded');
      },
    });
    const result = handoff(native, async () => {
      if (mode === 'late') native.emit('error', Error('Late rejection'));
      if (mode === 'blocked') throw Error('New draft');
    }, 50);
    if (mode === 'ready') await result;
    else await assert.rejects(result, /reopen/);
    native.emit('update-downloaded');
    await Promise.resolve();
    assert.equal(quits, mode === 'ready' ? 1 : 0);
    assert.deepEqual(native.eventNames(), []);
  });
}

const digest = createHash('sha512').update('valid').digest('base64');
const release = {version:'1.1.0', files:[{url:'Frondose-1.1.0-mac.zip', size:5, sha512:digest}]};

test('Mac release feed never appends a second architecture or crosses platforms', () => {
  const config = {feedUrl:'https://updates.frondose.com/stable/mac-x64/', macTeamId:'ABC1234567'};
  assert.equal(mac.macFeedUrl(config,'x64'),config.feedUrl);
  assert.throws(()=>mac.macFeedUrl(config,'arm64'));
  for(const extra of [{packages:{}},{sha2:'weak'},{stagingPercentage:3}])
    assert.throws(()=>artifacts.artifactFor({...release,...extra},'darwin','x64'));
});
test('only pinned architecture and package formats are accepted',()=>{
  const win = {...release,files:[{...release.files[0],url:'Frondose-Setup-1.1.0.exe'}]};
  assert.equal(artifacts.artifactFor(win,'win32','x64'),win.files[0]);
  for(const args of [[win,'win32','arm64'],[release,'win32','x64'],[release,'linux','x64'],[win,'darwin','x64'],[{...win,packages:{}},'win32','x64']])
    assert.throws(()=>artifacts.artifactFor(...args));
});
test('reject same-size corruption on a retry even after a valid cache hit',async()=>{
  const dir=await mkdtemp(join(tmpdir(),'verified-update-'));
  const file=join(dir,'pending');
  try{
    await writeFile(file,'valid');
    await artifacts.verifyCached(file,release.files[0]);
    await writeFile(file,'wrong');
    await assert.rejects(artifacts.verifyCached(file,release.files[0]),/verification/);
    await writeFile(file,'shortened');
    await assert.rejects(artifacts.verifyCached(file,release.files[0]),/size/);
  }finally{await rm(dir,{recursive:true,force:true});}
});
for(const scenario of ['wake','late','close','block','failure','changed','success']) test('scheduled download: '+scenario,async()=>{
  let now=Date.now(), saved, attempts=0, installs=0, leases=0, checks=0;
  const app=service.createDesktopUpdateService({configured:true,version:'1.0.0',now:()=>now,save:async v=>{saved=v;},
    prepare:async()=>{leases++;return {release:async()=>{leases--;},recheck:async()=>{
      if(scenario==='block')throw Error('New draft');
      if(scenario==='close')app.close();
    }};},
    adapter:{check:async()=>++checks===2 && scenario==='changed'?{...release,files:[{...release.files[0],size:10}]}:release,
      download:async progress=>{
        attempts++;
        assert.equal(leases,0);
        progress(45);
        assert.equal(app.snapshot().progress,45);
        if(scenario==='wake')await app.tick({resumed:true});
        if(scenario==='late')now+=3600000;
        if(scenario==='failure')throw Error('Offline');
      },install:async()=>{installs++;}}
  });
  await app.check();
  await app.choose('tonight',release.version);
  now=app.snapshot().scheduledAt;
  await app.tick();
  assert.equal(saved.choice,'later');
  assert.equal(attempts,scenario==='changed'?0:1);
  assert.equal(installs,scenario==='success'?1:0);
  app.close();
  assert.equal(leases,0);
});
