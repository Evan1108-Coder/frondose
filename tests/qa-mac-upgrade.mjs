// Run against two already copied .app bundles, never the caller's own app.
// This starts the real packaged renderer and local server under a fresh profile.
import assert from 'node:assert/strict';
import { spawn, execFile } from 'node:child_process';
import { once } from 'node:events';
import { mkdtemp, writeFile, rm } from 'node:fs/promises';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { setTimeout as wait } from 'node:timers/promises';
import { promisify } from 'node:util';

const [oldApp, newApp] = process.argv.slice(2).map(resolvePath=>resolve(resolvePath));
assert.ok(process.platform==='darwin' && oldApp?.endsWith('.app') && newApp?.endsWith('.app'));
assert.notEqual(oldApp,newApp);
const temp=await mkdtemp(join(tmpdir(),'frondose-mac-qa-'));
const reserve=createServer();
reserve.listen(0,'127.0.0.1'); await once(reserve,'listening');
const origin='http://127.0.0.1:'+reserve.address().port;
await new Promise(resolveClose=>reserve.close(resolveClose));
const exec=promisify(execFile);
const environment={
  PATH:'/usr/bin:/bin', TMPDIR:temp, ELECTRON_RUN_AS_NODE:'',
  FRONDOSE_DESKTOP_NO_ACCOUNT_READS:'1', FRONDOSE_DESKTOP_USER_DATA:join(temp,'profile'),
  FRONDOSE_DATA_DIR:join(temp,'store'), FRONDOSE_DESKTOP_URL:origin,
};
let active;
async function open(bundle) {
  const binary=join(bundle,'Contents/MacOS/Frondose');
  const {stdout:arch}=await exec('/usr/bin/file',['-b',binary]);
  assert.match(arch,process.arch==='arm64'?/arm64/:/x86_64/);
  const {stdout:rawVersion}=await exec('/usr/libexec/PlistBuddy',['-c','Print :CFBundleShortVersionString',join(bundle,'Contents/Info.plist')]);
  const child=spawn(binary,[],{env:environment,stdio:['ignore','pipe','pipe']});
  const state={child,logs:'',error:null,exited:false};
  active=state;
  child.on('error',error=>{state.error=error;});
  child.on('exit',()=>{state.exited=true;});
  for(const stream of [child.stdout,child.stderr]) stream.on('data',chunk=>{state.logs=(state.logs+chunk).slice(-6000);});
  const deadline=Date.now()+30000;
  while(!state.error&&!state.exited&&Date.now()<deadline){
    if(state.logs.includes('Frondose desktop ready: '+origin)){
      const health=await (await fetch(origin+'/api/health',{signal:AbortSignal.timeout(3000)})).json();
      assert.equal(health.product.edition,'local');
      return {health,version:rawVersion.trim()};
    }
    await wait(150);
  }
  throw Error('Packaged first-launch window never became ready. '+(state.error?.message||state.logs));
}
async function close() {
  if(!active)return;
  const {child,exited}=active; active=null;
  if(exited||!child.pid)return;
  const closed=once(child,'exit');
  child.kill('SIGTERM');
  const stopped=await Promise.race([closed.then(()=>true),wait(3500,null,{ref:false}).then(()=>false)]);
  if(!stopped){child.kill('SIGKILL');await closed;}
}
async function json(path,input) {
  const result=await fetch(origin+'/api/'+path,{...(input&&{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(input)}),signal:AbortSignal.timeout(5000)});
  assert.ok(result.ok,`API ${path}: ${result.status}`);
  return result.json();
}
try {
  const first=await open(oldApp);
  assert.deepEqual((await json('workspaces')).workspaces,[]);
  const {workspace}=await json('workspaces',{name:'Isolated DMG upgrade check'});
  const {task}=await json('tasks',{workspace_id:workspace.id,title:'Keep this Route across the upgrade'});
  await close();
  const next=await open(newApp);
  assert.notEqual(first.version,next.version);
  assert.equal(next.health.appCliDesktopReads,1);
  assert.ok((await json('tasks?workspace_id='+workspace.id)).tasks.some(row=>row.id===task.id&&row.title===task.title));
  const bundle=await fetch(origin+'/api/cli-package',{signal:AbortSignal.timeout(5000)});
  assert.equal(bundle.status,200);
  const tar=join(temp,'frondose-cli.tgz'), prefix=join(temp,'npm-prefix');
  await writeFile(tar,Buffer.from(await bundle.arrayBuffer()));
  await exec('npm',['install','--global','--prefix',prefix,'--offline','--ignore-scripts','--no-audit','--no-fund',tar],{timeout:30000,env:{...process.env,NPM_CONFIG_CACHE:join(temp,'npm-cache'),NPM_CONFIG_USERCONFIG:join(temp,'npmrc')}});
  const cli=async (...args)=>JSON.parse((await exec(join(prefix,'bin','frondose'),[...args,'--workspace',workspace.id,'--port',new URL(origin).port,'--json'],{timeout:10000})).stdout);
  assert.ok((await cli('route','list')).items.some(row=>row.id===task.id));
  const note=(await cli('memory','create','--title','A real packaged app can save through the CLI','--apply')).item;
  assert.ok((await json('memory-notes?workspace_id='+workspace.id)).memory_notes.some(row=>row.id===note.id));
  console.log(`MAC_DMG_QA_OK ${process.arch}: ${first.version} → ${next.version}; first window, workspace retained, downloaded and installed CLI, canonical sync.`);
} finally {
  await close();
  await rm(temp,{recursive:true,force:true,maxRetries:4,retryDelay:200});
}
