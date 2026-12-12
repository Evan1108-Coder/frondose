import test from 'node:test';
import assert from 'node:assert/strict';
import {EventEmitter} from 'node:events';
import {readFile} from 'node:fs/promises';
import {normalizeCodexQuota,quotaWindowLabel} from '../src/lib/provider-quota.js';
import {codexQuotaLaunchPlan,CODEX_QUOTA_ARGS,createCodexQuotaService} from '../server/codex-quota.mjs';
const windows={rateLimits:{limitId:'codex',primary:{usedPercent:58,windowDurationMins:300,resetsAt:2000000000},secondary:{usedPercent:41,windowDurationMins:10080,resetsAt:2000200000}}};
test('cold macOS desktop shares the Terminal fallback for the bundled Codex CLI',async()=>{
 const bundled='/Applications/ChatGPT.app/Contents/Resources/codex-cli/CodexCLI.app/Contents/MacOS/codex';
 const visited=[],env={HOME:'/fixture',PATH:'/usr/bin:/bin'};
 const plan=await codexQuotaLaunchPlan({platform:'darwin',env,discover:async()=>env,resolveExecutable:async name=>{visited.push(name);return name===bundled?{path:bundled}:null;},pair:async(_path,env)=>env});
 assert.equal(plan.command,bundled);assert.equal(visited[0],'codex');assert.deepEqual(plan.args,[...CODEX_QUOTA_ARGS]);
});
test('quota windows preserve true sizes, clamp numeric percentages and never coerce missing data to zero',()=>{assert.equal(quotaWindowLabel(299),'5h');assert.equal(quotaWindowLabel(10081),'7d');assert.equal(quotaWindowLabel(15),'15m');const result=normalizeCodexQuota(windows,1000);assert.deepEqual(result.windows.map(w=>[w.label,w.usedPercent,w.resetsAt]),[['5h',58,2000000000000],['7d',41,2000200000000]]);assert.equal(normalizeCodexQuota({rateLimits:{primary:{usedPercent:null,windowDurationMins:300}}}).status,'unavailable');assert.equal(normalizeCodexQuota({rateLimits:{primary:{usedPercent:0,windowDurationMins:15}}},1000).windows[0].usedPercent,0);assert.equal(normalizeCodexQuota({rateLimits:{primary:{usedPercent:Infinity,windowDurationMins:15}}}).windows.length,0);assert.equal(normalizeCodexQuota({rateLimits:{primary:{usedPercent:-5,windowDurationMins:15}}}).windows[0].usedPercent,0);assert.equal(normalizeCodexQuota({rateLimits:{primary:{usedPercent:105,windowDurationMins:15}}}).windows[0].usedPercent,100);});
test('multi-bucket Codex data wins and another provider bucket cannot become Codex usage',()=>{const multi={...windows,rateLimitsByLimitId:{codex:{primary:{usedPercent:12,windowDurationMins:10080},secondary:{usedPercent:34,windowDurationMins:300}},other:{primary:{usedPercent:99,windowDurationMins:300}}}};assert.deepEqual(normalizeCodexQuota(multi).windows.map(w=>w.usedPercent),[34,12]);assert.equal(normalizeCodexQuota({rateLimits:{limitId:'other',primary:{usedPercent:99,windowDurationMins:300}},rateLimitsByLimitId:{other:{}}}).status,'unavailable');});
test('quota data contains only allowlisted metrics and expired windows are disclosed',()=>{const value=normalizeCodexQuota({rateLimits:{...windows.rateLimits,token:'secret',account:{email:'private'},credits:{balance:'private'}}},2000300000000);assert.ok(value.windows.every(w=>w.expired));assert.doesNotMatch(JSON.stringify(value),/secret|private|email|balance|token/);});
test('quota launch preserves the native account paths but not API or unrelated operator secrets',async()=>{let seen;const plan=await codexQuotaLaunchPlan({platform:'linux',env:{PATH:'/usr/bin',HOME:'/owner',CODEX_HOME:'/owner/same-codex',OPENAI_API_KEY:'secret',ANTHROPIC_API_KEY:'secret',NODE_OPTIONS:'--require evil'},cwd:'/private/probe',discover:async({env})=>({...env,PATH:'/cli:/usr/bin'}),resolveExecutable:async(name,options)=>(seen=options,{path:'/cli/codex'}),pair:async(_path,env)=>env});assert.equal(seen.env.HOME,'/owner');assert.equal(plan.command,'/cli/codex');assert.equal(plan.options.cwd,'/private/probe');assert.equal(plan.options.env.CODEX_HOME,'/owner/same-codex');assert.equal(plan.options.env.HOME,'/owner');assert.equal(plan.options.env.OPENAI_API_KEY,undefined);assert.equal(plan.options.env.NODE_OPTIONS,undefined);assert.deepEqual(plan.args,[...CODEX_QUOTA_ARGS]);assert.equal(plan.options.shell,false);assert.ok(plan.args.includes('features.plugins=false'));assert.ok(plan.args.includes('mcp_servers={}'));assert.equal(await codexQuotaLaunchPlan({platform:'linux',env:{},discover:async()=>({}),resolveExecutable:async()=>null}),null);});
test('fixed Windows quota args can use the conservative installed batch shim plan',async()=>{const plan=await codexQuotaLaunchPlan({platform:'win32',env:{PATH:'C:\\cli',USERPROFILE:'C:\\Users\\Owner',SystemRoot:'C:\\Windows'},cwd:'C:\\Temp\\probe',discover:async({env})=>env,resolveExecutable:async()=>({path:'C:\\cli\\codex.cmd'}),pair:async(_path,env)=>env});assert.match(plan.command,/cmd.exe$/);assert.equal(plan.options.windowsVerbatimArguments,true);assert.equal(plan.options.shell,false);assert.ok(plan.args.at(-1).includes('app-server'));});
class Child extends EventEmitter{constructor(reply){super();this.stdout=new EventEmitter();this.stderr=new EventEmitter();this.stdin=new EventEmitter();this.stdin.destroyed=false;this.stdin.writableLength=0;this.sent=[];this.kills=[];this.stdin.write=line=>{const message=JSON.parse(line);this.sent.push(message);queueMicrotask(()=>reply(message,this));return true;};}respond(message,result){this.stdout.emit('data',Buffer.from(JSON.stringify({id:message.id,result})+'\n'));}kill(signal){this.kills.push(signal);queueMicrotask(()=>this.emit('close',0,signal));return true;}}
const plan={command:'/fixture/codex',args:[...CODEX_QUOTA_ARGS],options:{shell:false,env:{HOME:'/fixture'},cwd:'/fixture/probe'}};
function fixture({account={type:'chatgpt',email:'private'},quota=windows,reply,timeoutMs=30000}={}){let clock=1000,spawns=0,removed=0,child;const service=createCodexQuotaService({platform:'linux',env:{HOME:'/fixture'},now:()=>clock,makeDirectory:async()=>'/fixture/probe',removeDirectory:async()=>{removed++;},launchPlan:async()=>plan,timeoutMs,spawnImpl:()=>{spawns++;return child=new Child(reply||((message,child)=>{if(message.method==='initialize')child.respond(message,{});if(message.method==='account/read')child.respond(message,{account});if(message.method==='account/rateLimits/read')child.respond(message,quota);}));}});return{service,get child(){return child;},get spawns(){return spawns;},get removed(){return removed;},advance:n=>{clock+=n;}};}
test('usage read sends only read-only protocol calls, denies server capabilities and stops only its own child',async()=>{const f=fixture(),result=await f.service.read();assert.equal(result.status,'ready');assert.deepEqual(f.child.sent.map(m=>m.method),['initialize','initialized','account/read','account/rateLimits/read']);assert.equal(f.child.sent[2].params.refreshToken,false);assert.ok(f.child.kills.length);assert.equal(f.removed,1);assert.doesNotMatch(JSON.stringify(result),/private|email|thread/);await f.service.close();});
test('concurrent usage reads are single-flight; cached/rapid refresh reads do not spawn more helpers',async()=>{const f=fixture(),a=f.service.read(),b=f.service.read({refresh:true});assert.equal(a,b);await a;await f.service.read();await f.service.read({refresh:true});assert.equal(f.spawns,1);f.advance(6001);await f.service.read({refresh:true});assert.equal(f.spawns,2);f.advance(60001);await f.service.read();assert.equal(f.spawns,3);await f.service.close();});
test('signed-out and API-key accounts give specific unknown states without reading rate limits or logging in',async()=>{for(const[account,code]of[[null,'sign_in_required'],[{type:'apiKey'},'api_key_account']]){const f=fixture({account}),state=await f.service.read();assert.equal(state.code,code);assert.equal(state.windows.length,0);assert.ok(!f.child.sent.some(m=>/login|rateLimits|turn|thread/.test(m.method)));await f.service.close();}});
test('protocol failures are sanitized and do not leak a provider diagnostic or credential',async()=>{const f=fixture({reply:(m,c)=>{if(m.id)c.stdout.emit('data',Buffer.from(JSON.stringify({id:m.id,error:{message:'secret bearer token abc private@example.invalid'}})+'\n'));}}),result=await f.service.read();assert.equal(result.code,'read_failed');assert.doesNotMatch(JSON.stringify(result),/bearer|abc|private@/);assert.equal(f.removed,1);await f.service.close();});
test('timeouts and close abort clean up the quota helper without touching a terminal session',async()=>{const f=fixture({reply:()=>{},timeoutMs:20});const state=await f.service.read();assert.equal(state.code,'timeout');assert.ok(f.child.kills.length);const g=fixture({reply:()=>{}}),read=g.service.read();while(!g.child)await new Promise(resolve=>setImmediate(resolve));await g.service.close();assert.equal((await read).status,'unavailable');assert.ok(g.child.kills.length);assert.equal((await g.service.read()).code,'closed');await f.service.close();});
test('native usage bridge is trusted, workspace-authorized, fixed-purpose and disabled in smoke checks',async()=>{const main=await readFile(new URL('../desktop/main.cjs',import.meta.url),'utf8'),preload=await readFile(new URL('../desktop/preload.cjs',import.meta.url),'utf8');assert.match(main,/provider-usage[^\n]+trusted\(event\)/);assert.match(main,/Provider account reads are disabled for this launch/);assert.match(main,/Unlock this workspace before reading/);assert.match(preload,/providerUsage: Object.freeze/);assert.doesNotMatch(preload,/account\/login|consumeCodexResetCredit|account\/logout/);});

