import {useEffect,useRef,useState} from 'react';
import {apiRequest} from '../data/api.js';
export const TODO_PRIORITIES=[['urgent-important','Urgent and important','red'],['important','Important, not urgent','blue'],['urgent','Urgent, not important','amber'],['neither','Neither urgent nor important','green']];
export {TODO_STATUSES} from './todo-model.js';
export const TODO_DRAG_TYPE='application/x-frondose-todo';
export function todoApi(workspaceId,action='',query={}){return '/api/local-todos'+(action?'/'+action:'')+'?'+new URLSearchParams({workspace_id:workspaceId,...query});}
export function useTodos(workspaceId, teamId = null, archived = false, enabled = true) {
  const scope = useRef(null);
  const [state, setState] = useState({ items: [], loading: true, error: null });
  const [revision, setRevision] = useState(0);
  useEffect(() => {
    if (!enabled) {
      scope.current = null;
      setState({ items: [], loading: false, error: null });
      return;
    }
    const controller = new AbortController();
    const key = JSON.stringify([workspaceId, teamId, archived]);
    const changed = scope.current !== key;
    scope.current = key;
    if (changed) setState({ items: [], loading: true, error: null });
    apiRequest(todoApi(workspaceId, '', { ...(teamId && { team_id: teamId }), ...(archived && { archived: 'true' }) }), { signal: controller.signal })
      .then(({ result }) => { if (!controller.signal.aborted) setState({ items: result.items, loading: false, error: null }); })
      .catch(error => { if (!controller.signal.aborted) setState(old => ({ ...old, loading: false, error })); });
    return () => controller.abort();
  }, [workspaceId, teamId, archived, revision, enabled]);
  useEffect(() => {
    if (!enabled) return;
    const onExternal = () => setRevision(value => value + 1);
    const onLocal = event => { if (event.detail?.workspaceId === workspaceId) onExternal(); };
    window.addEventListener('frondose:todos-changed', onLocal);
    window.addEventListener('frondose:external-todos-changed', onExternal);
    return () => {
      window.removeEventListener('frondose:todos-changed', onLocal);
      window.removeEventListener('frondose:external-todos-changed', onExternal);
    };
  }, [workspaceId, enabled]);
  return { ...state, refresh: () => setRevision(value => value + 1) };
}
export function announceTodos(workspaceId){window.dispatchEvent(new CustomEvent('frondose:todos-changed',{detail:{workspaceId}}));}
export function todoMatches(item,query){return [item.title,item.description,item.prompt,item.deadline,item.lead_ai,...item.resources.map(resource=>resource.label)].join('\n').toLowerCase().includes(query.trim().toLowerCase());}
