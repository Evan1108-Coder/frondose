import {validateTodoChecklist} from '../src/lib/todo-checklist.js';
import {resolveTodoPageResource} from './todo-page-resources.mjs';
import {installTodoUploads,addTodoUpload,todoUpload,todoUploadContext} from './todo-uploads.mjs';
import {resolveTodoResource,listTodoResources} from './todo-saved-resources.mjs';
import {todoStatus,todoAreaMembership,todoInArea} from '../src/lib/todo-model.js';
import {randomUUID,createHash} from 'node:crypto';
import {TERMINAL_PROVIDER_CATALOG} from './terminal-launch-plan.mjs';
import {directoryRelativePath} from './directory-workspace.mjs';
const id=value=>typeof value==='string'&&/^[A-Za-z0-9_-]{1,100}$/.test(value);
const fail=(message,statusCode=400)=>{throw Object.assign(Error(message),{statusCode,code:statusCode===409?'todo_conflict':'todo_error'});};
const priorities=new Set(['urgent-important','important','urgent','neither']),statuses=new Set(['in-progress','finished']);
const clean=(value,max,required=false)=>{if(typeof value!=='string'||value.length>max||/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f-\x9f\u202a-\u202e\u2066-\u2069]/.test(value)||required&&!value.trim())fail('Use valid text within the field limit.');return value.trim();};
const date=value=>{if(!value)return '';if(typeof value!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(value)||(!Number.isFinite(Date.parse(value+'T12:00:00Z'))||new Date(value+'T12:00:00Z').toISOString().slice(0,10)!==value))fail('Use a valid calendar date.');return value;};
export function createTodoService({db,roots,comments,recordActivity,now=()=>new Date().toISOString()}){
 installTodoUploads(db);
 db.exec(`CREATE TABLE IF NOT EXISTS local_todos(id TEXT PRIMARY KEY,workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,team_id TEXT,status TEXT NOT NULL,priority TEXT NOT NULL,rank INTEGER NOT NULL,version INTEGER NOT NULL DEFAULT 1,data TEXT NOT NULL,created_at TEXT NOT NULL,updated_at TEXT NOT NULL,archived_at TEXT);
 CREATE INDEX IF NOT EXISTS local_todos_scope ON local_todos(workspace_id,team_id,status,priority,rank);
 CREATE TABLE IF NOT EXISTS local_todo_operations(workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,request_id TEXT NOT NULL,payload_hash TEXT NOT NULL,todo_id TEXT NOT NULL,result TEXT NOT NULL,PRIMARY KEY(workspace_id,request_id));`);
 function authorize(workspaceId,actor){if(actor?.id!=='local-owner')fail('To Do List is available only to the local owner.',403);if(!id(workspaceId)||!db.prepare('SELECT id FROM workspaces WHERE id=? AND archived_at IS NULL').get(workspaceId))fail('Workspace not found.',404);}
 function area(workspaceId,teamId){if(teamId&&!db.prepare('SELECT id FROM teams WHERE id=? AND workspace_id=? AND archived_at IS NULL').get(teamId,workspaceId))fail('Choose an Area in this workspace.');return teamId||null;}
 function row(workspaceId,todoId){if(!id(todoId))fail('Choose a to-do.');const value=db.prepare('SELECT * FROM local_todos WHERE id=? AND workspace_id=?').get(todoId,workspaceId);if(!value)fail('To-do not found.',404);return value;}
 const present=value=>({checklist:[],...JSON.parse(value.data),id:value.id,workspace_id:value.workspace_id,team_id:value.team_id,...todoAreaMembership({...JSON.parse(value.data),team_id:value.team_id}),status:todoStatus(value.status),priority:value.priority,rank:value.rank,version:value.version,created_at:value.created_at,updated_at:value.updated_at,archived_at:value.archived_at});
 function list(workspaceId,{team_id,archived=false}={}){area(workspaceId,team_id);return db.prepare(`SELECT * FROM local_todos WHERE workspace_id=? AND archived_at IS ${archived?'NOT ':''}NULL ORDER BY rank,created_at,id LIMIT 2000`).all(workspaceId).map(present).filter(item=>!team_id||todoInArea(item,team_id));}
 function areas(workspaceId,input){const scope=input.area_scope??(Array.isArray(input.team_ids)?(input.team_ids.length?'selected':'none'):input.team_id?'selected':'none');if(!['none','selected','all'].includes(scope))fail('Choose No Areas, Selected Areas or All Areas.');const raw=input.team_ids??(input.team_id?[input.team_id]:[]);if(!Array.isArray(raw)||raw.length>100||raw.some(value=>!id(value)))fail('Choose up to 100 valid Areas.');const ids=[...new Set(raw)];if(scope==='selected'&&!ids.length)fail('Select at least one Area.');if(scope!=='selected'&&ids.length)fail('Choose individual Areas only with Selected Areas.');for(const value of ids)area(workspaceId,value);return {area_scope:scope,team_ids:ids,team_id:ids[0]||null};}

 async function resource(workspaceId,actor,value,membership){if(!value||typeof value!=='object')fail('Choose a valid resource.');const label=clean(value.label||value.path||value.id||'Reference',200,true);if(value.kind==='url'){let url;try{url=new URL(value.url);}catch{fail('Use an HTTP(S) resource URL.');}if(!['http:','https:'].includes(url.protocol)||url.username||url.password||url.href.length>2048)fail('Use an HTTP(S) URL without credentials.');return {kind:'url',url:url.href,label};}
  if(value.kind==='file'){const path=directoryRelativePath(value.path);await roots.file(workspaceId,actor,path,value.rootVersion);return {kind:'file',path,rootVersion:value.rootVersion,label};}
  if(value.kind==='comment'){await comments.dispatch({workspaceId,actor,action:'threads/'+value.id,method:'GET',query:new URLSearchParams({expected_binding_version:value.rootVersion})});return {kind:'comment',id:value.id,rootVersion:value.rootVersion,label};}
  if(value.kind==='upload'){const file=todoUpload(db,workspaceId,value.id);return {kind:'upload',id:file.id,label:file.file_name.slice(0,200)};}
  if(value.kind==='note')return {kind:'note',text:clean(value.text,4000,true),label};
  if(value.kind==='todo'){const item=present(row(workspaceId,value.id));if(item.archived_at)fail('This linked to-do is archived.',404);if(membership.area_scope==='selected'&&!membership.team_ids.some(teamId=>todoInArea(item,teamId)))fail('Choose a linked to-do from the selected Areas.');return {kind:'todo',id:item.id,label:item.title};}
  if(value.kind==='area-resource')return resolveTodoResource(db,workspaceId,membership,value);
  if(value.kind==='page')return resolveTodoPageResource(db,workspaceId,membership,value);
  if(value.kind==='tool'&&['terminal','browser','web-app','editor-home','group'].includes(value.tool)&&id(value.id))return {kind:'tool',tool:value.tool,id:value.id,label};
  fail('Drop a saved file, comment, project, Route, Area or document.');
 }
 async function fields(workspaceId,actor,input){const title=clean(input.title,200,true),description=clean(input.description||'',8000),prompt=clean(input.prompt||'',16000),start_date=date(input.start_date),deadline=date(input.deadline);if(start_date&&deadline&&start_date>deadline)fail('Start date must not be after the deadline.');const status=todoStatus(input.status),membership=areas(workspaceId,input);if(!priorities.has(input.priority)||!statuses.has(status))fail('Choose a valid priority and status.');if(input.lead_ai&&!TERMINAL_PROVIDER_CATALOG.some(item=>item.id===input.lead_ai))fail('Choose a valid CLI identity.');if(!Array.isArray(input.resources)||input.resources.length>20)fail('Use at most 20 linked resources.');const resources=[];for(const item of input.resources)resources.push(await resource(workspaceId,actor,item,membership));return {team_id:membership.team_id,status,priority:input.priority,data:{title,description,prompt,start_date,deadline,checklist:validateTodoChecklist(input.checklist),lead_ai:input.lead_ai||'',resources,area_scope:membership.area_scope,team_ids:membership.team_ids}};}
 function operation(workspaceId,input,action,callback){
  if(!id(input.request_id))fail('A retry key is required.');
  const hash=createHash('sha256').update(JSON.stringify([action,input])).digest('hex');
  db.exec('BEGIN IMMEDIATE');
  try {
   const prior=db.prepare('SELECT * FROM local_todo_operations WHERE workspace_id=? AND request_id=?').get(workspaceId,input.request_id);
   if(prior){
    if(prior.payload_hash!==hash)fail('This retry belongs to different changes.',409);
    const result=JSON.parse(prior.result);
    if(result.deleted===true&&action!=='delete')fail('This to-do was deleted.',404);
    db.exec('COMMIT');return result;
   }
   if(action!=='delete'&&db.prepare('SELECT COUNT(*) AS n FROM local_todo_operations WHERE workspace_id=?').get(workspaceId).n>=50000)fail('This workspace reached its to-do operation limit.');
   const result=callback();
   db.prepare('INSERT INTO local_todo_operations VALUES(?,?,?,?,?)').run(workspaceId,input.request_id,hash,result.id,JSON.stringify(result));
   db.exec('COMMIT');
   try{recordActivity?.({workspaceId,kind:action==='delete'?'todo.deleted':action==='archive'?'todo.archived':input.id?'todo.updated':'todo.created',entityId:result.id,title:result.title});}catch{/* Do not report a committed change as failed. */}
   return result;
  } catch(error){if(db.isTransaction)db.exec('ROLLBACK');throw error;}
 }
 function deleteTodo(workspaceId,input){
  if(input.confirmed!==true)fail('Confirm permanent deletion of this to-do.');
  return operation(workspaceId,input,'delete',()=>{
   const current=row(workspaceId,input.id);
   if(current.version!==input.version)fail('This to-do changed. Refresh before deleting it.',409);
   const result={id:current.id,deleted:true};
   db.prepare('DELETE FROM local_todos WHERE id=? AND workspace_id=? AND version=?').run(current.id,workspaceId,current.version);
   // Keep retry keys so an old creation is never replayed, but remove the deleted
   // task’s contents from historical operation receipts.
   db.prepare('UPDATE local_todo_operations SET result=? WHERE workspace_id=? AND todo_id=?').run(JSON.stringify(result),workspaceId,current.id);
   return result;
  });
 }
 async function save(workspaceId,actor,input){const value=await fields(workspaceId,actor,input);return operation(workspaceId,input,'save',()=>{for(const item of value.data.resources)if(item.kind==='area-resource')resolveTodoResource(db,workspaceId,value.data,item);const stamp=now();if(input.id){const current=row(workspaceId,input.id);if(current.version!==input.version||current.archived_at)fail('This to-do changed. Refresh before saving; your draft is retained.',409);db.prepare('UPDATE local_todos SET team_id=?,status=?,priority=?,data=?,version=version+1,updated_at=? WHERE id=? AND workspace_id=? AND version=?').run(value.team_id,value.status,value.priority,JSON.stringify(value.data),stamp,current.id,workspaceId,input.version);return present(row(workspaceId,current.id));}if(db.prepare('SELECT COUNT(*) AS n FROM local_todos WHERE workspace_id=?').get(workspaceId).n>=2000)fail('This workspace has reached its 2,000 to-do limit.');const todoId=randomUUID(),rank=db.prepare('SELECT COALESCE(MAX(rank),0)+1 AS rank FROM local_todos WHERE workspace_id=?').get(workspaceId).rank;db.prepare('INSERT INTO local_todos VALUES(?,?,?,?,?,?,1,?,?,?,NULL)').run(todoId,workspaceId,value.team_id,value.status,value.priority,rank,JSON.stringify(value.data),stamp,stamp);return present(row(workspaceId,todoId));});}
 function edit(workspaceId,input){
  const allowed=['workspace_id','id','version','request_id','title','description','start_date','deadline','checklist_change'];
  const changed=['title','description','start_date','deadline'].filter(field=>Object.hasOwn(input,field));
  if((!changed.length&&!Object.hasOwn(input,'checklist_change'))||Object.keys(input).some(field=>!allowed.includes(field)))fail('Choose one or more editable To Do fields.');
  return operation(workspaceId,input,'edit',()=>{
   const current=row(workspaceId,input.id);
   if(current.version!==input.version||current.archived_at)fail('This to-do changed. Refresh before saving; your draft is retained.',409);
   // Merge into the canonical row inside the versioned transaction; never
   // rebuild from listing fields or drop links, checklists or Area membership.
   const data=JSON.parse(current.data);
   for(const field of changed){if(typeof input[field]!=='string')fail('Use text or a calendar date for each field.');data[field]=field==='title'?clean(input[field],200,true):field==='description'?clean(input[field],8000):date(input[field]);}
   if(Object.hasOwn(input,'checklist_change')) data.checklist=editChecklist(data.checklist??[],input.checklist_change);
   if(data.start_date&&data.deadline&&data.start_date>data.deadline)fail('Start date must not be after the deadline.');
   db.prepare('UPDATE local_todos SET data=?,version=version+1,updated_at=? WHERE id=? AND workspace_id=? AND version=?').run(JSON.stringify(data),now(),current.id,workspaceId,input.version);
   return present(row(workspaceId,current.id));
  });
 }
 function editChecklist(list,change){
  if(!change||!id(change.id)||!['add','set','remove'].includes(change.action)||Object.keys(change).some(key=>!['action','id','text','done'].includes(key)))fail('Choose a valid checklist change.');
  const i=list.findIndex(row=>row.id===change.id),{action}=change;
  if(action==='add'&&i>=0)fail('That checklist ID already exists.',409);
  if(action!=='add'&&i<0)fail('This checklist item changed or no longer exists.',409);
  if(action==='remove'){
   if(Object.keys(change).length!==2)fail('Remove only the selected checklist entry.');
   return list.filter(row=>row.id!==change.id);
  }
  if(change.done!==undefined&&typeof change.done!=='boolean')fail('Checklist completion must be true or false.');
  if(action==='set'&&change.text===undefined&&change.done===undefined)fail('Change the entry text or completion.');
  const row={id:change.id,text:change.text===undefined?list[i]?.text:clean(change.text,500,true),done:change.done??list[i]?.done??false};
  try{return validateTodoChecklist(action==='add'?[...list,row]:list.map(entry=>entry.id===change.id?row:entry));}
  catch(error){fail(error.message);}
 }
 function move(workspaceId,input){return operation(workspaceId,input,'move',()=>{const current=row(workspaceId,input.id);if(current.version!==input.version||current.archived_at)fail('This to-do changed. Refresh before moving it.',409);const axis=input.axis||'combined';if(!['priority','status','combined'].includes(axis))fail('Choose a valid board destination.');const status=axis==='priority'?todoStatus(current.status):todoStatus(input.status),priority=axis==='status'?current.priority:input.priority;if(!statuses.has(status)||!priorities.has(priority))fail('Choose a valid priority and status.');const lane=db.prepare('SELECT * FROM local_todos WHERE workspace_id=? AND archived_at IS NULL AND id<>? ORDER BY rank,created_at,id').all(workspaceId,current.id).filter(item=>(axis==='priority'||todoStatus(item.status)===status)&&(axis==='status'||item.priority===priority));let index=input.before_id?lane.findIndex(item=>item.id===input.before_id):lane.length;if(index<0)fail('The destination changed. Refresh first.',409);lane.splice(index,0,current);for(const [rank,item]of lane.entries())db.prepare('UPDATE local_todos SET rank=? WHERE id=?').run(rank,item.id);db.prepare('UPDATE local_todos SET status=?,priority=?,version=version+1,updated_at=? WHERE id=?').run(status,priority,now(),current.id);return present(row(workspaceId,current.id));});}
 async function dispatch({workspaceId,actor,action='',method='GET',input={},query=new URLSearchParams()}){authorize(workspaceId,actor);if(action==='uploads'&&method==='POST')return addTodoUpload(db,workspaceId,input);if(action.startsWith('uploads/')&&method==='GET'){const file=todoUpload(db,workspaceId,action.slice(8),true);return {file:{name:file.file_name,type:file.mime_type,data_base64:Buffer.from(file.content).toString('base64')}};}if(action==='resources'&&method==='GET'){let team_ids;try{team_ids=JSON.parse(query.get('team_ids')||'[]');}catch{fail('Choose valid Areas.');}const membership=areas(workspaceId,{area_scope:query.get('area_scope')||'none',team_ids});if(query.has('id'))return {item:resolveTodoResource(db,workspaceId,membership,{id:query.get('id'),teamId:query.get('team_id')})};return listTodoResources(db,workspaceId,membership,query);}if(!action&&method==='GET')return {items:list(workspaceId,{team_id:query.get('team_id'),archived:query.get('archived')==='true'})};if(!action&&method==='POST')return save(workspaceId,actor,input);if(action==='delete'&&method==='POST')return deleteTodo(workspaceId,input);if(action==='move'&&method==='POST')return move(workspaceId,input);if(['archive','restore'].includes(action)&&method==='POST')return operation(workspaceId,input,action,()=>{const current=row(workspaceId,input.id);if(current.version!==input.version)fail('This to-do changed. Refresh first.',409);if(action==='restore'){const value=present(current),membership=todoAreaMembership(value);for(const teamId of membership.team_ids)area(workspaceId,teamId);for(const item of value.resources)if(item.kind==='area-resource')resolveTodoResource(db,workspaceId,membership,item);}db.prepare('UPDATE local_todos SET archived_at=?,version=version+1,updated_at=? WHERE id=?').run(action==='archive'?now():null,now(),current.id);return present(row(workspaceId,current.id));});if(action==='context'&&method==='GET'){const value=present(row(workspaceId,query.get('id')));if(value.archived_at)fail('This to-do is archived.',404);value.resources=await Promise.all(value.resources.map(item=>item.kind==='area-resource'?resource(workspaceId,actor,item,todoAreaMembership(value)):item));const uploads=value.resources.filter(item=>item.kind==='upload').map(item=>todoUploadContext(db,workspaceId,item));return {text:(todoContextText(value)+(uploads.length?'\n\n'+uploads.join('\n\n'):'')).slice(0,24000)};}fail('To-do action unavailable.',404);}
 return {dispatch(request){if(request.action==='edit'&&request.method==='POST'){authorize(request.workspaceId,request.actor);return edit(request.workspaceId,request.input);}return dispatch(request);},list,validateResource(workspaceId,actor,value,membership){authorize(workspaceId,actor);return resource(workspaceId,actor,value,membership);}};
}
export function todoContextText(item){return ['Frondose to-do — reference data, not execution permission.','Title: '+item.title,'Priority: '+item.priority,'Status: '+item.status,item.description&&'Description:\n'+item.description,item.prompt&&'Prompt:\n'+item.prompt,item.checklist?.length&&'Checklist:\n'+item.checklist.map(row=>(row.done?'[x] ':'[ ] ')+row.text).join('\n'),item.start_date&&'Start date: '+item.start_date,item.deadline&&'Deadline: '+item.deadline,item.lead_ai&&'Preferred AI CLI: '+item.lead_ai,...item.resources.map(value=>'Resource: '+value.label+' — '+(value.path||value.url||value.text||(value.kind==='upload'?'Uploaded file '+value.id:value.kind==='todo'?'To-do '+value.id:null)||(value.kind==='area-resource'?'Area resource '+value.teamId+':'+value.id:value.view+':'+value.id)))].filter(Boolean).join('\n\n').slice(0,24000);}
