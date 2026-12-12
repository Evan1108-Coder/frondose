// Window normalization adapted from Orca (Lovecast Inc., MIT), revision
// 00de405c5c0cffea06c2beb6eb0a0038b5d53fe6. See third-party/orca/NOTICE.md.
// Unlike legacy positional fallback, unknown durations retain their real label.
export function quotaWindowLabel(minutes){if(Math.abs(minutes-300)<=1)return '5h';if(Math.abs(minutes-10080)<=1)return '7d';if(minutes%1440===0)return (minutes/1440)+'d';if(minutes%60===0)return (minutes/60)+'h';return minutes+'m';}
export function normalizeCodexQuota(result,now=Date.now()){
 const multi=result?.rateLimitsByLimitId;
 const raw=multi&&typeof multi==='object'&&!Array.isArray(multi)&&Object.hasOwn(multi,'codex')?multi.codex:(!result?.rateLimits?.limitId||result.rateLimits.limitId==='codex')?result?.rateLimits:null;
 const windows=[];
 for(const key of['primary','secondary']){const value=raw?.[key];if(!value||typeof value.usedPercent!=='number'||!Number.isFinite(value.usedPercent))continue;
  // Native app-server makes the duration nullable independently of the real
  // percentage. Show it without guessing a 5-hour or weekly window.
  const duration=value.windowDurationMins;
  const minutes=typeof duration!=='number'||!Number.isFinite(duration)||duration<=0||duration>525600?null:Math.abs(duration-300)<=1?300:Math.abs(duration-10080)<=1?10080:duration;
  const reset=typeof value.resetsAt==='number'&&Number.isFinite(value.resetsAt)&&value.resetsAt>0&&value.resetsAt<8640000000000?value.resetsAt*1000:null;
  windows.push({id:key,usedPercent:Math.min(100,Math.max(0,value.usedPercent)),minutes,label:minutes===null?(key==='primary'?'Primary':'Secondary'):quotaWindowLabel(minutes),resetsAt:reset,expired:reset!==null&&reset<=now});
 }
 windows.sort((a,b)=>(a.minutes??Infinity)-(b.minutes??Infinity));
 return {provider:'codex',status:windows.length?'ready':'unavailable',windows,updatedAt:now,code:windows.length?null:'not_reported',message:windows.length?null:'Codex did not return subscription quota windows for this account.'};
}

export function updateQuotaExpiry(snapshot, now=Date.now()) {
 return {...snapshot,windows:snapshot.windows.map(window=>({...window,expired:window.resetsAt!==null&&window.resetsAt<=now}))};
}

// Keep the protocol's usedPercent canonical; convert only for presentation.
export function quotaDisplayPercent(usedPercent,display='remaining') {
 if(typeof usedPercent!=='number'||!Number.isFinite(usedPercent))return null;
 const used=Math.min(100,Math.max(0,usedPercent));
 return Math.round(display==='used'?used:100-used);
}
