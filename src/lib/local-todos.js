import {useEffect,useRef,useState} from 'react';
import {apiRequest} from '../data/api.js';
export const TODO_PRIORITIES=[['urgent-important','Urgent and important','red'],['important','Important, not urgent','blue'],['urgent','Urgent, not important','amber'],['neither','Neither urgent nor important','green']];
export {TODO_STATUSES} from './todo-model.js';
export const TODO_DRAG_TYPE='application/x-frondose-todo';
const broadcastKey='frondose.todos-changed.v1';
export function todoApi(workspaceId,action='',query={}){return '/api/local-todos'+(action?'/'+action:'')+'?'+new URLSearchParams({workspace_id:workspaceId,...query});}
export function useTodos(workspaceId, teamId = null, archived = false, enabled = true) {
  const scope = useRef(null);
  const [state, setState] = useState({ items: [], loading: true, error: null });
  const [revision, setRevision] = useState(0);
  const generation = useRef(0);
  const refresh = () => { ++generation.current; setRevision(value => value + 1); };
  useEffect(() => {
    if (!enabled) {
      scope.current = null;
      setState({ items: [], loading: false, error: null });
      return;
    }
    const controller = new AbortController();
    const attempt = generation.current;
    const key = JSON.stringify([workspaceId, teamId, archived]);
    const changed = scope.current !== key;
    scope.current = key;
    if (changed) setState({ items: [], loading: true, error: null });
    apiRequest(todoApi(workspaceId, '', { ...(teamId && { team_id: teamId }), ...(archived && { archived: 'true' }) }), { signal: controller.signal })
      .then(({ result }) => { if (!controller.signal.aborted && attempt === generation.current) setState({ items: result.items, loading: false, error: null }); })
      .catch(error => { if (!controller.signal.aborted && attempt === generation.current) setState(old => ({ ...old, loading: false, error })); });
    return () => controller.abort();
  }, [workspaceId, teamId, archived, revision, enabled]);
  useEffect(() => {
    if (!enabled) return;
    const onExternal = () => { ++generation.current; setRevision(value => value + 1); };
    const changed = detail => {
      if (detail?.workspaceId !== workspaceId) return;
      if (detail.deletedId) setState(current=>({...current,items:current.items.filter(item=>item.id!==detail.deletedId)}));
      onExternal();
    };
    const onLocal = event => changed(event.detail);
    const onStorage = event => { if (event.key!==broadcastKey||!event.newValue)return;try{changed(JSON.parse(event.newValue));}catch{/* Ignore malformed notifications. */} };
    window.addEventListener('frondose:todos-changed', onLocal);
    window.addEventListener('frondose:external-todos-changed', onExternal);
    window.addEventListener('storage', onStorage);
    return () => {
      window.removeEventListener('frondose:todos-changed', onLocal);
      window.removeEventListener('frondose:external-todos-changed', onExternal);
      window.removeEventListener('storage', onStorage);
    };
  }, [workspaceId, enabled]);
  return { ...state, refresh };
}
export function announceTodos(workspaceId, deletedId){const detail={workspaceId,deletedId};window.dispatchEvent(new CustomEvent('frondose:todos-changed',{detail}));try{localStorage.setItem(broadcastKey,JSON.stringify({...detail,nonce:crypto.randomUUID()}));}catch{/* Same-window refresh does not depend on storage. */}}
export function todoMatches(item,query){return [item.title,item.description,item.prompt,item.deadline,item.lead_ai,...item.resources.map(resource=>resource.label)].join('\n').toLowerCase().includes(query.trim().toLowerCase());}
