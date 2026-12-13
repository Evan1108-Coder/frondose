import { useState } from 'react';
import { Toggle } from '../ui.jsx';
import { CONFIRMATIONS, setConfirmation, shouldConfirm } from '../lib/confirmation-preferences.js';

export function SkipConfirmation({ checked, onChange, disabled }) {
  return <label className="confirmation-choice" style={{display:'flex',alignItems:'center',gap:8,marginBlockStart:14}}>
    <input type="checkbox" checked={checked} disabled={disabled} onChange={event=>onChange(event.target.checked)}/>
    <span>Don’t ask again for this action</span>
  </label>;
}

export function ConfirmationSettings() {
  const [items, setItems] = useState(()=>Object.fromEntries(CONFIRMATIONS.map(([type])=>[type,shouldConfirm(type)])));
  const [error,setError] = useState(false);
  return <><header className="settings-heading"><div><h1>Confirmations</h1><p>Choose which routine actions ask first on this device.</p></div></header>
    <section className="settings-group"><div className="settings-panel">
      {CONFIRMATIONS.map(([type,label,description])=><Toggle key={type} label={label} description={description} checked={items[type]} onChange={ask=>{const saved=setConfirmation(type,ask);setError(!saved);if(saved)setItems(current=>({...current,[type]:ask}));}}/>)}
    </div></section>
    {error?<p role="alert">Could not save the confirmation preference.</p>:null}
    <p>Unsaved Frondose drafts and security approvals remain protected.</p>
  </>;
}