test('a cached quota window is marked expired when its reset passes without inventing zero usage',async()=>{const f=fixture({quota:{rateLimits:{primary:{usedPercent:42,windowDurationMins:300,resetsAt:2}}}});assert.equal((await f.service.read()).windows[0].expired,false);f.advance(1500);const value=await f.service.read();assert.equal(value.windows[0].expired,true);assert.equal(value.windows[0].usedPercent,42);assert.equal(f.spawns,1);await f.service.close();});

test('native nullable window duration does not hide verified percentages or assign fake reset times',()=>{
 const result=normalizeCodexQuota({rateLimits:{primary:{usedPercent:45,windowDurationMins:null,resetsAt:null},secondary:{usedPercent:60,windowDurationMins:null,resetsAt:2000000099}}});
 assert.equal(result.status,'ready');
 assert.deepEqual(result.windows.map(({minutes,label,usedPercent,resetsAt})=>[minutes,label,usedPercent,resetsAt]),
  [[null,'Primary',45,null],[null,'Secondary',60,2000000099000]]);
 assert.equal(normalizeCodexQuota({rateLimits:{primary:null}}).code,'not_reported');
});

test('a temporary quota failure retains only a recent snapshot of the verified same native account',async()=>{
 let type='chatgpt',userId='user-secret',workspaceName='workspace-secret',problem=false;
 const f=fixture({reply:(m,c)=>{
  if(m.method==='initialize')c.respond(m,{});
  if(m.method==='account/read')c.respond(m,{account:{type,planType:'plus',workspaceName},userId});
  if(m.method==='account/rateLimits/read'){
   if(problem)c.stdout.emit('data',Buffer.from(JSON.stringify({id:m.id,error:{message:'private transient provider error'}})+'\n'));
   else c.respond(m,windows);
  }
 }});
 const initial=await f.service.read();
 f.advance(6001);problem=true;
 const stale=await f.service.read({refresh:true});
 assert.equal(stale.status,'stale');
 assert.deepEqual(stale.windows,initial.windows);
 assert.equal(stale.updatedAt,initial.updatedAt);
 assert.equal(stale.lastAttemptAt,7001);
 assert.doesNotMatch(JSON.stringify(stale),/secret|private transient/);
 f.advance(6001);problem=false;
 assert.equal((await f.service.read({refresh:true})).status,'ready');
 f.advance(6001);problem=true;workspaceName='another';
 assert.equal((await f.service.read({refresh:true})).status,'unavailable');
 f.advance(6001);problem=false;
 await f.service.read({refresh:true});
 f.advance(6001);problem=true;userId='another';
 assert.equal((await f.service.read({refresh:true})).windows.length,0);
 f.advance(6001);problem=false;
 await f.service.read({refresh:true});
 f.advance(600000);problem=true;
 assert.equal((await f.service.read()).status,'unavailable');
 f.advance(6001);type='amazonBedrock';
 assert.equal((await f.service.read({refresh:true})).code,'unsupported_account');
 assert.ok(!f.child.sent.some(m=>m.method==='account/rateLimits/read'));
 await f.service.close();
});
