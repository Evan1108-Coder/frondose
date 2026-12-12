import {useCallback,useEffect,useRef,useState} from 'react';
import {Button,Dialog} from '../ui.jsx';
import {RotateCw} from './icons.jsx';
import {ServiceLogo} from './ServiceLogo.jsx';
import './codex-usage.css';
import {quotaDisplayPercent} from '../lib/provider-quota.js';
import {startForegroundRefresh} from '../lib/foreground-refresh.js';

const desktopRequired={status:'unavailable',code:'desktop_required',message:'Read plan allowance in the Frondose desktop app.',windows:[]};
const connectionFailed={status:'unavailable',code:'bridge_error',message:'Frondose could not read Codex usage from the desktop host. Refresh to try again.',windows:[]};
const shortStatus={
 desktop_required:'Desktop required',sign_in_required:'Sign in to Codex',api_key_account:'API-key account',
 not_installed:'CLI not found',unsupported_account:'Plan not supported',not_reported:'No quota reported',
 timeout:'Check timed out',cleanup_failed:'Restart to retry',read_failed:'Could not check',bridge_error:'Could not check',
};
export function useCodexQuota(workspaceId){
 const bridge=globalThis.frondoseDesktop?.providerUsage,refreshRef=useRef(null);
 const [snapshot,setSnapshot]=useState(null),[busyWorkspace,setBusyWorkspace]=useState(null);
 const refresh=useCallback(()=>refreshRef.current?.(),[]);
 useEffect(()=>{
  if(!bridge||!workspaceId)return;
  let manual=false;
  const poll=startForegroundRefresh({delayMs:60000,read:async signal=>{
   const refreshNow=manual;manual=false;
   if(refreshNow)setBusyWorkspace(workspaceId);
   try{
    const value=await bridge.read({workspaceId,refresh:refreshNow});
    if(!signal.aborted)setSnapshot({workspaceId,value});
   }catch{
    if(!signal.aborted)setSnapshot({workspaceId,value:connectionFailed});
   }finally{
    if(refreshNow)setBusyWorkspace(current=>current===workspaceId?null:current);
   }
  }});
  refreshRef.current=()=>{manual=true;return poll.refresh({afterCurrent:true});};
  return()=>{refreshRef.current=null;poll.stop();};
 },[bridge,workspaceId]);
 return {state:!bridge?desktopRequired:snapshot?.workspaceId===workspaceId?snapshot.value:null,busy:busyWorkspace===workspaceId,refresh};
}
export function QuotaWindows({windows,detail=false,display='remaining'}){const label=display==='used'?'used':'left';return windows.map(window=><span className={'codex-quota-window '+(window.expired?'expired':'')} key={window.id} title={window.resetsAt?'Resets '+new Date(window.resetsAt).toLocaleString():'Reset time unavailable'}>{window.expired?<small>Reset pending · {window.label}</small>:<><span className="codex-quota-track" role="meter" aria-label={'Codex '+window.label+' allowance '+(display==='used'?'used':'remaining')} aria-valuemin={0} aria-valuemax={100} aria-valuenow={quotaDisplayPercent(window.usedPercent,display)} aria-valuetext={quotaDisplayPercent(window.usedPercent,display)+'% '+label}><i style={{width:quotaDisplayPercent(window.usedPercent,display)+'%'}}/></span><small>{quotaDisplayPercent(window.usedPercent,display)}% {label} <span>{window.label}</span></small></>}{detail?<time>{window.resetsAt?'Resets '+new Date(window.resetsAt).toLocaleString():'Reset time unavailable'}</time>:null}</span>);}
export function CodexUsageIndicator({workspaceId,display='remaining'}){
 const{state,busy,refresh}=useCodexQuota(workspaceId),[open,setOpen]=useState(false),windows=state?.windows||[];
 const stale=state?.status==='stale',hasQuota=windows.length>0&&(state?.status==='ready'||stale);
 const title=stale?'Last verified Codex allowance. '+state.message:hasQuota?'Codex account allowance '+(display==='used'?'used':'remaining')+'; shared with other Codex clients':state?.message||'Reading Codex allowance…';
 return <>
  <button className="workstation-provider-usage codex-usage-trigger" aria-label="Codex plan allowance" title={title} onClick={()=>setOpen(true)}>
   <ServiceLogo name="codex"/><span>Codex</span>
   {hasQuota?<>{stale?<small>Last known</small>:null}<QuotaWindows windows={windows} display={display}/></>:
    <small>{state?shortStatus[state.code]||'Could not check':'Reading usage…'}</small>}
  </button>
  {open?<Dialog title="Codex plan allowance" onClose={()=>setOpen(false)}><section className="codex-usage-detail">
   {hasQuota?<><p>{display==='used'?'Used':'Remaining'} allowance for your local Codex account, shared across Codex clients—not only this workspace.</p>
    {stale?<p role="status">Showing the last verified reading. {state.message}</p>:null}
    <QuotaWindows windows={windows} display={display} detail/>
    {state.updatedAt?<small>Last verified {new Date(state.updatedAt).toLocaleTimeString()}</small>:null}
   </>:<p role="status">{state?.message||'Reading the Codex account allowance…'}</p>}
   <p>Read through the installed Codex CLI. No chat, model prompt, login change or credit-reset action is started.</p>
   <div><Button icon={RotateCw} busy={busy} disabled={!globalThis.frondoseDesktop?.providerUsage} onClick={refresh}>Refresh usage</Button><Button onClick={()=>setOpen(false)}>Close</Button></div>
  </section></Dialog>:null}
 </>;
}
