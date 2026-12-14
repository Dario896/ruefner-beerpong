import {createClient} from 'https://esm.sh/@supabase/supabase-js@2.49.4';
const $=id=>document.getElementById(id);
const status=msg=>{const el=$('setup-status');el.textContent=msg;el.hidden=!msg;};
const cfg=window.RUEFNER_SUPABASE;
let currentUser=null;
const ready=cfg?.url?.startsWith('https://')&&cfg?.publishableKey&&!cfg.publishableKey.includes('HIER_');
if(!ready){status('Bitte den bestehenden öffentlichen Publishable Key in online-config.js beibehalten.');}
else {
 const client=createClient(cfg.url,cfg.publishableKey,{auth:{persistSession:true,autoRefreshToken:true,detectSessionInUrl:false}});
 async function refresh(){
  try {
   const {data:{user},error}=await client.auth.getUser();
   if(error&&!String(error.message).includes('Auth session missing'))throw error;
   currentUser=user||null;$('admin-panel').hidden=true;$('registration-panel').hidden=!!user;$('login-form').hidden=!!user;$('register-form').hidden=!!user;$('account').hidden=!user;
   if(!user){status('');return;}
   const {data:profile,error:pe}=await client.from('player_profiles').select('username,is_admin,is_blocked,is_deleted').eq('id',user.id).single();
   if(pe||!profile){status('Angemeldet, aber Profil nicht lesbar. Bitte Administrator kontaktieren.');$('account-name').textContent='Anmeldung aktiv.';return;}
   if(profile.is_blocked||profile.is_deleted){await client.auth.signOut();status('Dieses Konto ist gesperrt.');return;}
   $('account-name').textContent=`${profile.username} · ${profile.is_admin?'👑 Administrator':'Spieler'}`;
   if(user.user_metadata?.ruefner_password_change_required){
    const next=prompt('Dein Passwort wurde zurückgesetzt. Bitte jetzt ein eigenes neues Passwort wählen (mindestens 12 Zeichen):');
    if(!next||next.length<12){status('Bitte ein neues Passwort mit mindestens 12 Zeichen festlegen.');return;}
    const {error:changeError}=await client.auth.updateUser({password:next,data:{...user.user_metadata,ruefner_password_change_required:false}});
    if(changeError){status('Passwort konnte nicht geändert werden: '+changeError.message);return;}
    alert('Neues Passwort gespeichert.');
   }
   status('');$('admin-panel').hidden=!profile.is_admin;if(profile.is_admin)await loadAdmin();else if(!new URLSearchParams(location.search).has('logout'))window.location.replace('./');
  }catch(e){status('Verbindung fehlgeschlagen: '+(e.message||'Unbekannter Fehler'));}
 }
 async function signIn(username,password){
  if(username.includes('@')){
   const {error}=await client.auth.signInWithPassword({email:username,password});if(error)throw error;
  }else{
   const r=await fetch(cfg.url+'/functions/v1/login-player',{method:'POST',headers:{'Content-Type':'application/json','apikey':cfg.publishableKey},body:JSON.stringify({username,password})});
   const data=await r.json().catch(()=>({}));if(!r.ok||!data.access_token||!data.refresh_token)throw new Error('Anmeldung fehlgeschlagen');
   const {error}=await client.auth.setSession({access_token:data.access_token,refresh_token:data.refresh_token});if(error)throw error;
  }
 }
 $('login-form').addEventListener('submit',async e=>{
  e.preventDefault();const button=e.currentTarget.querySelector('button');button.disabled=true;status('Anmeldung läuft …');
  try{await signIn($('username').value.trim(),$('password').value);await refresh();}
  catch(err){status('Anmeldung fehlgeschlagen. Bitte Benutzername und Passwort prüfen.');}
  finally{$('password').value='';button.disabled=false;}
 });
 $('register-form').addEventListener('submit',async e=>{
  e.preventDefault();const button=e.currentTarget.querySelector('button');button.disabled=true;status('Registrierung wird geprüft …');
  const username=$('reg-username').value.trim(),password=$('reg-password').value;
  try{
   const r=await fetch(cfg.url+'/functions/v1/register-player',{method:'POST',headers:{'Content-Type':'application/json','apikey':cfg.publishableKey},body:JSON.stringify({username,password,invitationCode:$('reg-code').value.trim()})});
   const data=await r.json().catch(()=>({}));if(!r.ok||data.success!==true)throw new Error(data.error||'Registrierung konnte nicht bestätigt werden.');
   $('reg-code').value='';$('reg-password').value='';$('username').value=data.username||username;
   $('registration-panel').hidden=true;$('register-form').hidden=true;
   status('Konto erfolgreich erstellt. Anmeldung läuft …');
   try{await signIn(data.username||username,password);await refresh();}
   catch(err){status('Konto erfolgreich erstellt. Automatische Anmeldung fehlgeschlagen. Bitte oben mit deinem Passwort anmelden.');}
  }catch(err){status('Registrierung fehlgeschlagen: '+(err.message||'Unbekannter Fehler'));}
  finally{$('reg-password').value='';button.disabled=false;}
 });

 let adminPlayers=[],activePlayers=[],adminGames=[],visibleGames=5,searchTerm='',kingTournaments=[];
 async function adminAction(action,payload={}){
  const {data:{session}}=await client.auth.getSession();
  if(!session?.access_token)throw Error('Bitte erneut anmelden.');
  const res=await fetch(cfg.url+'/functions/v1/admin-actions',{
   method:'POST',headers:{'Content-Type':'application/json','apikey':cfg.publishableKey,'Authorization':'Bearer '+session.access_token},
   body:JSON.stringify({action,...payload})
  });
  const data=await res.json().catch(()=>({}));
  if(!res.ok)throw Error(data.error||'Admin-Aktion fehlgeschlagen ('+res.status+')');
  return data;
 }
 function el(tag,text,cls){
  const e=document.createElement(tag);if(text!==undefined)e.textContent=String(text);
  if(cls)e.className=cls;return e;
 }
 function button(label,fn,secondary=true){
  const b=el('button',label,'btn'+(secondary?' secondary':''));
  b.type='button';b.addEventListener('click',fn);return b;
 }
 const label=id=>adminPlayers.find(p=>p.id===id)?.username||'Unbekannt';
 function showPlayers(){
  const root=$('admin-players');root.replaceChildren();
  for(const p of activePlayers){
   const box=el('div',undefined,'notice');
   const title=el('strong',p.username+(p.is_admin?' 👑':'')+(p.is_blocked?' · Gesperrt':''));box.append(title);
   if(!p.is_admin){
    const actions=el('div',undefined,'row');actions.style.marginTop='8px';
    actions.append(button('✏️ Name',async()=>{
     const username=prompt('Neuer Benutzername für '+p.username+':',p.username)?.trim();
     if(!username||username===p.username)return;
     try{await adminAction('rename',{playerId:p.id,username});await loadAdmin();}
     catch(e){alert(e.message)}
    }));
    actions.append(button('🔑 Passwort zurücksetzen',async()=>{
     const password=prompt('Neues vorläufiges Passwort (mindestens 12 Zeichen):');
     if(password===null)return;
     if(password.length<12){alert('Mindestens 12 Zeichen.');return;}
     if(!confirm('Passwort für '+p.username+' wirklich zurücksetzen?'))return;
     try{await adminAction('reset-password',{playerId:p.id,password});alert('Passwort zurückgesetzt. Bitte dem Spieler privat mitteilen.');}
     catch(e){alert(e.message)}
    }));
    actions.append(button(p.is_blocked?'🔓 Entsperren':'🚫 Sperren',async()=>{
     if(!confirm((p.is_blocked?'Entsperren':'Sperren')+' für '+p.username+'?'))return;
     try{await adminAction('set-blocked',{playerId:p.id,blocked:!p.is_blocked});await loadAdmin()}
     catch(e){alert(e.message)}
    }));
     actions.append(button('🗑️ Spieler endgültig löschen',async()=>{
      if(!confirm('Konto von '+p.username+' endgültig löschen? Alte Spiele und Rekorde bleiben erhalten.'))return;
      const typed=prompt('Zur Bestätigung den Spielernamen exakt eingeben: '+p.username);
      if(typed!==p.username)return alert('Abgebrochen: Name stimmt nicht überein.');
      try{
       const result=await adminAction('delete-player',{playerId:p.id});
       alert(result.message||'Konto gelöscht. Historische Spiele bleiben erhalten.');
       await loadAdmin();
      }catch(e){alert('Spieler konnte nicht gelöscht werden: '+e.message)}
     }));
     box.append(actions);
   }
   root.append(box);
  }
 }
 const friendlyFields=[['remaining','Verbleibende Becher'],['shots','Würfe'],['hits','Treffer'],['turns','Aufnahmen'],['bombs','Bomben'],['combos','Kombinationen'],['trickAttempts','Trickshotversuche'],['trickHits','Trickshottreffer'],['islandAttempts','Island-Versuche'],['islandHits','Island-Treffer'],['finishAttempts','Finishversuche'],['finishHits','Erfolgreiche Finishes'],['normalFinishes','Normale Finishes'],['comboFinishes','Kombifinishes'],['bombFinishes','Bombenfinishes'],['deathCupFinishes','Death-Cup-Finishes'],['islandFinishes','Island-Finishes']];
 async function openFriendlyEditor(game){
  const root=$('admin-matches');root.replaceChildren();
  const back=()=>showGames();
  const heading=el('h3','✏️ Freundschaftsspiel bearbeiten');root.append(heading);
  root.append(el('p',new Date(game.played_at).toLocaleDateString('de-CH'),'muted'));
  root.append(button('← Zurück zur Spielübersicht',back));
  const wait=el('p','Spielstatistiken werden geladen …','muted');root.append(wait);
  try{
   // The admin overview may omit the complete side JSON; fetch the actual match.
   const {data,error}=await client.from('ruefner_match_results').select('side_a,side_b,winner').eq('id',game.id).single();
   if(error)throw error;
   wait.remove();
   const form=el('form');form.style.marginTop='16px';
   const winnerPanel=el('div',undefined,'panel');winnerPanel.append(el('label','Sieger'));
   const winner=el('select');
   for(const id of [game.player_a,game.player_b]){const opt=el('option',label(id));opt.value=id;winner.append(opt)}
   winner.value=data.winner||game.winner;winnerPanel.append(winner);form.append(winnerPanel);
   const sideInputs=[];
   for(const [index,sideKey,playerId] of [[0,'side_a',game.player_a],[1,'side_b',game.player_b]]){
    const panel=el('div',undefined,'panel');panel.append(el('h3',label(playerId)));
    const inputs={};const stats=data[sideKey]||{};
    for(const [key,title] of friendlyFields){
     const field=el('div',undefined,'field');const lbl=el('label',title);field.append(lbl);
     const input=el('input');input.type='number';input.min='0';input.max=key==='remaining'?'10':'9999';input.step=key==='turns'?'0.5':'1';input.value=String(Number(stats[key])||0);
     field.append(input);panel.append(field);inputs[key]=input;
    }
    sideInputs.push({inputs,original:stats,side:index===0?'a':'b'});form.append(panel);
   }
   const message=el('p','','muted');message.setAttribute('role','status');form.append(message);
   const save=button('Änderungen speichern',()=>{} ,false);save.type='submit';form.append(save);
   form.append(button('Abbrechen',back));
   form.addEventListener('submit',async event=>{
    event.preventDefault();
    const updates=[];const values=[];
    for(const {inputs,original,side} of sideInputs){
     const stats={};
     for(const [key] of friendlyFields){
      const n=Number(inputs[key].value);
      if(inputs[key].value.trim()===''||!Number.isFinite(n)||n<0||n>(key==='remaining'?10:9999)||(key==='turns'?!Number.isInteger(n*2):!Number.isInteger(n))){message.textContent='Ungültiger Wert bei '+key;return}
      stats[key]=n;
      if(n!==(Number(original[key])||0))updates.push({side,key,value:n});
     }
     if(stats.hits>stats.shots||stats.trickHits>stats.trickAttempts||stats.islandHits>stats.islandAttempts||stats.finishHits>stats.finishAttempts){message.textContent='Treffer dürfen Versuche nicht übersteigen.';return}
     values.push(stats);
    }
    const changedWinner=winner.value!==(data.winner||game.winner);
    if(!updates.length&&!changedWinner){message.textContent='Keine Änderungen vorhanden.';return}
    // This endpoint supports one statistic field per request, unlike PL RPC.
    // Update only changed fields; report partial completion on a network error.
    save.disabled=true;message.textContent='Änderungen werden gespeichert …';let completed=0;
    try{
     for(const u of updates){await adminAction('edit-stats',{matchId:game.id,side:u.side,stats:{[u.key]:u.value}});completed++}
     if(changedWinner){await adminAction('edit-winner',{matchId:game.id,winner:winner.value});completed++}
     await loadAdmin();
    }catch(e){message.textContent='Speichern unterbrochen ('+completed+' Änderungen übernommen): '+e.message+' – bitte neu laden und prüfen.';save.disabled=false}
   });
   root.append(form);
  }catch(e){wait.textContent='Statistiken konnten nicht geladen werden: '+e.message+' (keine Daten verändert).'}
 }
 function showGames(){
  const root=$('admin-matches');root.replaceChildren();
  let search=document.getElementById('game-search');
  if(!search){
   search=el('input');search.id='game-search';search.placeholder='🔎 Spieler oder Datum suchen';
   search.style.display='block';search.style.marginBottom='12px';search.style.width='100%';search.style.maxWidth='none';search.style.minWidth='0';search.style.boxSizing='border-box';
   search.addEventListener('input',()=>{searchTerm=search.value;visibleGames=5;showGames()});
  }
  search.value=searchTerm;root.append(search);
  const q=searchTerm.toLocaleLowerCase('de');
  const filtered=adminGames.filter(g=>[label(g.player_a),label(g.player_b),label(g.winner),new Date(g.played_at).toLocaleDateString('de-CH')].join(' ').toLocaleLowerCase('de').includes(q));
  for(const g of filtered.slice(0,visibleGames)){
   const box=el('div',undefined,'notice');
   box.append(el('strong',new Date(g.played_at).toLocaleDateString('de-CH')+' · '+label(g.player_a)+' vs. '+label(g.player_b)+' · 🏆 '+label(g.winner)));
   const actions=el('div',undefined,'row');actions.style.marginTop='8px';
   actions.append(button('✏️ Spiel bearbeiten',()=>openFriendlyEditor(g)));
   actions.append(button('🗑️ Löschen',async()=>{
    if(!confirm('Spiel wirklich löschen? Eine Sicherung wird im Admin-Protokoll abgelegt.'))return;
    try{await adminAction('delete-match',{matchId:g.id});await loadAdmin();}
    catch(e){alert(e.message)}
   }));
   box.append(actions);root.append(box);
  }
  if(filtered.length>visibleGames)root.append(button('📂 Weitere 10 Spiele anzeigen ▼',()=>{visibleGames+=10;showGames()}));
  if(!filtered.length)root.append(el('p','Keine passenden Spiele.','muted'));
 }
 async function loadKingTournaments(){
  const root=$('admin-king-tournaments');
  root.replaceChildren(el('p','King-Turniere werden geladen …','muted'));
  const {data,error}=await client.rpc('ruefner_kot_admin_list');
  if(error){root.replaceChildren(el('p','King-Verwaltung noch nicht verfügbar: '+error.message,'notice'));return;}
  kingTournaments=data||[];
  showKingTournaments();
 }
 function showKingTournaments(){
  const root=$('admin-king-tournaments');root.replaceChildren();
  if(!kingTournaments.length){root.append(el('p','Noch keine gespeicherten King-Turniere.','muted'));return;}
  for(const t of kingTournaments){
   const box=el('div',undefined,'notice');
   const date=t.last_played_at?new Date(t.last_played_at).toLocaleDateString('de-CH'):'–';
   box.append(el('strong',`${date} · ${t.match_count} Match(es) · ${t.winner?('👑 '+label(t.winner)):'Nicht abgeschlossen'}`));
   const detail=el('p','Turnier-ID: '+t.tournament_id,'muted');detail.style.overflowWrap='anywhere';box.append(detail);
   const actions=el('div',undefined,'row');
   actions.append(button('🗑️ Ganzes Turnier löschen',async()=>{
    if(!confirm(`Alle ${t.match_count} King-Matches dieses Turniers samt Turniersieg löschen? Andere Spielmodi bleiben erhalten.`))return;
    const check=prompt('Zur Bestätigung LÖSCHEN eingeben:');
    if(check!=='LÖSCHEN')return;
    try{
     const {data,error}=await client.rpc('ruefner_kot_admin_delete_tournament',{p_tournament_id:t.tournament_id});
     if(error)throw error;
     alert(`${data} King-Match(es) gelöscht. Statistik beim nächsten Laden der App aktualisieren.`);
     await loadAdmin();
    }catch(e){alert('Turnier konnte nicht gelöscht werden: '+e.message)}
   }));
   box.append(actions);root.append(box);
  }
 }
 function showInvites(invites){
  const root=$('admin-invites');root.replaceChildren();
  for(const inv of invites){
   if(inv.used_at||inv.revoked_at)continue;
   const state=inv.revoked_at?'Deaktiviert':inv.used_at?'Verwendet':'Offen';
   const box=el('div',undefined,'notice');box.append(el('span',new Date(inv.created_at).toLocaleDateString('de-CH')+' · '+state));
   if(state==='Offen')box.append(button('Deaktivieren',async()=>{
    if(!confirm('Einladungscode deaktivieren?'))return;
    try{await adminAction('revoke-invite',{inviteId:inv.id});await loadAdmin()}catch(e){alert(e.message)}
   }));
   root.append(box);
  }
 }
 async function loadAdmin(){
  const msg=$('admin-status');msg.textContent='Admin-Daten werden geladen …';
  try{
   const {data,error}=await client.rpc('ruefner_admin_overview');if(error)throw error;
   const deleted=await adminAction('list-deleted-players');
   const deletedIds=new Set(deleted.deletedIds||[]);
   adminPlayers=data?.players||[];adminGames=data?.games||[];
   activePlayers=adminPlayers.filter(p=>!deletedIds.has(p.id));
   showPlayers();showGames();await loadKingTournaments();
   const invites=await adminAction('list-invites');showInvites(invites.invites||[]);
   msg.textContent=activePlayers.length+' Spieler · '+adminGames.length+' Online-Spiele';
  }catch(e){msg.textContent='Admin-Zentrale: '+(e.message||'Unbekannter Fehler');}
 }
 $('invite-create').addEventListener('click',async()=>{
  try{
   const result=await adminAction('create-invite');
   const code=result.code;
   const root=$('admin-invites');
   const box=el('div',undefined,'notice');
   box.append(el('strong','Neuer Einmal-Code: '+code),el('p','Jetzt kopieren und privat weitergeben. Der Code wird später nicht erneut angezeigt.'));
   box.append(button('📋 Kopieren',async()=>{try{await navigator.clipboard.writeText(code);alert('Code kopiert!')}catch(e){prompt('Code kopieren:',code)}}));
   root.prepend(box);
  }catch(e){alert('Code konnte nicht erstellt werden: '+e.message)}
 });
 $('admin-reload').addEventListener('click',loadAdmin);
 $('logout').addEventListener('click',async()=>{await client.auth.signOut();await refresh();});
 await refresh();
}
